import { clearGridCache } from "./utils.js";

function buildCatMap(currentVar) {
  const flagValues = currentVar.flag_values;
  const catColors = currentVar.catColors;
  if (!flagValues || !catColors) return new Map();
  const map = new Map();
  for (let i = 0; i < flagValues.length; i++) {
    const hex = catColors[i];
    if (!hex) continue;
    map.set(flagValues[i], [
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16),
    ]);
  }
  currentVar._catMap = map;
  return map;
}

export function createGridCanvasLayer() {
  return L.GridLayer.extend({
    initialize: function (opts) {
      L.GridLayer.prototype.initialize.call(this, opts);
      this._params = { ...opts };
    },
    setParams: function (params) {
      const prevLonValues = this._params.lonDim?.values;
      const prevLatValues = this._params.latDim?.values;
      Object.assign(this._params, params);
      if (prevLonValues !== this._params.lonDim?.values || prevLatValues !== this._params.latDim?.values) {
        clearGridCache(this);
      }
      this.redraw();
    },
    createTile: function (coords) {
      const tile = L.DomUtil.create("canvas", "leaflet-tile");
      tile.width = this.options.tileSize;
      tile.height = this.options.tileSize;
      this._draw(tile, coords);
      return tile;
    },
    _draw: function (canvas, coords) {
      const state = this._params.getState ? this._params.getState() : null;
      if (!state?.ncMeta || !state?.gridData) return;

      const ctx = canvas.getContext("2d");
      const ts = this.options.tileSize;

      const params = this._params;
      const lonDim = params.lonDim;
      const latDim = params.latDim;
      if (!lonDim || !latDim) return;

      const lons = lonDim.values;
      const lats = latDim.values;
      const nlon = lons.length;
      const nlat = lats.length;
      const grid = state.gridData;
      const values = grid.values;
      const fv = grid.fillValue;
      const nx = grid.nx;

      if (!this._latTop) {
        this._latBot = new Float32Array(nlat);
        this._latTop = new Float32Array(nlat);
        for (let j = 0; j < nlat; j++) {
          const bot = j > 0 ? (lats[j - 1] + lats[j]) / 2 : lats[0] - (lats[1] - lats[0]) / 2;
          const top = j < nlat - 1 ? (lats[j] + lats[j + 1]) / 2 : lats[nlat - 1] + (lats[nlat - 1] - lats[nlat - 2]) / 2;
          this._latBot[j] = Math.min(bot, top);
          this._latTop[j] = Math.max(bot, top);
        }
        this._lonLeft = new Float32Array(nlon);
        this._lonRight = new Float32Array(nlon);
        for (let i = 0; i < nlon; i++) {
          const left = i > 0 ? (lons[i - 1] + lons[i]) / 2 : lons[0] - (lons[1] - lons[0]) / 2;
          const right = i < nlon - 1 ? (lons[i] + lons[i + 1]) / 2 : lons[nlon - 1] + (lons[nlon - 1] - lons[nlon - 2]) / 2;
          this._lonLeft[i] = Math.min(left, right);
          this._lonRight[i] = Math.max(left, right);
        }
      }

      const tileBounds = this._tileCoordsToBounds(coords);
      const tMin = tileBounds.getWest();
      const tMax = tileBounds.getEast();
      const bMin = tileBounds.getSouth();
      const bMax = tileBounds.getNorth();

      let j0 = 0, j1 = nlat - 1;
      while (j0 < nlat && this._latTop[j0] < bMin) j0++;
      while (j1 >= 0 && this._latBot[j1] > bMax) j1--;
      if (j0 > j1) return;

      let i0 = 0, i1 = nlon - 1;
      while (i0 < nlon && this._lonRight[i0] < tMin) i0++;
      while (i1 >= 0 && this._lonLeft[i1] > tMax) i1--;
      if (i0 > i1) return;

      // ── Resolve render strategy once per tile ──
      const currentVar = state.currentVar;
      const catType = !!(currentVar && currentVar.type === "category");
      const catMap = catType ? (currentVar._catMap || buildCatMap(currentVar)) : null;
      const lutRgb = params.colorLUT ? params.colorLUT.rgb : null;
      const lutMin = params.colorLUT ? params.colorLUT.min : 0;
      const lutRangeInv = params.colorLUT ? 255 / (params.colorLUT.max - lutMin) : 0;

      const imgData = ctx.createImageData(ts, ts);
      const buf = imgData.data;

      const tRange = tMax - tMin;
      const bRange = bMax - bMin;

      for (let j = j0; j <= j1; j++) {
        const y0 = Math.max(0, Math.min(ts, Math.round(((bMax - this._latTop[j]) / bRange) * ts)));
        const y1 = Math.max(0, Math.min(ts, Math.round(((bMax - this._latBot[j]) / bRange) * ts)));
        const yLo = Math.min(y0, y1);
        const yHi = Math.max(y0, y1);
        const h = yHi - yLo;
        if (h <= 0) continue;

        const rowBase = j * nx;

        for (let i = i0; i <= i1; i++) {
          const v = values[rowBase + i];
          if (v !== v) continue;                    // NaN
          if (fv !== null && v === fv) continue;    // fillValue

          // ── Look up color ──
          let r, g, b;
          if (catType) {
            const cc = catMap.get(v);
            if (!cc) continue;
            r = cc[0]; g = cc[1]; b = cc[2];
          } else if (lutRgb) {
            const idx = (v - lutMin) * lutRangeInv;
            if (idx < 0 || idx >= 256) continue;
            const i3 = (idx | 0) * 3;
            r = lutRgb[i3]; g = lutRgb[i3 + 1]; b = lutRgb[i3 + 2];
          } else {
            continue;
          }

          const xLo = Math.max(0, Math.min(ts, Math.round(((this._lonLeft[i] - tMin) / tRange) * ts)));
          const xHi = Math.max(0, Math.min(ts, Math.round(((this._lonRight[i] - tMin) / tRange) * ts)));
          const w = Math.max(xLo, xHi) - Math.min(xLo, xHi);
          if (w <= 0) continue;

          // ── Fill pixels ──
          const xStart = Math.min(xLo, xHi);
          for (let dy = 0; dy < h; dy++) {
            let p = ((yLo + dy) * ts + xStart) * 4;
            for (let dx = 0; dx < w; dx++, p += 4) {
              buf[p] = r;
              buf[p + 1] = g;
              buf[p + 2] = b;
              buf[p + 3] = 255;
            }
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
    },

    _binSearch: function (bottoms, tops, val) {
      const n = tops.length;
      if (n === 0) return -1;
      const asc = bottoms[0] <= bottoms[n - 1];
      let lo = 0, hi = n - 1, pos = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        if (asc ? (tops[mid] >= val) : (bottoms[mid] <= val)) {
          pos = mid;
          hi = mid - 1;
        } else {
          lo = mid + 1;
        }
      }
      if (pos < 0) return -1;
      return (val >= bottoms[pos] && val <= tops[pos]) ? pos : -1;
    },

    queryValue: function (lat, lon) {
      const state = this._params.getState ? this._params.getState() : null;
      if (!state?.gridData || !this._latTop) return null;

      const grid = state.gridData;

      const foundJ = this._binSearch(this._latBot, this._latTop, lat);
      if (foundJ < 0) return null;
      const foundI = this._binSearch(this._lonLeft, this._lonRight, lon);
      if (foundI < 0) return null;

      const idx = foundJ * grid.nx + foundI;
      const v = grid.values[idx];
      if (typeof v !== "number" || Number.isNaN(v)) return null;
      if (grid.fillValue !== null && v === grid.fillValue) return null;
      return { value: v, i: foundI, j: foundJ };
    },
  });
}
