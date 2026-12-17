/**
 * places.js
 * The names on the map: towns, cities, states and countries around the route,
 * drawn by us rather than baked into the tiles, so they stay upright and sharp
 * however the camera tilts.
 *
 * Which names show is settled before the first frame, not while drawing. Every
 * name gets the zoom at which it first has room among the names that matter
 * more, and from then on it simply fades in past that zoom. Nothing is decided
 * per frame, so a moving camera never makes a name flicker, and the exported
 * video matches the preview exactly.
 */

import { vectorTile, vectorZoom } from './mvt.js?v=e6';
import { pathPointAt } from './geo.js?v=e6';

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans", sans-serif';

/** Zooms the layout is settled at. A name's own zoom is always one of these. */
const ZOOM_FROM = 2.5;
const ZOOM_TO = 11.5;
const ZOOM_STEP = 0.5;

/** Longest wait for names before a reel goes ahead without the missing ones. */
const WAIT_MS = 12000;

/** Tiles asked for at most, whatever the length of the trip. */
const MAX_TILES = 48;

/**
 * How each class is drawn: text size in unit pixels, the zooms it belongs to,
 * and its place in the queue for room.
 */
const CLASSES = {
  country: { size: 40, from: 2.5, to: 6.6, order: 0, caps: true },
  state: { size: 27, from: 4.6, to: 9.2, order: 300, caps: true },
  city: { size: 29, from: 4.4, to: 99, order: 100, dot: true },
  town: { size: 25, from: 7.6, to: 99, order: 500, dot: true },
  village: { size: 22, from: 10, to: 99, order: 900, dot: true }
};

/**
 * Administrative names that follow the lines of control. The map shows India's
 * official boundary (see terrain.js), so these would contradict it.
 */
const LEFT_OUT = /azad|gilgit.?baltistan|aksai/i;

/* ---------------------------------------------------------------- loading */

const tileNames = new Map();

/** Names in one vector tile, as world coordinates. */
function namesIn(z, x, y) {
  const key = z + '/' + x + '/' + y;
  const have = tileNames.get(key);
  if (have) return Promise.resolve(have);
  return vectorTile(z, x, y).then(function (layers) {
    const layer = layers.place;
    const out = [];
    const n = Math.pow(2, z);
    (layer ? layer.features : []).forEach(function (f) {
      const kind = f.get('class') === 'province' ? 'state' : f.get('class');
      if (f.type !== 1 || !CLASSES[kind]) return;
      const name = f.get('name_en') || f.get('name:latin') || f.get('name');
      if (!name || (kind === 'state' && (LEFT_OUT.test(name) || name.length > 22))) return;
      const p = f.rings()[0];
      out.push({
        name: String(name),
        kind: kind,
        rank: Number(f.get('rank')) || 20,
        capital: Number(f.get('capital')) || 0,
        x: (x + p[0] / layer.extent) / n,
        y: (y + p[1] / layer.extent) / n
      });
    });
    tileNames.set(key, out);
    return out;
  });
}

/** Vector tiles whose names the camera can come across on this trip. */
function tilesAround(tl) {
  const seen = new Set();
  const out = [];
  const cover = function (z, minX, minY, maxX, maxY) {
    const n = Math.pow(2, z);
    for (let y = Math.max(0, Math.floor(minY * n)); y <= Math.min(n - 1, Math.floor(maxY * n)); y++) {
      for (let x = Math.floor(minX * n); x <= Math.floor(maxX * n); x++) {
        const key = z + '/' + x + '/' + y;
        if (seen.has(key) || out.length >= MAX_TILES) continue;
        seen.add(key);
        out.push({ z: z, x: x, y: y, n: n });
      }
    }
  };
  const around = function (p, zoom) {
    const px = 256 * Math.pow(2, zoom);
    // The zoom the ground just past the vehicle is painted from.
    const z = Math.min(7, vectorZoom(Math.max(3, Math.round(zoom - 0.8))));
    const w = (tl.dims.w * 1.1) / px;
    const h = (tl.dims.h * 0.9) / px;
    cover(z, p.x - w, p.y - h, p.x + w, p.y + h);
  };

  around({ x: tl.fitAll.cx, y: tl.fitAll.cy }, tl.fitAll.zoom);
  tl.holds.forEach(function (h) { around({ x: h.cx, y: h.cy }, h.zoom); });
  tl.legs.forEach(function (leg) {
    const zoom = leg.follow || leg.fit.zoom;
    for (let i = 0; i <= 6; i++) around(pathPointAt(leg.path, i / 6), zoom);
  });
  return out;
}

