/**
 * terrain.js
 * The Terrain map: a relief basemap painted here, tile by tile, instead of
 * downloaded as finished pictures.
 *
 * Ready made raster maps fail a reel twice. Their place names are baked in, so
 * they tilt, blur and turn with the camera, and their line work is drawn for a
 * desk monitor, not a phone in a moving hand. Painting the tile ourselves
 * leaves the names out (places.js draws them upright, on top) and lets roads,
 * water and relief be as bold as a vertical video needs.
 *
 * Each tile is four things laid over each other:
 *   1. ground colour, read from a coarse satellite tile, so plains come out
 *      green, desert sand, and high peaks white, anywhere in the world
 *   2. woods, ice, sand and towns from OpenStreetMap
 *   3. relief, multiplied in from Esri's hillshade
 *   4. water, borders and roads from OpenStreetMap
 *
 * Plain Canvas 2D, like everything else on this page.
 */

import { TileCache, LOW_MEMORY_DEVICE } from './tiles.js?v=e6';
import { vectorTile, vectorZoom } from './mvt.js?v=e6';
import { lonLatToWorld } from './geo.js?v=e6';

/** Painted tile edge in pixels. */
const SIZE = 512;

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
const HILLSHADE = ESRI + 'Elevation/World_Hillshade/MapServer/tile/';
const IMAGERY = ESRI + 'World_Imagery/MapServer/tile/';

/** Ground colour is sampled this many zooms above the tile being painted. */
const GROUND_UP = 2;

/** Painted tiles are a megabyte each, four times a downloaded one. */
const MAX_LOADED = LOW_MEMORY_DEVICE ? 110 : 320;
const MAX_PINNED = LOW_MEMORY_DEVICE ? 260 : 800;

/** A tile is several requests and some painting, so it gets longer. */
const TIMEOUT_MS = 30000;

/* ---------------------------------------------------------------- loading */

function loadImage(url) {
  return new Promise(function (resolve, reject) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = function () { resolve(img); };
    img.onerror = function () { reject(new Error('tile-image')); };
    img.src = url;
  });
}

function surface(w, h) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  return cv;
}

/**
 * Give the page a turn. A message, not a timer: timers are clamped to a second
 * in a background tab, and an export has to keep moving there.
 */
const turn = (function () {
  const waiting = [];
  const channel = new MessageChannel();
  channel.port1.onmessage = function () {
    const next = waiting.shift();
    if (next) next();
  };
  return function () {
    return new Promise(function (resolve) {
      waiting.push(resolve);
      channel.port2.postMessage(0);
    });
  };
}());

/** One tile is painted at a time, with a turn between, so the page stays live. */
let paintLine = Promise.resolve();
function inPaintLine(job) {
  const run = paintLine.then(turn).then(job);
  paintLine = run.then(function () {}, function () {});
  return run;
}

/* ----------------------------------------------------------- ground colour */

function smooth(a, b, v) {
  const p = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return p * p * (3 - 2 * p);
}

const DRY_LOW = [238, 217, 182];
const DRY_HIGH = [248, 236, 214];
const WOODED = [168, 211, 128];
const PLAIN = [209, 236, 158];
const SNOW = [253, 254, 255];

/** Turn satellite pixels into the map's own ground colours, in place. */
function recolour(data) {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const sum = r + g + b + 1;
    const light = sum / 766;
    const green = smooth(-0.065, 0.022, (g - r) / sum);
    const up = smooth(0.24, 0.58, light);
    const open = smooth(0.14, 0.32, light);
    const spread = (Math.max(r, g, b) - Math.min(r, g, b)) / (Math.max(r, g, b) + 1);
    const snow = smooth(0.6, 0.8, light) * (1 - smooth(0.1, 0.22, spread));
    for (let c = 0; c < 3; c++) {
      const dry = DRY_LOW[c] + (DRY_HIGH[c] - DRY_LOW[c]) * up;
      const lush = WOODED[c] + (PLAIN[c] - WOODED[c]) * open;
      const land = dry + (lush - dry) * green;
      data[i + c] = land + (SNOW[c] - land) * snow;
    }
  }
}

const groundCache = new Map();

