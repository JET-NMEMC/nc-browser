import { setStatus } from "../utils.js";
import { PALETTES, DEFAULT_PALETTE_ID } from "../palettes.js";

export function createPanelController(handlers) {
  const elements = {
    fileInput: document.getElementById("file-input"),
    fileStatus: document.getElementById("file-status"),
    fileInfo: document.getElementById("file-info"),
    varSection: document.getElementById("var-section"),
    varSelect: document.getElementById("var-select"),
    varAttrs: document.getElementById("var-attrs"),
    timeSection: document.getElementById("time-section"),
    timePrev: document.getElementById("time-prev"),
    timeNext: document.getElementById("time-next"),
    timeStep: document.getElementById("time-step"),
    timeDisplay: document.getElementById("time-display"),
    timeIso: document.getElementById("time-iso"),
    paletteTrigger: document.getElementById("palette-trigger"),
    paletteLabel: document.getElementById("palette-label"),
    palettePreview: document.getElementById("palette-preview"),
    paletteMenu: document.getElementById("palette-menu"),
  };

  // ── Palette selector (custom dropdown) ──
  function stopsToCSS(stops) {
    const s = stops.map(([pos, [r, g, b]]) =>
      `rgb(${r},${g},${b}) ${Math.round(pos * 100)}%`
    );
    return `linear-gradient(90deg, ${s.join(", ")})`;
  }
  function selectPalette(id) {
    const p = PALETTES.find(x => x.id === id) || PALETTES[0];
    elements.palettePreview.style.background = stopsToCSS(p.stops);
    elements.paletteLabel.textContent = p.name;
    elements.paletteTrigger.setAttribute("aria-expanded", "false");
    elements.paletteMenu.classList.remove("open");
    // Highlight active item
    elements.paletteMenu.querySelectorAll(".palette-item").forEach(el => {
      el.classList.toggle("active", el.dataset.id === id);
    });
    handlers.onPaletteSelected?.(id);
  }
  // Populate dropdown
  for (const p of PALETTES) {
    const item = document.createElement("div");
    item.className = "palette-item";
    if (p.id === DEFAULT_PALETTE_ID) item.classList.add("active");
    item.dataset.id = p.id;
    const bar = document.createElement("span");
    bar.className = "palette-preview";
    bar.style.background = stopsToCSS(p.stops);
    const name = document.createElement("span");
    name.className = "palette-name";
    name.textContent = p.name;
    item.appendChild(bar);
    item.appendChild(name);
    item.onclick = e => {
      e.stopPropagation();
      selectPalette(p.id);
    };
    elements.paletteMenu.appendChild(item);
  }
  // Set trigger preview to default
  selectPalette(DEFAULT_PALETTE_ID);
  // Toggle dropdown
  elements.paletteTrigger.onclick = e => {
    e.stopPropagation();
    const open = elements.paletteMenu.classList.toggle("open");
    elements.paletteTrigger.setAttribute("aria-expanded", String(open));
  };
  // Close on outside click
  document.addEventListener("click", () => {
    elements.paletteMenu.classList.remove("open");
    elements.paletteTrigger.setAttribute("aria-expanded", "false");
  });

  elements.fileInput.onchange = async e => {
    const file = e.target.files[0];
    if (!file || !handlers.onFileSelected) return;
    await handlers.onFileSelected(file);
  };

  elements.varSelect.onchange = () => {
    if (!handlers.onVariableSelected) return;
    handlers.onVariableSelected(elements.varSelect.value);
  };

  elements.timePrev.onclick = () => handlers.onPrevStep?.();
  elements.timeNext.onclick = () => handlers.onNextStep?.();
  elements.timeStep.onchange = () => {
    const val = parseInt(elements.timeStep.value, 10);
    handlers.onStepInput?.(val);
  };

  function setVariableOptions(vars, triggerChange = true) {
    const continuousVars = vars.filter(v => v.type === "continuous");
    const categoryVars = vars.filter(v => v.type === "category");
    elements.varSelect.replaceChildren();

    function appendGroup(label, items) {
      if (!items.length) return;
      const group = document.createElement("optgroup");
      group.label = label;
      for (const item of items) {
        const option = document.createElement("option");
        option.value = item.name;
        option.textContent = item.long_name;
        group.appendChild(option);
      }
      elements.varSelect.appendChild(group);
    }

    appendGroup("── 连续变量 ──", continuousVars);
    appendGroup("── 分类变量 ──", categoryVars);

    if (vars.length) {
      elements.varSection.style.display = "block";
      if (triggerChange) {
        elements.varSelect.dispatchEvent(new Event("change"));
      }
    }
  }

  function showTimeControls(total, labels, index = 0) {
    elements.timeStep.max = total;
    elements.timeSection.style.display = "flex";
    updateTimeLabel(index, total, labels);
    elements.timeStep.value = index + 1;
  }

  function hideTimeControls() {
    elements.timeSection.style.display = "none";
  }

  function updateTimeLabel(index, total, labels) {
    const safeIndex = Math.min(index, total - 1);
    elements.timeDisplay.textContent = `${safeIndex + 1} / ${total}`;
    elements.timeIso.textContent = labels[safeIndex] || "";
  }

  function setTimeStepValue(value) {
    elements.timeStep.value = value;
  }

  function setFileInfo(info) {
    const el = elements.fileInfo;
    if (!info) {
      el.style.display = "none";
      return;
    }
    el.innerHTML = info;
    el.style.display = "block";
  }

  function setVarAttrs(html) {
    const el = elements.varAttrs;
    if (!html) {
      el.style.display = "none";
      return;
    }
    el.innerHTML = html;
    el.style.display = "block";
  }

  return {
    elements,
    setFileLoading() {
      elements.fileStatus.textContent = "正在读取文件…";
    },
    setFileStatus(text, className = "") {
      setStatus(elements.fileStatus, text, className);
    },
    setVariableOptions,
    showVariableSection() {
      elements.varSection.style.display = "block";
    },
    showTimeControls,
    hideTimeControls,
    updateTimeLabel,
    setTimeStepValue,
    setFileInfo,
    setVarAttrs,
  };
}
