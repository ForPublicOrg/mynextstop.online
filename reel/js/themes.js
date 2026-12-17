/**
 * themes.js
 * The reel looks, plus the vector card art used by the style picker.
 *
 * Every numeric size in a theme is a pre unit value: the renderer multiplies
 * it by `u = min(dims.w, dims.h) / 1080` so a 9:16 reel and a 16:9 wide export
 * carry the same visual density.
 *
 * No DOM access beyond the canvas context handed to paintSwatch.
 */

const ESRI_CANVAS_ATTRIBUTION = '© Esri, HERE, Garmin © OpenStreetMap contributors';
const ESRI_ATTRIBUTION = '© Esri, Maxar, Earthstar Geographics, OpenStreetMap';
const TERRAIN_ATTRIBUTION = '© OpenStreetMap, OpenMapTiles, OpenFreeMap, Esri';

/** Tiles painted in the browser by terrain.js; the template only names the cache. */
const TERRAIN_TILES = {
  painted: true,
  template: 'terrain',
  subdomains: [],
  size: 512,
  zoomBias: -0.6,
  minZoom: 3,
  maxZoom: 12
};

/**
 * Build an Esri raster tile template.
 *
 * All four map themes ride the keyless ArcGIS Online canvas layers: CARTO's
 * free rasters started watermarking every zoom with "API KEY REQUIRED" in
 * Aug 2026, so they are gone from this project. The canvas bases carry no
 * street labels, which is what a stylised reel wants, and the server answers
 * with open CORS so the export canvas stays untainted.
 *
 * Esri tile addresses run {z}/{y}/{x}, row before column. The tiles are
 * 256 px, so zoomBias 1 fetches one level deeper for the same on-screen
 * density the old 512 px @2x tiles had.
 *
 * @param {string} path Service path, for example 'Canvas/World_Light_Gray_Base'.
 * @returns {{template: string, subdomains: string[], size: number, zoomBias: number, minZoom: number, maxZoom: number}}
 *   A tiles spec.
 */
function esriTiles(path) {
  return {
    template: 'https://server.arcgisonline.com/ArcGIS/rest/services/' + path + '/MapServer/tile/{z}/{y}/{x}',
    subdomains: [],
    size: 256,
    zoomBias: 1,
    minZoom: 2,
    maxZoom: 16
  };
}

/** Satellite imagery is dark for a phone screen: this opens it up. */
const SATELLITE_LIFT = { color: 'rgba(255,248,232,.42)', blend: 'soft-light' };

/** Default theme id, used when a project carries an unknown theme. */
export const DEFAULT_THEME = 'rally';

/**
 * The route styles.
 *
 * Route notes: `dash` applies to every leg mode, `planeDash` applies only to
 * plane legs and wins over `dash` when both are present. A `gradient` runs from
 * the first stop of the route to the current vehicle head and takes precedence
 * over `color`.
 *
 * `roadGlow` is the wide soft underlay drawn beneath legs that follow a real
 * road: `{ color, widthMult, alpha }`, stroked at `route.width * widthMult`
 * with no shadow, because a wide low alpha stroke is the glow. It is null on
 * the themes that already glow through shadowBlur.
 *
 * @type {Object<string, object>}
 */
