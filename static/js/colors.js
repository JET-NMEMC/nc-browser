import { getPalette, DEFAULT_PALETTE_ID } from "./palettes.js";

// ── Palette state (module-level, updated on palette change) ──
let currentStops = getPalette(DEFAULT_PALETTE_ID).stops;

export function setPalette(stops) {
  currentStops = stops;
}

// ── Generic color interpolation ──
function interpColor(t) {
  t = Math.max(0, Math.min(1, t));
  let i = 0;
  for (; i < currentStops.length - 1; i++) {
    if (t >= currentStops[i][0] && t <= currentStops[i + 1][0]) break;
  }
  if (i >= currentStops.length - 1) {
    const last = currentStops[currentStops.length - 1];
    return [last[1][0], last[1][1], last[1][2]];
  }
  const s = (t - currentStops[i][0]) / (currentStops[i + 1][0] - currentStops[i][0]);
  const c0 = currentStops[i][1];
  const c1 = currentStops[i + 1][1];
  return [
    Math.round(c0[0] + (c1[0] - c0[0]) * s),
    Math.round(c0[1] + (c1[1] - c0[1]) * s),
    Math.round(c0[2] + (c1[2] - c0[2]) * s),
  ];
}

function calcRGB(v, range) {
  const t = (v - range[0]) / (range[1] - range[0]);
  return interpColor(t);
}

export function continuousColor(v, range) {
  const [r, g, b] = calcRGB(v, range);
  return `rgb(${r},${g},${b})`;
}

export function continuousColorRGB(v, range) {
  return calcRGB(v, range);
}

export function buildCategoryColors(count) {
  const colors = [];
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    const [r, g, b] = interpColor(t);
    const hex = c => c.toString(16).padStart(2, "0");
    colors.push(`#${hex(r)}${hex(g)}${hex(b)}`);
  }
  return colors;
}

export function isRenderableValue(value, fillValue) {
  if (value === null || value === undefined) return false;
  if (typeof value !== "number") return false;
  if (Number.isNaN(value)) return false;
  if (fillValue !== null && value === fillValue) return false;
  return true;
}

export function dataRange(grid) {
  if (grid.range) return grid.range;
  let min = Infinity;
  let max = -Infinity;
  for (const v of grid.values) {
    if (isRenderableValue(v, grid.fillValue)) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (min === Infinity) {
    grid.range = [0, 1];
    return grid.range;
  }
  if (min === max) {
    const delta = Math.abs(max) || 1;
    grid.range = [max - delta, max + delta];
    return grid.range;
  }
  grid.range = [min, max];
  return grid.range;
}

export function buildColorLUT(range) {
  const colors = new Array(256);
  for (let i = 0; i < 256; i++) {
    colors[i] = continuousColorRGB(range[0] + (i / 255) * (range[1] - range[0]), range);
  }
  return { colors, min: range[0], max: range[1] };
}
