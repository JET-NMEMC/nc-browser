export function setStatus(node, text, className = "") {
  node.replaceChildren();
  if (!className) {
    node.textContent = text;
    return;
  }
  const span = document.createElement("span");
  span.className = className;
  span.textContent = text;
  node.appendChild(span);
}

export function setInlineLabelItems(container, labels) {
  container.replaceChildren();
  for (const label of labels) {
    const span = document.createElement("span");
    span.textContent = label.text;
    if (label.title) span.title = label.title;
    if (label.align) span.style.textAlign = label.align;
    container.appendChild(span);
  }
}

export function clearGridCache(layer) {
  delete layer._latBot;
  delete layer._latTop;
  delete layer._lonLeft;
  delete layer._lonRight;
}

export function getArrayMinMax(values) {
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return [min, max];
}

export function parseNameList(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.map(v => String(v).trim()).filter(Boolean);
  }
  return String(value)
    .split(/[\s,，、;；]+/u)
    .map(v => v.trim())
    .filter(Boolean);
}

export function fmt(v) {
  return Math.abs(v) < 0.01 ? v.toExponential(2) : v.toFixed(3);
}