/* ----------------------------------------------------------------- layout */

function boxOf(p, style, text) {
  return { w: text.length * style.size * 0.62 + 46, h: style.size * 1.9 };
}

/**
 * Give every name the zoom it first fits at. The stops are placed before
 * anything else, with the room their own labels need.
 */
function settle(names, tl) {
  names.forEach(function (p) {
    const style = CLASSES[p.kind];
    p.style = style;
    p.text = style.caps ? p.name.toUpperCase() : p.name;
    const major = p.capital && p.capital <= 4 ? -40 : 0;
    p.order = style.order + p.rank * 4 + major;
    const b = boxOf(p, style, p.text);
    p.w = b.w;
    p.h = b.h;
    p.from = null;
  });
  names.sort(function (a, b) { return a.order - b.order || (a.name < b.name ? -1 : 1); });

  const stops = tl.world.map(function (w) { return { x: w.x, y: w.y, w: 330, h: 210 }; });
  const shown = [];
  for (let z = ZOOM_FROM; z <= ZOOM_TO; z += ZOOM_STEP) {
    const px = 256 * Math.pow(2, z);
    const clash = function (a, b) {
      return Math.abs(a.x - b.x) * px < (a.w + b.w) / 2 && Math.abs(a.y - b.y) * px < (a.h + b.h) / 2;
    };
    for (let i = 0; i < names.length; i++) {
      const p = names[i];
      if (p.from !== null || z < p.style.from) continue;
      let free = true;
      for (let k = 0; free && k < stops.length; k++) free = !clash(p, stops[k]);
      for (let k = 0; free && k < shown.length; k++) free = !(z < shown[k].style.to && clash(p, shown[k]));
      if (!free) continue;
      p.from = z;
      shown.push(p);
    }
  }
  return shown;
}

/**
 * Find and lay out the names around a trip.
 *
 * Never rejects for a tile that would not load: a reel with a few names
 * missing beats no reel.
 *
 * @param {object} tl A timeline.
 * @param {AbortSignal} [signal] Stops the wait.
 * @returns {Promise<Array<object>>} Names ready for drawPlaces.
 */
export function loadPlaces(tl, signal) {
  const tiles = tilesAround(tl);
  // A slow tile is left behind, not cancelled: the map wants the same one.
  let timer = 0;
  const late = new Promise(function (resolve) {
    timer = setTimeout(function () { resolve([]); }, WAIT_MS);
    if (signal) signal.addEventListener('abort', function () { resolve([]); }, { once: true });
  });

  return Promise.all(tiles.map(function (t) {
    const wrapped = ((t.x % t.n) + t.n) % t.n;
    return Promise.race([late, namesIn(t.z, wrapped, t.y)]).then(function (list) {
      // Trips across the date line keep counting past the edge of the world.
      const shift = (t.x - wrapped) / t.n;
      return shift ? list.map(function (p) { return Object.assign({}, p, { x: p.x + shift }); }) : list;
    }).catch(function () { return []; });
  })).then(function (lists) {
    clearTimeout(timer);
    const names = new Map();
    const stops = new Set(tl.stops.map(function (s) { return String(s.label || s.name || '').toLowerCase(); }));
    lists.forEach(function (list) {
      list.forEach(function (p) {
        // The stop's own pin already says this one.
        if (p.kind !== 'state' && p.kind !== 'country' && stops.has(p.name.toLowerCase())) return;
        const key = p.kind + p.name + Math.round(p.x * 2000) + ',' + Math.round(p.y * 2000);
        if (!names.has(key)) names.set(key, Object.assign({}, p));
      });
    });
    return settle(Array.from(names.values()), tl);
  });
}

/* ---------------------------------------------------------------- drawing */

/**
 * Names are drawn once at twice their size and then moved as pictures. Text
 * snaps to whole pixels as it is drawn, which on a drifting camera reads as a
 * shiver; a picture glides.
 */
