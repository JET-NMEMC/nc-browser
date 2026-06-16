import { getAttrs, parseFlagMeanings } from "./parser.js";

export function getItem(currentFile, name) {
  const item = currentFile.get(name);
  if (item && item.metadata) return item;
  return currentFile.get(`/${name}`);
}

export function buildSliceRanges(shape, axis, index) {
  return shape.map((size, i) => (i === axis ? [index, index + 1] : [0, size]));
}

// ── Single-pass: convert → scale/offset → Float32Array + range ──
function buildFloat32Grid(data, ny, nx, attrs) {
  const scale = "scale_factor" in attrs ? Number(attrs.scale_factor) : null;
  const offset = "add_offset" in attrs ? Number(attrs.add_offset) : null;
  const rawFill = "_FillValue" in attrs ? Number(attrs._FillValue) : null;
  const s = scale ?? 1;
  const o = offset ?? 0;
  const fillValue = rawFill !== null ? rawFill * s + o : null;

  const total = ny * nx;
  const out = new Float32Array(total);

  let min = Infinity;
  let max = -Infinity;

  if (ArrayBuffer.isView(data)) {
    for (let i = 0; i < total; i++) {
      const v = Number(data[i]) * s + o;
      out[i] = v;
      if (fillValue !== null && v === fillValue) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  } else if (Array.isArray(data)) {
    const flat = data.flat ? data.flat(Infinity) : data;
    for (let i = 0; i < total; i++) {
      const raw = typeof flat[i] === "bigint" ? Number(flat[i]) : flat[i];
      const v = raw * s + o;
      out[i] = v;
      if (fillValue !== null && v === fillValue) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  } else {
    const v = Number(data) * s + o;
    out[0] = v;
    if (fillValue === null || v !== fillValue) {
      min = max = v;
    }
  }

  if (min === Infinity) {
    min = 0; max = 1;
  } else if (min === max) {
    const delta = Math.abs(max) || 1;
    min = max - delta;
    max = max + delta;
  }

  return { values: out, ny, nx, fillValue, range: [min, max] };
}

export function extractGridData(ds, varMeta, timeIdx) {
  const sourceShape = [...ds.metadata.shape];
  let shape = [...sourceShape];
  const timeAxis = varMeta?.timeAxis ?? null;
  const timeStep = timeIdx !== undefined && timeIdx !== null ? parseInt(timeIdx, 10) : null;

  let data;
  if (timeAxis !== null) {
    if (timeStep === null || Number.isNaN(timeStep)) {
      return { error: "时间步无效", ndim: shape.length, shape };
    }
    if (timeStep < 0 || timeStep >= shape[timeAxis]) {
      return { error: `时间步超出范围: ${timeStep + 1}`, ndim: shape.length, shape };
    }
    data = ds.slice(buildSliceRanges(shape, timeAxis, timeStep));
    shape = shape.filter((_, index) => index !== timeAxis);
  } else {
    data = ds.value;
  }

  if (shape.length !== 2) {
    return {
      error: `变量维度为 ${shape.length}，仅支持 2D 格网数据`,
      ndim: shape.length,
      shape,
      sourceShape,
    };
  }

  const attrs = getAttrs(ds);
  const ny = shape[0];
  const nx = shape[1];
  const grid = buildFloat32Grid(data, ny, nx, attrs);

  const isCategory = "flag_values" in attrs;
  const result = {
    variable: varMeta.name,
    long_name: attrs.long_name || varMeta.name,
    type: isCategory ? "category" : "continuous",
    grid,
    shape: [ny, nx],
  };

  if (!isCategory) {
    result.dataRange = grid.range;
    return result;
  }

  result.flag_values = Array.from(attrs.flag_values ?? []).map(v => typeof v === "bigint" ? Number(v) : v);
  result.fill_value = Number(attrs._FillValue) || 0;
  const rawLabels = parseFlagMeanings(attrs.flag_meanings);
  result.labels = rawLabels;
  result.catLabels = result.flag_values.map((fv, i) => (i < rawLabels.length ? String(rawLabels[i]) : String(fv)));
  return result;
}
