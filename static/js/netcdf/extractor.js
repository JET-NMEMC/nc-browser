import { dataRange } from "../colors.js";
import { getAttrs, parseFlagMeanings } from "./parser.js";

export function getItem(currentFile, name) {
  const item = currentFile.get(name);
  if (item && item.metadata) return item;
  return currentFile.get(`/${name}`);
}

export function buildSliceRanges(shape, axis, index) {
  return shape.map((size, i) => (i === axis ? [index, index + 1] : [0, size]));
}

export function flattenDataValues(data) {
  if (ArrayBuffer.isView(data)) return data;
  if (Array.isArray(data)) return data.flat ? data.flat(Infinity) : data;
  return [data];
}

export function extractGridData(ds, varMeta, timeIdx) {
  const sourceShape = [...ds.metadata.shape];
  let shape = [...sourceShape];
  let data = ds.value;
  const timeAxis = varMeta?.timeAxis ?? null;
  const timeStep = timeIdx !== undefined && timeIdx !== null ? parseInt(timeIdx, 10) : null;

  if (timeAxis !== null) {
    if (timeStep === null || Number.isNaN(timeStep)) {
      return { error: "时间步无效", ndim: shape.length, shape };
    }
    if (timeStep < 0 || timeStep >= shape[timeAxis]) {
      return { error: `时间步超出范围: ${timeStep + 1}`, ndim: shape.length, shape };
    }
    data = ds.slice(buildSliceRanges(shape, timeAxis, timeStep));
    shape = shape.filter((_, index) => index !== timeAxis);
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
  const fillValue = "_FillValue" in attrs ? Number(attrs._FillValue) : null;
  const ny = shape[0];
  const nx = shape[1];
  const values = flattenDataValues(data);
  const grid = { values, ny, nx, fillValue, range: null };

  const isCategory = "flag_values" in attrs;
  const result = {
    variable: varMeta.name,
    long_name: attrs.long_name || varMeta.name,
    type: isCategory ? "category" : "continuous",
    grid,
    shape: [ny, nx],
  };

  if (!isCategory) {
    result.dataRange = dataRange(grid);
    return result;
  }

  result.flag_values = Array.from(attrs.flag_values ?? []);
  result.fill_value = Number(attrs._FillValue) || 0;
  const rawLabels = parseFlagMeanings(attrs.flag_meanings);
  result.labels = rawLabels;
  result.catLabels = result.flag_values.map((fv, i) => (i < rawLabels.length ? String(rawLabels[i]) : String(fv)));
  return result;
}
