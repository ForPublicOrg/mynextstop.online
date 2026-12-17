/**
 * mvt.js
 * Just enough of the Mapbox Vector Tile format to paint a map and read place
 * names, plus the fetch for OpenFreeMap's tiles.
 *
 * OpenFreeMap serves OpenStreetMap data in the OpenMapTiles schema with no key
 * and open CORS. Its tile URL carries a build date that changes every week, so
 * the address is read once from its TileJSON and shared from then on.
 */

const TILEJSON = 'https://tiles.openfreemap.org/planet';

const TEXT = new TextDecoder();

/** A cursor over protobuf bytes. */
function Reader(bytes) {
  this.b = bytes;
  this.p = 0;
  this.end = bytes.length;
}
Reader.prototype.varint = function () {
  let value = 0;
  let mult = 1;
  let c;
  do {
    c = this.b[this.p++];
    value += (c & 127) * mult;
    mult *= 128;
  } while (c > 127);
  return value;
};
Reader.prototype.bytes = function () {
  const n = this.varint();
  const at = this.p;
  this.p += n;
  return this.b.subarray(at, at + n);
};
Reader.prototype.skip = function (wire) {
  if (wire === 0) this.varint();
  else if (wire === 1) this.p += 8;
  else if (wire === 2) this.p += this.varint();
  else if (wire === 5) this.p += 4;
  else throw new Error('bad-tile');
};

function readValue(bytes) {
  const r = new Reader(bytes);
  if (!r.end) return null;
  const tag = r.varint();
  const field = tag >> 3;
  if (field === 1) return TEXT.decode(r.bytes());
  if (field === 2) return new DataView(bytes.buffer, bytes.byteOffset + r.p, 4).getFloat32(0, true);
  if (field === 3) return new DataView(bytes.buffer, bytes.byteOffset + r.p, 8).getFloat64(0, true);
  const v = r.varint();
  if (field === 6) return (v % 2 ? -(v + 1) : v) / 2;
  return field === 7 ? v !== 0 : v;
}

/**
 * Decode the wanted layers of a tile. Feature properties are read through
 * `get`, so a tile with forty translations of every name costs nothing until
 * somebody asks for one.
 * @param {ArrayBuffer} buffer Tile bytes.
 * @param {Set<string>} wanted Layer names to keep.
 * @returns {Object<string, {extent: number, features: Array<{type: number, get: function(string): *, rings: function(): Array<number[]>}>}>}
 *   Layers by name. A ring is a flat [x, y, x, y...] list in tile units.
 */
function decodeTile(buffer, wanted) {
  const out = {};
  const tile = new Reader(new Uint8Array(buffer));
  while (tile.p < tile.end) {
    const tag = tile.varint();
    if (tag >> 3 !== 3) {
      tile.skip(tag & 7);
      continue;
    }
    const layer = new Reader(tile.bytes());
    let name = '';
    let extent = 4096;
    const raw = [];
    const keys = [];
    const values = [];
    while (layer.p < layer.end) {
      const t = layer.varint();
      const field = t >> 3;
      if (field === 1) {
        name = TEXT.decode(layer.bytes());
        // The spec allows any order, but every encoder writes the name early.
        if (!wanted.has(name)) break;
      } else if (field === 2) raw.push(layer.bytes());
      else if (field === 3) keys.push(TEXT.decode(layer.bytes()));
      else if (field === 4) values.push(layer.bytes());
      else if (field === 5) extent = layer.varint();
      else layer.skip(t & 7);
    }
    if (!wanted.has(name)) continue;
    out[name] = {
      extent: extent,
      features: raw.map(function (bytes) { return readFeature(bytes, keys, values); })
    };
  }
  return out;
}