/** The recoloured ground for one coarse tile, shared by the tiles under it. */
function groundFor(z, x, y) {
  const key = z + '/' + y + '/' + x;
  let job = groundCache.get(key);
  if (!job) {
    job = loadImage(IMAGERY + key).then(function (img) {
      // Half size first: the averaging takes field patterns out of the colour.
      const cv = surface(128, 128);
      const c = cv.getContext('2d', { willReadFrequently: true });
      c.imageSmoothingQuality = 'high';
      c.drawImage(img, 0, 0, 128, 128);
      const px = c.getImageData(0, 0, 128, 128);
      recolour(px.data);
      c.putImageData(px, 0, 0);
      return cv;
    }).catch(function (err) {
      groundCache.delete(key);
      throw err;
    });
    groundCache.set(key, job);
    if (groundCache.size > 120) groundCache.delete(groundCache.keys().next().value);
  }
  return job;
}

/* ----------------------------------------------------------- india's border */

/**
 * OpenStreetMap draws the lines of control through Jammu, Kashmir and Ladakh.
 * The site shows India's official boundary everywhere else (see js/map.js), so
 * the reel does too: borders that run inside it are left out, and the official
 * line is drawn instead.
 */
let indiaJob = null;
function indiaBorder() {
  if (!indiaJob) {
    indiaJob = fetch('/data/india-border.geojson').then(function (res) {
      if (!res.ok) throw new Error('http-' + res.status);
      return res.json();
    }).then(function (geo) {
      const lines = geo.geometry.coordinates;
      const rings = lines.map(function (line) {
        return line.map(function (p) { return lonLatToWorld(p[0], p[1]); });
      });
      // The mainland is by far the longest ring; the rest are islands.
      const main = rings.reduce(function (a, b) { return b.length > a.length ? b : a; });
      // Only the land border is drawn: the coast already has its own edge.
      const land = [];
      let run = null;
      const src = lines[rings.indexOf(main)];
      for (let i = 0; i < src.length; i++) {
        const lng = src[i][0];
        const lat = src[i][1];
        const coast = (lat < 23.75 && lng < 88.3) || (lat < 21.95 && lng < 90);
        if (coast) {
          run = null;
          continue;
        }
        if (!run) {
          run = [];
          land.push(run);
        }
        run.push(main[i]);
      }
      let minX = 1;
      let minY = 1;
      let maxX = 0;
      let maxY = 0;
      main.forEach(function (p) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      });
      return { main: main, land: land, box: [minX, minY, maxX, maxY] };
    }).catch(function () {
      // Without it the map would show the lines of control: try again later.
      indiaJob = null;
      throw new Error('india-border');
    });
  }
  return indiaJob;
}

function insideIndia(india, x, y) {
  const b = india.box;
  if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false;
  const p = india.main;
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if ((p[i].y > y) !== (p[j].y > y) &&
      x < ((p[j].x - p[i].x) * (y - p[i].y)) / (p[j].y - p[i].y) + p[i].x) inside = !inside;
  }
  return inside;
}

/** Within about thirty kilometres of the official line, or inside it. */
function indiasOwn(india, x, y) {
  const m = 0.0008;
  return insideIndia(india, x, y) ||
    insideIndia(india, x + m, y) || insideIndia(india, x - m, y) ||
    insideIndia(india, x, y + m) || insideIndia(india, x, y - m);
}

/* ---------------------------------------------------------------- painting */

/**
 * Road widths in tile pixels at zoom 10, widest class last so the important
 * road is never painted under a lesser one. `from` is the first tile zoom a
 * class appears at: a phone screen has room for about this much.
 */
const ROADS = [
  { classes: ['secondary'], from: 12, width: 1.9, fill: '#fbfaf6', edge: '#cfcdd0' },
  { classes: ['primary'], from: 8, width: 4.6, fill: '#ffffff', edge: '#aeb0bd' },
  { classes: ['trunk'], from: 6, width: 6.4, fill: '#ffe3a1', edge: '#d7a44c' },
  { classes: ['motorway'], from: 5, width: 7.4, fill: '#ffcf70', edge: '#c98a2b' }
];

/** How line widths grow per zoom: fast enough that two levels meet unnoticed. */
function zoomWidth(z) {
  return Math.pow(1.6, z - 10);
}

/**
 * Where a vector tile's units land on the tile being painted: scale and offset.
 * Set once per tile; painting is synchronous.
 */
const at = { k: 1, dx: 0, dy: 0 };

