import { continuousColor, continuousColorRGB, isRenderableValue } from "./colors.js";
import { clearGridCache } from "./utils.js";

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

      let j0 = 0;
      let j1 = nlat - 1;
      while (j0 < nlat && this._latTop[j0] < bMin) j0++;
      while (j1 >= 0 && this._latBot[j1] > bMax) j1--;
      if (j0 > j1) return;

      let i0 = 0;
      let i1 = nlon - 1;
      while (i0 < nlon && this._lonRight[i0] < tMin) i0++;
      while (i1 >= 0 && this._lonLeft[i1] > tMax) i1--;
      if (i0 > i1) return;

      const lut = params.colorLUT;
      const currentVar = state.currentVar;
      const catType = currentVar && currentVar.type === "category";
      const flagValues = catType ? currentVar.flag_values : null;
      const catCols = catType ? currentVar.catColors : null;

      // ── Render mode: "auto" | "imageData" | "fillRect" ──
      const mode = params.renderMode || "auto";
      const useImageData = mode === "imageData" || (mode === "auto" && nlon * nlat > 40000);

      // Pre-compute category colors as [R, G, B] (ImageData only)
      let catRGBs = null;
      if (useImageData && catType && catCols) {
        catRGBs = catCols.map(h => [
          parseInt(h.slice(1, 3), 16),
          parseInt(h.slice(3, 5), 16),
          parseInt(h.slice(5, 7), 16),
        ]);
      }

      // ImageData buffer setup
      let imgData = null;
      let buf = null;
      if (useImageData) {
        imgData = ctx.createImageData(ts, ts);
        buf = imgData.data;
      } else {
        ctx.clearRect(0, 0, ts, ts);
      }

      for (let j = j0; j <= j1; j++) {
        const py0 = Math.round(((bMax - this._latTop[j]) / (bMax - bMin)) * ts);
        const py1 = Math.round(((bMax - this._latBot[j]) / (bMax - bMin)) * ts);
        const y0 = Math.max(0, Math.min(ts, Math.min(py0, py1)));
        const y1 = Math.max(0, Math.min(ts, Math.max(py0, py1)));
        const h = y1 - y0;
        if (h <= 0) continue;

        for (let i = i0; i <= i1; i++) {
          const valueIndex = j * grid.nx + i;
          const v = values[valueIndex];
          if (!isRenderableValue(v, grid.fillValue)) continue;

          // ── Resolve color ──
          let color;
          if (useImageData) {
            if (catType) {
              const fi = flagValues.indexOf(Math.round(v));
              color = fi >= 0 && fi < catRGBs.length ? catRGBs[fi] : null;
            } else if (lut) {
              const idx = Math.round(((v - lut.min) / (lut.max - lut.min)) * 255);
              if (idx < 0 || idx > 255) continue;
              color = lut.colors[idx];
            } else {
              color = continuousColorRGB(v, params.dataRange || [0, 1]);
            }
          } else {
            if (catType) {
              const fi = flagValues.indexOf(Math.round(v));
              color = fi >= 0 && fi < catCols.length ? catCols[fi] : null;
            } else if (lut) {
              const idx = Math.round(((v - lut.min) / (lut.max - lut.min)) * 255);
              if (idx < 0 || idx > 255) continue;
              const [r, g, b] = lut.colors[idx];
              color = `rgb(${r},${g},${b})`;
            } else {
              color = continuousColor(v, params.dataRange || [0, 1]);
            }
          }
          if (!color) continue;

          const px0 = Math.round(((this._lonLeft[i] - tMin) / (tMax - tMin)) * ts);
          const px1 = Math.round(((this._lonRight[i] - tMin) / (tMax - tMin)) * ts);
          const x0 = Math.max(0, Math.min(ts, Math.min(px0, px1)));
          const x1 = Math.max(0, Math.min(ts, Math.max(px0, px1)));
          const w = x1 - x0;
          if (w <= 0) continue;

          if (useImageData) {
            // ImageData: write pixels to buffer
            for (let dy = 0; dy < h; dy++) {
              const off = ((y0 + dy) * ts + x0) * 4;
              for (let dx = 0; dx < w; dx++) {
                const p = off + dx * 4;
                buf[p] = color[0];
                buf[p + 1] = color[1];
                buf[p + 2] = color[2];
                buf[p + 3] = 255;
              }
            }
          } else {
            ctx.fillStyle = color;
            ctx.fillRect(x0, y0, w, h);
          }
        }
      }

      if (useImageData) {
        ctx.putImageData(imgData, 0, 0);
      }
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
