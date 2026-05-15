import { continuousColor } from "./colors.js";
import { fmt, setInlineLabelItems } from "./utils.js";

export function createColorbarControl() {
  const ColorbarControl = L.Control.extend({
    options: { position: "bottomright" },
    onAdd: function () {
      const dpr = window.devicePixelRatio || 1;
      this._dpr = dpr;
      this._logicalW = 240;
      this._logicalH = 30;
      const div = L.DomUtil.create("div", "leaflet-control-colorbar");
      this._canvas = L.DomUtil.create("canvas", "", div);
      this._labels = L.DomUtil.create("div", "colorbar-labels", div);
      this._canvas.width = this._logicalW * dpr;
      this._canvas.height = this._logicalH * dpr;
      div.style.display = "none";
      return div;
    },
    update: function (variable, gridData) {
      if (!variable) {
        this._container.style.display = "none";
        return;
      }
      this._container.style.display = "block";
      const ctx = this._canvas.getContext("2d");
      const dpr = this._dpr;
      const w = this._logicalW;
      const h = this._logicalH;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      if (variable.type === "category") {
        const colors = variable.catColors || [];
        const labels = variable.catLabels || [];
        const n = colors.length;
        const bw = w / n;
        for (let i = 0; i < n; i++) {
          ctx.fillStyle = colors[i];
          ctx.fillRect(i * bw, 0, bw, h);
        }
        ctx.restore();
        this._labels.style.display = "grid";
        this._labels.style.gridTemplateColumns = `repeat(${n}, 1fr)`;
        this._labels.style.width = `${w}px`;
        setInlineLabelItems(this._labels, labels.map(label => ({
          text: label,
          title: label,
          align: "center",
        })));
        return;
      }

      const range = gridData ? gridData.range : [0, 1];
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        const v = range[0] + t * (range[1] - range[0]);
        grad.addColorStop(t, continuousColor(v, range));
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();

      this._labels.style.display = "flex";
      this._labels.style.gridTemplateColumns = "";
      this._labels.style.justifyContent = "space-between";
      this._labels.style.width = "";
      setInlineLabelItems(this._labels, [
        { text: fmt(range[0]) },
        { text: fmt((range[0] + range[1]) / 2) },
        { text: fmt(range[1]) },
      ]);
    },
  });

  return new ColorbarControl();
}
