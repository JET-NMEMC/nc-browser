// ═══════════════════════════════════════════════════════════════
// h5wasm — 纯浏览器端 NetCDF4 读取
// ═══════════════════════════════════════════════════════════════
import h5wasm from "../lib/h5wasm/hdf5_hl.js";
import { createColorbarControl } from "./colorbar.js";
import { buildColorLUT, setPalette, buildCategoryColors } from "./colors.js";
import { getPalette, DEFAULT_PALETTE_ID } from "./palettes.js";
import { createGridCanvasLayer } from "./grid-layer.js";
import {
  closeCurrentFile,
  findSpatialDims,
  findTimeDim,
  loadNetcdfMetadata,
} from "./netcdf/parser.js";
import { extractGridData, getItem } from "./netcdf/extractor.js";
import { createPanelController } from "./ui/panel.js";
import { fmt, getArrayMinMax } from "./utils.js";

const Module = await h5wasm.ready;
const FS = Module.FS;

// ═══════════════════════════════════════════════════════════════
// State
// ═══════════════════════════════════════════════════════════════
let currentFile = null;
let currentFileName = "";
let ncMeta = null;
let currentVar = null;
let currentVarMeta = null;
let gridData = null;
let gridLayer = null;

let timeIndex = 0;
let timeTotal = 0;
let timeValues = [];
let timeLabels = [];
let requestId = 0;

// 渲染模式: "auto" | "imageData" | "fillRect"
// const RENDER_MODE = "auto";
// const RENDER_MODE = "fillRect";
const RENDER_MODE = "imageData";

// ═══════════════════════════════════════════════════════════════
// Leaflet map
// ═══════════════════════════════════════════════════════════════
const map = L.map("map", { center: [23.2, 116.8], zoom: 10 });
const GridCanvasLayer = createGridCanvasLayer();

const esriImagery = L.tileLayer(
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  { attribution: "Tiles &copy; Esri", maxZoom: 19 }
);
esriImagery.addTo(map);

const colorbarControl = createColorbarControl().addTo(map);
const panel = createPanelController({
  onFileSelected: loadFile,
  onVariableSelected: loadVariable,
  onPrevStep: () => goToStep(timeIndex - 1),
  onNextStep: () => goToStep(timeIndex + 1),
  onStepInput: val => {
    if (!isNaN(val) && val >= 1 && val <= timeTotal) {
      goToStep(val - 1);
    } else {
      panel.setTimeStepValue(timeIndex + 1);
    }
  },
  onPaletteSelected: onPaletteChange,
});

// ── Mouse hover query ──
let hoverTooltip = null;
map.on("mousemove", function (e) {
  if (!gridLayer) return;
  if (hoverTooltip) { map.closeTooltip(hoverTooltip); hoverTooltip = null; }
  const result = gridLayer.queryValue(e.latlng.lat, e.latlng.lng);
  if (!result) return;
  hoverTooltip = L.tooltip({ permanent: true, direction: "top", offset: [0, -10] })
    .setLatLng(e.latlng)
    .setContent(fmt(result.value))
    .addTo(map);
});

function getRenderState() {
  return { ncMeta, currentVar, gridData };
}

// ═══════════════════════════════════════════════════════════════
// Palette switching (called on UI selection)
// ═══════════════════════════════════════════════════════════════
function onPaletteChange(paletteId) {
  const palette = getPalette(paletteId);
  setPalette(palette.stops);
  if (!currentVar) return;

  if (currentVar.type === "continuous") {
    const range = gridData?.range;
    if (!range) return;
    gridLayer?.setParams({ colorLUT: buildColorLUT(range), dataRange: range });
  } else {
    const n = currentVar.catLabels?.length || 0;
    if (n) {
      currentVar.catColors = buildCategoryColors(n);
      gridLayer?.redraw();
    }
  }
  colorbarControl.update(currentVar, gridData);
}

function renderGridLayer(varResult) {
  const { lonDim, latDim } = findSpatialDims(ncMeta.dims);
  const opts = {
    lonDim,
    latDim,
    getState: getRenderState,
    renderMode: RENDER_MODE,
  };

  if (varResult.type === "continuous") {
    const range = varResult.grid.range;
    opts.dataRange = range;
    opts.colorLUT = buildColorLUT(range);
  }

  if (gridLayer) {
    gridLayer.setParams(opts);
  } else {
    gridLayer = new GridCanvasLayer(opts).addTo(map);
  }

  colorbarControl.update(varResult, varResult.grid);
}