/** Rings wholly outside the painted tile are left out: most of a shared one is. */
function trace(c, rings) {
  const k = at.k;
  const dx = at.dx;
  const dy = at.dy;
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let j = 0; j < r.length; j += 2) {
      if (r[j] < x0) x0 = r[j];
      if (r[j] > x1) x1 = r[j];
      if (r[j + 1] < y0) y0 = r[j + 1];
      if (r[j + 1] > y1) y1 = r[j + 1];
    }
    if (x1 * k + dx < -20 || x0 * k + dx > SIZE + 20 || y1 * k + dy < -20 || y0 * k + dy > SIZE + 20) continue;
    c.moveTo(r[0] * k + dx, r[1] * k + dy);
    for (let j = 2; j < r.length; j += 2) c.lineTo(r[j] * k + dx, r[j + 1] * k + dy);
  }
}

/** Fill or stroke every feature of a layer that passes `pick`, as one path. */
function paintLayer(c, layer, pick, stroke) {
  if (!layer) return false;
  let any = false;
  c.beginPath();
  for (let i = 0; i < layer.features.length; i++) {
    const f = layer.features[i];
    if (f.type !== (stroke ? 2 : 3) || !pick(f)) continue;
    trace(c, f.rings());
    any = true;
  }
  if (!any) return false;
  if (stroke) c.stroke();
  else c.fill('evenodd');
  return true;
}

function ofClass(list) {
  const set = new Set(list);
  return function (f) { return set.has(f.get('class')); };
}

function paintBorders(c, layer, india, z, x, y) {
  const n = Math.pow(2, z);
  const grow = Math.pow(1.22, z - 8);
  c.lineCap = 'butt';

  // States and provinces: quiet dashes.
  if (layer && z >= 4) {
    c.strokeStyle = 'rgba(134,92,150,.55)';
    c.lineWidth = 1.9 * grow;
    c.setLineDash([9 * grow, 5 * grow]);
    paintLayer(c, layer, function (f) {
      return f.get('admin_level') === 4 && !f.get('maritime') && !f.get('disputed');
    }, true);
    c.setLineDash([]);
  }

  const country = function () {
    c.strokeStyle = 'rgba(164,92,176,.26)';
    c.lineWidth = 9 * grow;
    c.stroke();
    c.strokeStyle = '#8a4f9c';
    c.lineWidth = 2.6 * grow;
    c.stroke();
  };

  if (layer) {
    c.beginPath();
    layer.features.forEach(function (f) {
      if (f.type !== 2 || f.get('admin_level') !== 2 || f.get('maritime') || f.get('disputed')) return;
      f.rings().forEach(function (r) {
        let pen = false;
        for (let j = 0; j < r.length; j += 2) {
          const px = r[j] * at.k + at.dx;
          const py = r[j + 1] * at.k + at.dy;
          if (indiasOwn(india, (x + px / SIZE) / n, (y + py / SIZE) / n)) pen = false;
          else if (pen) c.lineTo(px, py);
          else {
            c.moveTo(px, py);
            pen = true;
          }
        }
      });
    });
    country();
  }

  {
    const b = india.box;
    if ((x + 1) / n > b[0] && x / n < b[2] && (y + 1) / n > b[1] && y / n < b[3]) {
      c.beginPath();
      // The line is simplified to a point every few kilometres: curving through
      // the midpoints keeps it from reading as a ruler up close.
      india.land.forEach(function (line) {
        const px = function (i) { return (line[i].x * n - x) * SIZE; };
        const py = function (i) { return (line[i].y * n - y) * SIZE; };
        c.moveTo(px(0), py(0));
        for (let i = 1; i < line.length - 1; i++) {
          c.quadraticCurveTo(px(i), py(i), (px(i) + px(i + 1)) / 2, (py(i) + py(i + 1)) / 2);
        }
        c.lineTo(px(line.length - 1), py(line.length - 1));
      });
      country();
    }
  }
}

