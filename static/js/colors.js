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

export function buildColorLUT(range) {
  const rgb = new Uint8Array(768);
  for (let i = 0; i < 256; i++) {
    const [r, g, b] = continuousColorRGB(range[0] + (i / 255) * (range[1] - range[0]), range);
    rgb[i * 3] = r;
    rgb[i * 3 + 1] = g;
    rgb[i * 3 + 2] = b;
  }
  return { rgb, min: range[0], max: range[1] };
}