export const THEMES = {
  rally: {
    id: 'rally',
    name: 'Rally',
    tiles: TERRAIN_TILES,
    bg: '#e6ecc4',
    overlay: null,
    vignette: 0.16,
    route: {
      color: '#ee1c25',
      gradient: null,
      width: 12,
      casing: { color: '#ffffff', width: 19 },
      glow: null,
      roadGlow: null,
      dash: null,
      planeDash: null
    },
    vehicle: { fill: '#ee1c25', stroke: '#ffffff' },
    pin: { fill: '#ee1c25', ring: '#ffffff' },
    chip: { bg: '#ffffff', ink: '#14181d', serif: false },
    attribution: TERRAIN_ATTRIBUTION,
    swatch: { top: '#dcefb4', bottom: '#a9d8ee' }
  },

  voyage: {
    id: 'voyage',
    name: 'Voyage',
    tiles: esriTiles('Canvas/World_Light_Gray_Base'),
    bg: '#e9e8e5',
    // A whisper of the brand teal over the neutral gray base, so voyage keeps
    // its own cast now that vintage shares the same tiles.
    overlay: { color: 'rgba(223,232,229,.4)', blend: 'multiply' },
    vignette: 0,
    route: {
      color: '#0e7a6c',
      gradient: null,
      width: 10,
      casing: { color: '#ffffff', width: 16 },
      glow: null,
      roadGlow: { color: '#0e7a6c', widthMult: 2.4, alpha: 0.16 },
      dash: null,
      planeDash: [1, 26]
    },
    vehicle: { fill: '#0e7a6c', stroke: '#ffffff' },
    pin: { fill: '#0e7a6c', ring: '#ffffff' },
    chip: { bg: '#ffffff', ink: '#1b1e22', serif: false },
    attribution: ESRI_CANVAS_ATTRIBUTION,
    swatch: { top: '#eef2f1', bottom: '#dbe4e2' }
  },

  noir: {
    id: 'noir',
    name: 'Noir',
    tiles: esriTiles('Canvas/World_Dark_Gray_Base'),
    bg: '#3f4144',
    // The Esri dark canvas is a mid gray. Multiplying it down keeps noir the
    // near-black look it had on the old tiles; routes and chips draw later,
    // so only the map itself is crushed.
    overlay: { color: 'rgba(8,11,14,.36)', blend: 'multiply' },
    vignette: 0.35,
    route: {
      color: '#f5b42a',
      gradient: null,
      width: 9,
      casing: { color: 'rgba(0,0,0,.55)', width: 15 },
      glow: null,
      roadGlow: { color: '#f5b42a', widthMult: 2.4, alpha: 0.18 },
      dash: null,
      planeDash: [1, 24]
    },
    vehicle: { fill: '#f5b42a', stroke: 'rgba(0,0,0,.85)' },
    pin: { fill: '#f5b42a', ring: '#f8fafc' },
    chip: { bg: '#1e2126', ink: '#f3f4f6', serif: false },
    attribution: ESRI_CANVAS_ATTRIBUTION,
    swatch: { top: '#23272c', bottom: '#101315' }
  },

  vintage: {
    id: 'vintage',
    name: 'Vintage',
    tiles: esriTiles('Canvas/World_Light_Gray_Base'),
    bg: '#eae7e2',
    overlay: { color: 'rgba(226,200,152,.35)', blend: 'multiply' },
    vignette: 0.28,
    route: {
      color: '#b3382c',
      gradient: null,
      width: 8,
      casing: { color: 'rgba(255,250,238,.9)', width: 14 },
      glow: null,
      roadGlow: { color: '#b3382c', widthMult: 2.2, alpha: 0.1 },
      dash: [22, 16],
      planeDash: [22, 16]
    },
    vehicle: { fill: '#b3382c', stroke: '#fffaee' },
    pin: { fill: '#b3382c', ring: '#fffaee' },
    chip: { bg: '#f7efdd', ink: '#41321f', serif: true },
    attribution: ESRI_CANVAS_ATTRIBUTION,
    swatch: { top: '#f4ecdb', bottom: '#e2d3b4' }
  },

  satellite: {
    id: 'satellite',
    name: 'Glow',
    tiles: {
      template: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      subdomains: [],
      size: 256,
      zoomBias: 1,
      minZoom: 2,
      maxZoom: 18
    },
    bg: '#0b0e12',
    overlay: SATELLITE_LIFT,
    vignette: 0.3,
    route: {
      color: '#ffffff',
      gradient: null,
      width: 9,
      casing: { color: 'rgba(0,0,0,.35)', width: 15 },
      glow: { color: 'rgba(255,255,255,.8)', blur: 14 },
      // Already glows through shadowBlur. A second underlay would double it.
      roadGlow: null,
      dash: null,
      planeDash: [1, 24]
    },
    vehicle: { fill: '#ffffff', stroke: 'rgba(0,0,0,.55)' },
    pin: { fill: '#ffffff', ring: 'rgba(0,0,0,.55)' },
    chip: { bg: 'rgba(10,14,20,.82)', ink: '#ffffff', serif: false },
    attribution: ESRI_ATTRIBUTION,
    swatch: { top: '#23343f', bottom: '#0b0e12' }
  },

  neon: {
    id: 'neon',
    name: 'Neon',
    tiles: esriTiles('Canvas/World_Dark_Gray_Base'),
    bg: '#3e4048',
    // Multiply, not 'overlay': the mid-gray Esri canvas needs to be pulled
    // down into the dark indigo that the neon glow reads against.
    overlay: { color: 'rgba(30,26,84,.4)', blend: 'multiply' },
    vignette: 0.4,
    route: {
      color: null,
      gradient: ['#22d3ee', '#e879f9'],
      width: 9,
      casing: null,
      glow: { color: 'rgba(103,232,249,.9)', blur: 18 },
      // Already glows through shadowBlur. A second underlay would double it.
      roadGlow: null,
      dash: null,
      planeDash: null
    },
    vehicle: { fill: '#e0f2fe', stroke: 'rgba(11,16,32,.9)' },
    pin: { fill: '#22d3ee', ring: '#f0f9ff' },
    chip: { bg: 'rgba(11,16,32,.88)', ink: '#e0f2fe', serif: false },
    attribution: ESRI_CANVAS_ATTRIBUTION,
    swatch: { top: '#1a1e46', bottom: '#0b1020' }
  }
};

