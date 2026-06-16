import { parseNameList } from "../utils.js";

export function cleanName(name) {
  return name.replace(/^\//, "");
}

export function getAttrs(item) {
  const attrs = item.attrs;
  const result = {};
  for (const key of Object.keys(attrs)) {
    try {
      result[key] = attrs[key].json_value;
    } catch (e) {
      // skip unreadable attrs
    }
  }
  return result;
}

export function parseFlagMeanings(v) {
  if (!v) return [];

  let str;
  if (typeof v === "string") {
    str = v;
  } else if (Array.isArray(v)) {
    if (v.length <= 1) {
      str = v.length === 1 ? String(v[0]) : "";
    } else {
      return v.map(String);
    }
  } else {
    return [String(v)];
  }

  str = str.trim();
  if (!str) return [];

  return str.split(/[\s,，、;；]+/u).filter(Boolean);
}

export function detectRole(name, shape, attrs) {
  const units = String(attrs.units || "").toLowerCase();
  const stdName = String(attrs.standard_name || "").toLowerCase();
  const axis = String(attrs.axis || "").toUpperCase();
  const nl = name.toLowerCase();

  if (
    units.includes("degrees_east") ||
    units.includes("degree_east") ||
    stdName === "longitude" ||
    axis === "X" ||
    ["lon", "longitude", "x"].includes(nl)
  ) {
    return "lon";
  }
  if (
    units.includes("degrees_north") ||
    units.includes("degree_north") ||
    stdName === "latitude" ||
    axis === "Y" ||
    ["lat", "latitude", "y"].includes(nl)
  ) {
    return "lat";
  }
  if (
    units.includes("since") ||
    stdName === "time" ||
    axis === "T" ||
    ["time", "t"].includes(nl)
  ) {
    return "time";
  }
  return "other";
}

export function isCoordHeuristic(name, attrs) {
  if (attrs.CLASS === "DIMENSION_SCALE") return true;
  return ["lon", "lat", "time", "longitude", "latitude", "x", "y", "z", "depth"].includes(name.toLowerCase());
}

export function decodeTime(values, attrs) {
  const units = attrs.units || "";
  const match = units.match(/^(\w+)\s+since\s+(.+)/i);
  if (!match) return values.map(v => String(v));
  const multMap = {
    days: 86400000,
    hours: 3600000,
    minutes: 60000,
    seconds: 1000,
  };
  const mult = multMap[match[1].toLowerCase()] || 86400000;
  const since = new Date(match[2].trim());
  if (isNaN(since.getTime())) return values.map(v => String(v));
  return values.map(v => new Date(since.getTime() + Number(v) * mult).toISOString());
}

export function findSpatialDims(dims) {
  let lonDim = null;
  let latDim = null;
  for (const [name, info] of Object.entries(dims)) {
    if (info.role === "lon" && !lonDim) lonDim = { name, ...info };
    if (info.role === "lat" && !latDim) latDim = { name, ...info };
  }
  return { lonDim, latDim };
}

export function findTimeDim(varMeta) {
  if (!varMeta || !varMeta.coords || !varMeta.dims) return null;
  for (let i = 0; i < varMeta.coords.length; i++) {
    if (varMeta.coords[i] === "time") {
      return { name: varMeta.dims[i], axis: i };
    }
  }
  return null;
}

export function matchDims(shape, dimInfo, attrs = {}, varName = "") {
  const dims = Object.entries(dimInfo).map(([name, info]) => ({ name, ...info }));
  const preferredNames = new Set([
    ...parseNameList(attrs.dimensions),
    ...parseNameList(attrs.coordinates),
    ...parseNameList(attrs._Netcdf4Coordinates),
  ].map(name => name.toLowerCase()));

  const result = [];
  const used = new Set();

  for (let axis = 0; axis < shape.length; axis++) {
    const size = shape[axis];
    const candidates = dims.filter(dim => !used.has(dim.name) && dim.size === size);
    let matched = null;

    if (candidates.length) {
      matched = candidates.find(dim => preferredNames.has(dim.name.toLowerCase())) || null;
    }
    if (!matched && candidates.length === 1) {
      matched = candidates[0];
    }
    if (!matched && candidates.length > 1) {
      const preferredRole =
        axis === 0 ? "time" :
        axis === shape.length - 2 ? "lat" :
        axis === shape.length - 1 ? "lon" :
        null;
      if (preferredRole) {
        const roleMatches = candidates.filter(dim => dim.role === preferredRole);
        if (roleMatches.length === 1) matched = roleMatches[0];
      }
    }
    if (!matched && candidates.length > 1) {
      matched = candidates.find(dim => dim.name.toLowerCase() === varName.toLowerCase()) || candidates[0];
    }

    if (matched) used.add(matched.name);
    result.push(matched ? matched.name : null);
  }
  return result;
}

export function closeCurrentFile(currentFile, FS, currentFileName) {
  if (!currentFile) return;
  try {
    currentFile.close();
  } catch (e) {
    // ignore
  }
  try {
    FS.unlink(currentFileName);
  } catch (e) {
    // ignore
  }
}

export function loadNetcdfMetadata(file, h5wasm, FS) {
  const currentFileName = `_nc_${Date.now()}.nc`;
  return file.arrayBuffer().then(ab => {
    const buf = new Uint8Array(ab);
    FS.writeFile(currentFileName, buf);
    const currentFile = new h5wasm.File(currentFileName, "r");

    const names = currentFile.keys();
    const coordCandidates = [];
    const dataCandidates = [];

    for (const rawName of names) {
      const item = currentFile.get(rawName);
      if (!item || !item.metadata) continue;
      if (item.metadata.shape.length === 0) continue;

      const clean = cleanName(rawName);
      const attrs = getAttrs(item);
      const shape = item.metadata.shape;
      const role = detectRole(clean, shape, attrs);

      if (shape.length === 1 && (role !== "other" || isCoordHeuristic(clean, attrs))) {
        coordCandidates.push({ name: clean, item, attrs, role });
      } else {
        dataCandidates.push({ name: clean, item, attrs, role });
      }
    }

    const dims = {};
    for (const candidate of coordCandidates) {
      const size = candidate.item.metadata.shape[0];
      const rawValues = Array.from(candidate.item.value);
      const values = rawValues.map(v => typeof v === "bigint" ? Number(v) : v);
      dims[candidate.name] = {
        role: candidate.role,
        size,
        values,
        units: candidate.attrs.units || "",
      };
      if (candidate.role === "time") {
        dims[candidate.name].iso_values = decodeTime(values, candidate.attrs);
      }
    }

    const variables = [];
    for (const candidate of dataCandidates) {
      const shape = candidate.item.metadata.shape;
      const ndim = shape.length;
      const matchedDims = ndim > 0 ? matchDims(shape, dims, candidate.attrs, candidate.name) : [];

      const info = {
        name: candidate.name,
        long_name: candidate.attrs.long_name || candidate.name,
        shape,
        ndim,
        coords: matchedDims.map(dim => (dim ? (dims[dim]?.role || dim) : "unknown")),
        dims: matchedDims,
        units: candidate.attrs.units || "",
        fill_value: "_FillValue" in candidate.attrs ? Number(candidate.attrs._FillValue) : null,
      };

      if ("flag_values" in candidate.attrs) {
        info.type = "category";
        info.labels = parseFlagMeanings(candidate.attrs.flag_meanings);
        info.flag_values = Array.from(candidate.attrs.flag_values ?? []);
      } else {
        info.type = "continuous";
      }
      variables.push(info);
    }

    return {
      currentFile,
      currentFileName,
      ncMeta: { dims, variables },
    };
  });
}