const sprites = new Map();

function spriteFor(p, ink) {
  const key = ink.id + '|' + p.kind + '|' + p.text;
  let s = sprites.get(key);
  if (s) return s;
  const size = p.style.size * 2;
  const font = (p.kind === 'town' || p.kind === 'village' ? '500 ' : '700 ') + size + 'px ' + FONT;
  const cv = document.createElement('canvas');
  const c = cv.getContext('2d');
  const space = p.style.caps ? size * 0.16 : 0;
  c.font = font;
  let w = 0;
  const chars = Array.from(p.text);
  if (space) chars.forEach(function (ch) { w += c.measureText(ch).width + space; });
  else w = c.measureText(p.text).width;
  const pad = size * 0.3;
  cv.width = Math.ceil(w + pad * 2);
  cv.height = Math.ceil(size * 1.5);
  c.font = font;
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = size * 0.24;
  c.strokeStyle = ink.halo;
  c.fillStyle = p.style.caps ? ink.area : ink.text;
  const y = cv.height / 2;
  [true, false].forEach(function (halo) {
    let x = pad;
    (space ? chars : [p.text]).forEach(function (ch) {
      if (halo) c.strokeText(ch, x, y);
      else c.fillText(ch, x, y);
      x += c.measureText(ch).width + space;
    });
  });
  s = { cv: cv, w: cv.width / 2, h: cv.height / 2, pad: pad / 2 };
  sprites.set(key, s);
  if (sprites.size > 900) sprites.delete(sprites.keys().next().value);
  return s;
}

const INK_LIGHT = { id: 'l', text: '#23282f', area: '#7d4a8f', halo: 'rgba(255,255,255,.92)' };
const INK_DARK = { id: 'd', text: '#f4f6f8', area: '#d9c3e6', halo: 'rgba(8,12,18,.82)' };

/**
 * Draw the names for one frame.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {Array<object>} places From loadPlaces.
 * @param {{zoom: number, u: number, w: number, h: number, dark: boolean, top: number, fadeTo: number, bottom: number}} o
 *   Camera zoom, unit scale, frame size, map tone, the rows between which
 *   names fade into the haze, and the row the credits start at.
 * @param {function(number, number): {x: number, y: number, k: number, ok: boolean}} at World to screen.
 * @returns {void}
 */
export function drawPlaces(ctx, places, o, at) {
  const ink = o.dark ? INK_DARK : INK_LIGHT;
  ctx.save();
  // Least important first, so a city is never under a village.
  for (let i = places.length - 1; i >= 0; i--) {
    const p = places[i];
    // Seen small through the tilt is the same as seen from further out.
    if (p.from > o.zoom + 1.2) continue;
    const s = at(p.x, p.y);
    if (!s.ok || s.x < -260 || s.x > o.w + 260 || s.y < o.top || s.y > o.bottom) continue;
    const zoom = o.zoom + Math.log2(s.k);
    let alpha = Math.min(1, (zoom - p.from) / 0.4);
    if (zoom > p.style.to - 0.5) alpha = Math.min(alpha, (p.style.to - zoom) / 0.5);
    alpha = Math.min(alpha, (o.bottom - s.y) / (60 * o.u));
    if (s.y < o.fadeTo) alpha *= (s.y - o.top) / Math.max(1, o.fadeTo - o.top);
    if (!(alpha > 0.02)) continue;
    const g = spriteFor(p, ink);
    const k = o.u * Math.max(0.7, Math.min(1.35, Math.pow(s.k, 0.6)));
    const w = g.w * k;
    const h = g.h * k;
    ctx.globalAlpha = p.style.caps ? alpha * 0.85 : alpha;
    if (p.style.dot) {
      const r = (p.kind === 'city' ? 5.5 : 4.2) * k;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.fillStyle = ink.text;
      ctx.fill();
      ctx.lineWidth = 2.2 * k;
      ctx.strokeStyle = ink.halo;
      ctx.stroke();
      ctx.drawImage(g.cv, s.x + (9 * k) - g.pad * k, s.y - h / 2, w, h);
    } else {
      ctx.drawImage(g.cv, s.x - w / 2, s.y - h / 2, w, h);
    }
  }
  ctx.restore();
}