function paintTile(cv, z, x, y, parts) {
  const c = cv.getContext('2d');
  const v = parts.vector;
  const wz = zoomWidth(z);
  // Every layer of these tiles shares one extent.
  const extent = (v.water || v.transportation || v.boundary || v.landcover || { extent: 4096 }).extent;
  const vs = Math.pow(2, parts.vectorUp);
  at.k = (SIZE * vs) / extent;
  at.dx = -(x % vs) * SIZE;
  at.dy = -(y % vs) * SIZE;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  c.setLineDash([]);
  c.lineJoin = 'round';
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';

  // Ground colour, stretched up from its coarse tile.
  c.fillStyle = '#e6ecc4';
  c.fillRect(0, 0, SIZE, SIZE);
  if (parts.ground) {
    const step = Math.pow(2, parts.groundUp);
    const part = parts.ground.width / step;
    c.drawImage(parts.ground, (x % step) * part, (y % step) * part, part, part, 0, 0, SIZE, SIZE);
  }

  c.fillStyle = 'rgba(122,186,92,.34)';
  paintLayer(c, v.landcover, ofClass(['wood']), false);
  c.fillStyle = 'rgba(246,228,184,.5)';
  paintLayer(c, v.landcover, ofClass(['sand']), false);
  c.fillStyle = 'rgba(255,255,255,.72)';
  paintLayer(c, v.landcover, ofClass(['ice']), false);
  c.fillStyle = 'rgba(196,184,190,.5)';
  paintLayer(c, v.landuse, ofClass(['residential', 'suburb', 'neighbourhood', 'commercial', 'industrial']), false);

  if (parts.shade) {
    c.globalCompositeOperation = 'multiply';
    c.globalAlpha = 0.8;
    c.drawImage(parts.shade, 0, 0, SIZE, SIZE);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  c.lineCap = 'round';
  c.strokeStyle = '#6cc0e8';
  c.lineWidth = Math.max(1.1, 3 * wz);
  paintLayer(c, v.waterway, ofClass(['river', 'canal']), true);
  c.fillStyle = '#7fcbee';
  if (paintLayer(c, v.water, function (f) { return f.get('brunnel') !== 'tunnel'; }, false)) {
    c.strokeStyle = 'rgba(64,146,190,.55)';
    c.lineWidth = 1.1;
    c.stroke();
  }

  paintBorders(c, v.boundary, parts.india, z, x, y);

  // Every edge first, then every fill, so crossings join instead of stacking.
  c.lineCap = 'round';
  const roads = ROADS.filter(function (r) { return z >= r.from; });
  // Seen from a whole country away, roads are texture: let them recede.
  c.globalAlpha = z <= 5 ? 0.3 : (z === 6 ? 0.5 : (z === 7 ? 0.8 : 1));
  roads.forEach(function (r) {
    c.strokeStyle = r.edge;
    c.lineWidth = Math.max(1.5, r.width * wz + 1.8 * Math.max(0.5, wz));
    paintLayer(c, v.transportation, ofClass(r.classes), true);
  });
  roads.forEach(function (r) {
    c.strokeStyle = r.fill;
    c.lineWidth = Math.max(0.8, r.width * wz);
    paintLayer(c, v.transportation, ofClass(r.classes), true);
  });
  c.globalAlpha = 1;
}

/* ------------------------------------------------------------------- cache */

/** A TileCache whose tiles are painted here. */
export class TerrainTiles extends TileCache {
  constructor(spec) {
    super(spec);
    this.maxLoaded = MAX_LOADED;
    this.maxPinned = MAX_PINNED;
    this.timeoutMs = TIMEOUT_MS;
  }

  _request(z, x, y, attempt, entry, settle) {
    const self = this;
    // Relief or ground colour missing on a retry is worth living without; the
    // roads, water and borders are not.
    const optional = function (p) {
      return attempt > 0 ? p.catch(function () { return null; }) : p;
    };
    const up = Math.min(GROUND_UP, z);
    const step = Math.pow(2, up);
    const vup = z - vectorZoom(z);
    const vstep = Math.pow(2, vup);

    Promise.all([
      vectorTile(z - vup, Math.floor(x / vstep), Math.floor(y / vstep)),
      optional(groundFor(z - up, Math.floor(x / step), Math.floor(y / step))),
      optional(loadImage(HILLSHADE + z + '/' + y + '/' + x)),
      indiaBorder()
    ]).then(function (got) {
      return inPaintLine(function () {
        if (self.disposed) return null;
        if (!self.canvas) self.canvas = surface(SIZE, SIZE);
        paintTile(self.canvas, z, x, y, {
          vector: got[0],
          vectorUp: vup,
          ground: got[1],
          groundUp: up,
          shade: got[2],
          india: got[3]
        });
        return createImageBitmap(self.canvas);
      });
    }).then(function (bitmap) {
      entry.img = bitmap;
      settle(Boolean(bitmap));
    }, function () {
      settle(false);
    });
  }
}

/**
 * The right cache for a tile spec.
 * @param {object} spec A theme's `tiles` block.
 * @returns {TileCache} A cache that downloads or paints, as the spec asks.
 */
export function createTileCache(spec) {
  return spec.painted ? new TerrainTiles(spec) : new TileCache(spec);
}