/**
 * Map types, chosen apart from the route style. A style still owns its route,
 * pins, labels and card; the map type owns the tiles under them, the tint, and
 * the sky the tilted view shows. When the map type is the one a style was
 * designed on, the style keeps its own tint exactly.
 * @type {Object<string, object>}
 */
export const MAPS = {
  terrain: {
    id: 'terrain',
    name: 'Terrain',
    tiles: TERRAIN_TILES,
    bg: '#e6ecc4',
    overlay: null,
    vignette: 0.16,
    attribution: TERRAIN_ATTRIBUTION,
    swatch: { top: '#dcefb4', bottom: '#a9d8ee' },
    sky: ['#3f7fb5', '#d9ebf3']
  },
  light: {
    id: 'light',
    name: 'Light',
    tiles: esriTiles('Canvas/World_Light_Gray_Base'),
    bg: '#e9e8e5',
    overlay: null,
    vignette: 0,
    attribution: ESRI_CANVAS_ATTRIBUTION,
    swatch: { top: '#eef0f0', bottom: '#dcdfe0' },
    sky: ['#8ec3dc', '#e6edef']
  },
  dark: {
    id: 'dark',
    name: 'Dark',
    tiles: esriTiles('Canvas/World_Dark_Gray_Base'),
    bg: '#3f4144',
    overlay: { color: 'rgba(8,11,14,.36)', blend: 'multiply' },
    vignette: 0.35,
    attribution: ESRI_CANVAS_ATTRIBUTION,
    swatch: { top: '#33363b', bottom: '#15171a' },
    sky: ['#04060a', '#24272c']
  },
  satellite: {
    id: 'satellite',
    name: 'Satellite',
    tiles: THEMES.satellite.tiles,
    bg: '#0b0e12',
    overlay: SATELLITE_LIFT,
    vignette: 0.3,
    attribution: ESRI_ATTRIBUTION,
    swatch: { top: '#23343f', bottom: '#0b0e12' },
    sky: ['#2f6aa3', '#c3d4e0']
  }
};

/** The map type each style was designed on. */
export const NATIVE_MAP = { rally: 'terrain', voyage: 'light', vintage: 'light', noir: 'dark', neon: 'dark', satellite: 'satellite' };

/**
 * A route style laid over a map type.
 * @param {string} themeId A THEMES key.
 * @param {string} [mapId] A MAPS key; the style's own map when missing.
 * @returns {object} A theme object the renderer can use as is.
 */
export function composeTheme(themeId, mapId) {
  const base = THEMES[themeId] || THEMES[DEFAULT_THEME];
  const native = NATIVE_MAP[base.id] || 'light';
  const map = MAPS[mapId] || MAPS[native];
  const out = Object.assign({}, base, { mapId: map.id, sky: map.sky });
  if (map.id !== native) {
    out.tiles = map.tiles;
    out.bg = map.bg;
    out.overlay = map.overlay;
    out.vignette = map.vignette;
    out.attribution = map.attribution;
    out.swatch = map.swatch;
  }
  return out;
}

/**
 * Trace a rounded rectangle. Used instead of ctx.roundRect, which is missing on
 * older Safari and older Chromium.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @param {number} x Left edge.
 * @param {number} y Top edge.
 * @param {number} w Width.
 * @param {number} h Height.
 * @param {number} r Corner radius, clamped to half the shorter side.
 * @returns {void}
 */
export function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/**
 * Scale a dash pattern.
 * @param {number[]|null} dash Source pattern.
 * @param {number} k Multiplier.
 * @returns {number[]} Scaled pattern, empty when there is no dash.
 */