function readFeature(bytes, keys, values) {
  const r = new Reader(bytes);
  let type = 0;
  let tags = null;
  let geom = null;
  while (r.p < r.end) {
    const t = r.varint();
    const field = t >> 3;
    if (field === 2) tags = r.bytes();
    else if (field === 3) type = r.varint();
    else if (field === 4) geom = r.bytes();
    else r.skip(t & 7);
  }
  return {
    type: type,
    get: function (key) {
      if (!tags) return undefined;
      const tr = new Reader(tags);
      while (tr.p < tr.end) {
        const k = keys[tr.varint()];
        const v = tr.varint();
        if (k === key) return readValue(values[v]);
      }
      return undefined;
    },
    rings: function () { return geom ? readRings(geom) : []; }
  };
}

function readRings(bytes) {
  const r = new Reader(bytes);
  const out = [];
  let ring = null;
  let x = 0;
  let y = 0;
  while (r.p < r.end) {
    const head = r.varint();
    const cmd = head & 7;
    const count = head >> 3;
    if (cmd === 7) {
      if (ring && ring.length > 1) ring.push(ring[0], ring[1]);
      continue;
    }
    for (let i = 0; i < count; i++) {
      const dx = r.varint();
      const dy = r.varint();
      x += dx % 2 ? -(dx + 1) / 2 : dx / 2;
      y += dy % 2 ? -(dy + 1) / 2 : dy / 2;
      if (cmd === 1) {
        ring = [x, y];
        out.push(ring);
      } else if (ring) {
        ring.push(x, y);
      }
    }
  }
  return out;
}

let templatePromise = null;

/** The current tile URL template, asked for once and again after a failure. */
function tileTemplate() {
  if (!templatePromise) {
    templatePromise = fetch(TILEJSON).then(function (res) {
      if (!res.ok) throw new Error('http-' + res.status);
      return res.json();
    }).then(function (json) {
      const url = json && Array.isArray(json.tiles) ? String(json.tiles[0]) : '';
      // The address comes from the network: only ever follow it to its own host.
      if (url.indexOf('https://tiles.openfreemap.org/') !== 0) throw new Error('bad-tilejson');
      return url;
    }).catch(function (err) {
      templatePromise = null;
      throw err;
    });
  }
  return templatePromise;
}

/** Every layer anything on this page reads. */
const LAYERS = new Set(['landcover', 'landuse', 'water', 'waterway', 'boundary', 'transportation', 'place']);

/** Decoded tiles kept, least recently asked for dropped first. */
const KEEP = 120;
const tiles = new Map();

/**
 * One decoded vector tile, shared by everyone who asks for it.
 *
 * These are big, a few hundred kilobytes where the map is busy, so the painter
 * and the place names are made to agree on zooms (see vectorZoom) and draw on
 * the same download.
 *
 * @param {number} z Zoom.
 * @param {number} x Column, already wrapped.
 * @param {number} y Row.
 * @returns {Promise<object>} Layers by name, none where the map has nothing.
 */
export function vectorTile(z, x, y) {
  const key = z + '/' + x + '/' + y;
  let job = tiles.get(key);
  if (job) {
    tiles.delete(key);
    tiles.set(key, job);
    return job;
  }
  job = tileTemplate().then(function (tpl) {
    return fetch(tpl.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)));
  }).then(function (res) {
    if (res.status === 204 || res.status === 404) return new ArrayBuffer(0);
    if (!res.ok) throw new Error('http-' + res.status);
    return res.arrayBuffer();
  }).then(function (buffer) {
    return decodeTile(buffer, LAYERS);
  }).catch(function (err) {
    tiles.delete(key);
    throw err;
  });
  tiles.set(key, job);
  if (tiles.size > KEEP) tiles.delete(tiles.keys().next().value);
  return job;
}

/**
 * The vector zoom a painted tile reads. Two levels up, one download covers
 * sixteen painted tiles and its geometry is still finer than their pixels. Up
 * close one level keeps the smaller roads. At the far end the source's own
 * tiles get heavier the further out they go, so it stops at zoom 4.
 * @param {number} z Painted tile zoom.
 * @returns {number} Vector tile zoom, never above z.
 */
export function vectorZoom(z) {
  if (z <= 4) return z;
  return z >= 10 ? z - 1 : Math.max(4, z - 2);
}