// ═══════════════════════════════════════════════════════════════
// File loading
// ═══════════════════════════════════════════════════════════════
async function loadFile(file) {
  closeCurrentFile(currentFile, FS, currentFileName);

  gridData = null;
  currentVar = null;
  currentVarMeta = null;
  ncMeta = null;
  panel.setFileInfo(null);
  panel.setVarAttrs(null);
  if (gridLayer) {
    map.removeLayer(gridLayer);
    gridLayer = null;
  }

  try {
    panel.setFileLoading();
    const loaded = await loadNetcdfMetadata(file, h5wasm, FS);
    currentFile = loaded.currentFile;
    currentFileName = loaded.currentFileName;
    ncMeta = loaded.ncMeta;

    panel.setFileStatus(`已加载: ${file.name} (${ncMeta.variables.length} 个变量)`, "status-ok");
    panel.setVariableOptions(ncMeta.variables);

    const { lonDim, latDim } = findSpatialDims(ncMeta.dims);
    if (lonDim && latDim && lonDim.values && latDim.values) {
      const [latMin, latMax] = getArrayMinMax(latDim.values);
      const [lonMin, lonMax] = getArrayMinMax(lonDim.values);
      map.fitBounds([[latMin, lonMin], [latMax, lonMax]]);
    }

    // Build file summary
    const lines = [];
    const slat = latDim ? `纬度: ${getArrayMinMax(latDim.values).map(v => v.toFixed(2)).join(" ~ ")}` : null;
    const slon = lonDim ? `经度: ${getArrayMinMax(lonDim.values).map(v => v.toFixed(2)).join(" ~ ")}` : null;
    if (slat || slon) lines.push([slat, slon].filter(Boolean).join(" &nbsp;| "));
    if (latDim) lines.push(`格网: ${latDim.values.length}行 × ${lonDim?.values.length || "?"}列`);
    // Check for time dimension
    for (const [name, dim] of Object.entries(ncMeta.dims)) {
      if (dim.role === "time" && dim.iso_values) {
        lines.push(`时间: ${dim.iso_values[0]} ~ ${dim.iso_values[dim.iso_values.length - 1]} (${dim.values.length}步)`);
        break;
      }
    }
    panel.setFileInfo(lines.join("<br>"));

    panel.showVariableSection();
    if (!ncMeta.variables.length) {
      panel.setFileStatus("未发现可用变量", "status-err");
    }
  } catch (e) {
    panel.setFileStatus(`无法打开文件: ${e.message}`, "status-err");
    console.error(e);
  }
}

async function loadVariable(varname) {
  if (!currentFile) return;

  const varMeta = ncMeta.variables.find(v => v.name === varname);
  if (!varMeta) {
    panel.setFileStatus(`变量不存在: ${varname}`, "status-err");
    return;
  }

  const timeDim = findTimeDim(varMeta);

  if (timeDim) {
    const dimInfo = ncMeta.dims[timeDim.name];
    timeTotal = dimInfo.values.length;
    timeValues = dimInfo.values;
    timeLabels = dimInfo.iso_values || dimInfo.values.map(v => String(v));
    timeIndex = 0;
    panel.showTimeControls(timeTotal, timeLabels, timeIndex);
  } else {
    panel.hideTimeControls();
    timeTotal = 0;
    timeValues = [];
    timeLabels = [];
  }

  currentVarMeta = { ...varMeta, timeAxis: timeDim ? timeDim.axis : null };
  const result = await loadVariableAtTime(varname, currentVarMeta, timeDim ? timeIndex : undefined);
  if (!result) return;

  // Build category colors from current palette (data extraction is color-agnostic)
  if (result.type === "category" && result.catLabels?.length) {
    result.catColors = buildCategoryColors(result.catLabels.length);
  }

  currentVar = result;
  gridData = result.grid;
  renderGridLayer(result);

  // Show variable attributes (unified order for both types)
  const alines = [];
  const isCat = currentVarMeta.type === "category";
  alines.push(`类型: ${isCat ? "分类" : "连续"}`);
  if (currentVarMeta.units) alines.push(`单位: ${currentVarMeta.units}`);
  if (currentVarMeta.fill_value != null) alines.push(`缺省值: ${currentVarMeta.fill_value}`);
  if (isCat) {
    if (result.catLabels?.length) alines.push(`分类: ${result.catLabels.join(", ")}`);
  } else {
    if (result.grid.range) alines.push(`范围: ${fmt(result.grid.range[0])} ~ ${fmt(result.grid.range[1])}`);
  }
  alines.push(`格网: ${result.shape[0]} × ${result.shape[1]}`);
  panel.setVarAttrs(alines.join("<br>"));
}

// ═══════════════════════════════════════════════════════════════
// Shared: load data for variable at given time step
// ═══════════════════════════════════════════════════════════════
async function loadVariableAtTime(varname, varMeta, timeIdx) {
  const rid = ++requestId;
  try {
    const item = getItem(currentFile, varname);
    if (rid !== requestId) return null;
    if (!item) {
      panel.setFileStatus(`变量不存在: ${varname}`, "status-err");
      return null;
    }

    const result = extractGridData(item, varMeta, timeIdx);
    if (rid !== requestId) return null;

    if (result.error) {
      if (result.ndim && result.ndim !== 2) {
        panel.setFileStatus(`变量为 ${result.ndim} 维数据 (${result.shape.join("×")})，仅支持 2D 地图格网。`, "status-err");
      } else {
        panel.setFileStatus(result.error, "status-err");
      }
      return null;
    }

    return result;
  } catch (e) {
    if (rid === requestId) {
      panel.setFileStatus(`错误: ${e.message}`, "status-err");
    }
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════
// Time navigation
// ═══════════════════════════════════════════════════════════════
function updateTimeLabel() {
  panel.updateTimeLabel(timeIndex, timeTotal, timeLabels);
}

async function goToStep(step) {
  if (timeTotal === 0 || !currentVarMeta) return;

  const idx = Math.max(0, Math.min(timeTotal - 1, step));
  if (idx === timeIndex) return;

  timeIndex = idx;
  updateTimeLabel();
  panel.setTimeStepValue(idx + 1);

  const result = await loadVariableAtTime(currentVar.variable, currentVarMeta, timeIndex);
  if (!result) return;

  currentVar = result;
  gridData = result.grid;
  renderGridLayer(result);
}

console.log("h5wasm NC 浏览器已就绪");