function scaleDash(dash, k) {
  if (!dash || !dash.length) return [];
  return dash.map(function (v) { return v * k; });
}

/**
 * Read the horizontal scale of a context's current transform.
 * @param {CanvasRenderingContext2D} ctx Target context.
 * @returns {number} Scale factor, 1 when it cannot be determined.
 */
function transformScaleOf(ctx) {
  if (typeof ctx.getTransform !== 'function') return 1;
  let m = null;
  try {
    m = ctx.getTransform();
  } catch (err) {
    return 1;
  }
  const s = m && Number.isFinite(m.a) ? Math.abs(m.a) : 0;
  return s > 0 ? s : 1;
}

/**
 * Paint the style picker card art for a theme.
 *
 * Draws no tiles: a background wash, one route sample in the theme's exact
 * route style, one pin and one small chip. Everything is vector, so it stays
 * crisp when the caller has scaled the context by devicePixelRatio.
 *
 * @param {CanvasRenderingContext2D} ctx Target context, already scaled to CSS pixels.
 * @param {object} theme A member of THEMES.
 * @param {number} w Card width in CSS pixels.
 * @param {number} h Card height in CSS pixels.
 * @returns {void}
 */
export function paintSwatch(ctx, theme, w, h) {
  const s = w / 96;
  const route = theme.route;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();

  // Background wash.
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, theme.swatch.top);
  bgGrad.addColorStop(1, theme.swatch.bottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  if (theme.overlay) {
    ctx.globalCompositeOperation = theme.overlay.blend;
    ctx.fillStyle = theme.overlay.color;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  }

  // Route sample: one confident curve across the card.
  const ax = w * 0.14;
  const ay = h * 0.74;
  const bx = w * 0.78;
  const by = h * 0.32;
  const cx = w * 0.30;
  const cy = h * 0.26;

  const mainW = 3.4 * s;
  const k = route.width > 0 ? mainW / route.width : s;
  const dash = scaleDash(route.dash, k);

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (route.casing) {
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(cx, cy, bx, by);
    ctx.setLineDash(dash);
    ctx.strokeStyle = route.casing.color;
    ctx.lineWidth = route.casing.width * k;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.quadraticCurveTo(cx, cy, bx, by);
  ctx.setLineDash(dash);
  if (route.gradient) {
    const g = ctx.createLinearGradient(ax, ay, bx, by);
    g.addColorStop(0, route.gradient[0]);
    g.addColorStop(1, route.gradient[1]);
    ctx.strokeStyle = g;
  } else {
    ctx.strokeStyle = route.color || '#ffffff';
  }
  ctx.lineWidth = mainW;
  if (route.glow) {
    // shadowBlur ignores the current transform, so a dpr-scaled card would
    // otherwise glow dpr times fatter than a 1x one. Correct it the way
    // scene.js corrects its own shadows.
    ctx.shadowColor = route.glow.color;
    ctx.shadowBlur = route.glow.blur * k * transformScaleOf(ctx);
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'transparent';
  ctx.setLineDash([]);

  // Pin at the head of the route.
  ctx.beginPath();
  ctx.arc(bx, by, 4.2 * s, 0, Math.PI * 2);
  ctx.fillStyle = theme.pin.fill;
  ctx.fill();
  ctx.lineWidth = 1.6 * s;
  ctx.strokeStyle = theme.pin.ring;
  ctx.stroke();

  // Small chip near the start of the route.
  const chipW = 30 * s;
  const chipH = 11 * s;
  const chipX = Math.min(w - chipW - 5 * s, Math.max(5 * s, ax - chipW * 0.28));
  const chipY = ay + 7 * s;
  ctx.beginPath();
  roundRectPath(ctx, chipX, chipY, chipW, chipH, 4 * s);
  ctx.fillStyle = theme.chip.bg;
  ctx.fill();
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  roundRectPath(ctx, chipX + 4 * s, chipY + 4 * s, chipW - 12 * s, 3 * s, 1.5 * s);
  ctx.fillStyle = theme.chip.ink;
  ctx.fill();
  ctx.globalAlpha = 1;

  if (theme.vignette > 0) {
    const r = Math.sqrt(w * w + h * h) / 2;
    const vg = ctx.createRadialGradient(w / 2, h / 2, r * 0.35, w / 2, h / 2, r);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,' + (theme.vignette * 0.7).toFixed(3) + ')');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
  }

  ctx.restore();
}
