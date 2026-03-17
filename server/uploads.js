import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createHttpError } from "./http.js";

const SOURCE_LABELS = {
  xuzhou: "徐州",
  maanshan: "马鞍山"
};

export const CURVE_TYPE_LABELS = {
  "gate-current": "栅电流",
  transfer: "转移特性曲线",
  output: "输出特性"
};

const SOURCE_KEYS = Object.keys(SOURCE_LABELS);
const CURVE_STORE_DIR = path.join("data", "project-curves");
const CHART_OUTPUT_ROOT = path.join("output", "project-charts");
const PYTHON_RENDER_SCRIPT = path.join("scripts", "render_project_chart.py");
const uploadStore = new Map();

let pythonEnvironmentCache = null;
let pythonEnvironmentCachedAt = 0;

const CHART_TEMPLATES = [
  {
    id: "curve-gate-current-device",
    section: "curve",
    title: "栅电流单器件图",
    description: "查看单器件的 Ig-Vgs 曲线，并保留多次扫点叠加。",
    curveType: "gate-current",
    metricRequired: false,
    targetRequired: true
  },
  {
    id: "curve-transfer-device",
    section: "curve",
    title: "转移特性单器件图",
    description: "同一器件联看 Id-Vgs 与 Ig-Vgs，适合论文图和单点诊断。",
    curveType: "transfer",
    metricRequired: false,
    targetRequired: true
  },
  {
    id: "curve-output-device",
    section: "curve",
    title: "输出特性单器件图",
    description: "把同一器件的多条输出曲线合并到一张 Id-Vds 图里。",
    curveType: "output",
    metricRequired: false,
    targetRequired: true
  },
  {
    id: "curve-batch-overlay",
    section: "curve",
    title: "曲线批量对比图",
    description: "按当前筛选范围叠加多器件曲线，快速看批次整体差异。",
    curveType: "all",
    metricRequired: false,
    targetRequired: false
  },
  {
    id: "static-survival",
    section: "static",
    title: "器件剩余数与剩余率",
    description: "同一规格随时间推进的剩余器件数量和剩余率双轴图。",
    curveType: null,
    metricRequired: false,
    targetRequired: false
  },
  {
    id: "static-device-trace",
    section: "static",
    title: "单指标全器件追踪图",
    description: "按器件逐条追踪随时间变化，可切换是否显示失效器件。",
    curveType: null,
    metricRequired: true,
    targetRequired: false
  },
  {
    id: "static-trend",
    section: "static",
    title: "单指标整体趋势图",
    description: "按时间点查看 median 与 mean 的整体漂移趋势。",
    curveType: null,
    metricRequired: true,
    targetRequired: false
  },
  {
    id: "static-distribution",
    section: "static",
    title: "单指标时间点分布图",
    description: "按时间点对比当前指标分布，便于看离散度与偏移。",
    curveType: null,
    metricRequired: true,
    targetRequired: false
  }
];

export async function listProjectUploads({ projectId, projectCode, projectRoot }) {
  const persisted = await readPersistedUploads({ projectId, projectCode, projectRoot });
  const current = uploadStore.get(projectId) || [];
  const merged = new Map();

  for (const item of [...current, ...persisted]) {
    const mergeKey = `${item.source || ""}|${item.storedName || item.name}`;
    if (!merged.has(mergeKey)) {
      merged.set(mergeKey, item);
    }
  }

  return [...merged.values()].sort((left, right) => {
    const leftTime = left.uploadedAt ? Date.parse(left.uploadedAt) : 0;
    const rightTime = right.uploadedAt ? Date.parse(right.uploadedAt) : 0;
    return Number.isNaN(rightTime - leftTime) ? 0 : rightTime - leftTime;
  });
}

export async function saveProjectUploadBatch({ projectId, projectCode, projectRoot, source, files }) {
  if (!(source in SOURCE_LABELS)) {
    throw createHttpError(400, "上传来源必须是徐州或马鞍山。", { source });
  }

  if (!Array.isArray(files) || !files.length) {
    throw createHttpError(400, "请至少选择一个文件。", { source });
  }

  const uploadRoot = path.join(projectRoot, "uploads", projectId, source);
  await fs.mkdir(uploadRoot, { recursive: true });

  const created = [];
  for (const file of files) {
    const storedName = buildStoredName(file.filename);
    const targetPath = path.join(uploadRoot, storedName);
    await fs.writeFile(targetPath, file.data);

    const metadata = buildUploadMetadata({
      projectId,
      projectCode,
      source,
      originalName: file.filename,
      storedName,
      contentType: file.contentType,
      size: file.data.length
    });

    created.push(metadata);
  }

  const existing = uploadStore.get(projectId) || [];
  uploadStore.set(projectId, [...created, ...existing]);

  return {
    source,
    sourceLabel: SOURCE_LABELS[source],
    files: created,
    summary: {
      total: created.length,
      passed: created.filter((item) => item.validationStatus === "passed").length,
      flagged: created.filter((item) => item.validationStatus !== "passed").length
    }
  };
}

export async function saveProjectCurveImportBatch({
  projectId,
  projectRoot,
  source,
  curveType,
  group,
  timepoint,
  temperature,
  voltage,
  files
}) {
  const normalizedSource = normalizeUploadSource(source);
  const normalizedCurveType = normalizeCurveType(curveType);
  const normalizedGroup = normalizeText(group).toUpperCase();
  const normalizedTimepoint = normalizeText(timepoint).toUpperCase();
  const normalizedTemperature = normalizeText(temperature);
  const normalizedVoltage = normalizeText(voltage);

  if (!(normalizedSource in SOURCE_LABELS)) {
    throw createHttpError(400, "曲线来源必须是徐州或马鞍山。", { source });
  }
  if (!(normalizedCurveType in CURVE_TYPE_LABELS)) {
    throw createHttpError(400, "曲线类型必须是栅电流、转移特性曲线或输出特性。", { curveType });
  }
  if (!normalizedGroup || !normalizedTimepoint || !normalizedTemperature || !normalizedVoltage) {
    throw createHttpError(400, "曲线导入必须完整填写规格、时间点、温度和电压。");
  }
  if (!Array.isArray(files) || !files.length) {
    throw createHttpError(400, "请至少选择一个曲线文件。", { curveType });
  }

  const uploadRoot = path.join(projectRoot, "uploads", projectId, normalizedSource, "curves", normalizedCurveType);
  await fs.mkdir(uploadRoot, { recursive: true });

  const store = await readProjectCurveStore({ projectId, projectRoot });
  const batchTime = new Date();
  const batchId = `curve_batch_${batchTime.getTime().toString(36)}`;
  const createdFiles = [];

  for (const file of files) {
    const storedName = buildStoredName(file.filename);
    const targetPath = path.join(uploadRoot, storedName);
    await fs.writeFile(targetPath, file.data);

    const parsed = parseCurveCsvBuffer(file.data);
    const deviceInfo = analyzeCurveFileName({
      originalName: file.filename,
      curveType: normalizedCurveType,
      fallbackGroup: normalizedGroup
    });
    const validation = validateCurveColumns(normalizedCurveType, parsed.columns, parsed.rowCount);

    createdFiles.push({
      id: `curve_file_${batchTime.getTime().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      batchId,
      name: file.filename,
      uploadedAt: batchTime.toLocaleString("zh-CN", { hour12: false }),
      fileType: inferFileType(file.filename, file.contentType),
      source: SOURCE_LABELS[normalizedSource],
      curveType: normalizedCurveType,
      curveTypeLabel: CURVE_TYPE_LABELS[normalizedCurveType],
      group: normalizedGroup,
      timepoint: normalizedTimepoint,
      temperature: normalizedTemperature,
      voltage: normalizedVoltage,
      deviceKey: deviceInfo.deviceKey,
      deviceLabel: deviceInfo.deviceLabel,
      outputGroupKey: deviceInfo.outputGroupKey,
      sweepLabel: deviceInfo.sweepLabel,
      parseStatus: validation.parseStatus,
      issue: validation.issue,
      validationStatus: validation.validationStatus,
      validationSummary: validation.validationSummary,
      pointCount: parsed.rowCount,
      columns: parsed.columns,
      storedName,
      size: file.data.length,
      relativePath: toPortableRelativePath(projectRoot, targetPath)
    });
  }

  const batch = {
    id: batchId,
    source: normalizedSource,
    sourceLabel: SOURCE_LABELS[normalizedSource],
    curveType: normalizedCurveType,
    curveTypeLabel: CURVE_TYPE_LABELS[normalizedCurveType],
    group: normalizedGroup,
    timepoint: normalizedTimepoint,
    temperature: normalizedTemperature,
    voltage: normalizedVoltage,
    uploadedAt: batchTime.toLocaleString("zh-CN", { hour12: false }),
    fileCount: createdFiles.length,
    summary: {
      total: createdFiles.length,
      passed: createdFiles.filter((item) => item.validationStatus === "passed").length,
      flagged: createdFiles.filter((item) => item.validationStatus !== "passed").length
    }
  };

  const nextStore = {
    ...store,
    updatedAt: batchTime.toISOString(),
    batches: [batch, ...store.batches],
    files: [...createdFiles, ...store.files]
  };
  await writeProjectCurveStore({ projectId, projectRoot, store: nextStore });

  return {
    source: normalizedSource,
    sourceLabel: SOURCE_LABELS[normalizedSource],
    curveType: normalizedCurveType,
    curveTypeLabel: CURVE_TYPE_LABELS[normalizedCurveType],
    batch: {
      ...batch,
      files: createdFiles.map(toCurveImportFilePayload)
    },
    summary: batch.summary
  };
}

export async function countProjectCurveFiles({ projectId, projectRoot }) {
  const store = await readProjectCurveStore({ projectId, projectRoot });
  return store.files.length;
}

export async function invalidateProjectChartCache({ projectId, projectRoot }) {
  const chartRoot = path.join(projectRoot, CHART_OUTPUT_ROOT, projectId);
  await fs.rm(chartRoot, { recursive: true, force: true });
}

export async function inspectPythonPlotEnvironment() {
  const now = Date.now();
  if (pythonEnvironmentCache && now - pythonEnvironmentCachedAt < 15_000) {
    return pythonEnvironmentCache;
  }

  const result = await runPythonSnippet(
    [
      "import importlib.util, json",
      "mods = ['matplotlib', 'pandas', 'numpy']",
      "missing = [name for name in mods if importlib.util.find_spec(name) is None]",
      "payload = {'available': len(missing) == 0, 'missing': missing, 'detail': '绘图环境可用。' if len(missing) == 0 else '缺少 Python 绘图依赖：' + ', '.join(missing)}",
      "print(json.dumps(payload, ensure_ascii=False))"
    ].join("; ")
  ).catch((error) => ({
    available: false,
    missing: ["python"],
    detail: error instanceof Error ? error.message : "当前无法调用 Python。"
  }));

  pythonEnvironmentCache = result;
  pythonEnvironmentCachedAt = now;
  return result;
}

export async function buildProjectChartsPayload({ projectId, projectRoot, projectData }) {
  const curveStore = await readProjectCurveStore({ projectId, projectRoot });
  const dependencies = await inspectPythonPlotEnvironment();
  const recentFigures = await listProjectChartFigures({ projectId, projectRoot });

  return {
    curveBatches: curveStore.batches.map((batch) => ({
      ...batch,
      files: curveStore.files.filter((file) => file.batchId === batch.id).map(toCurveImportFilePayload)
    })),
    templates: CHART_TEMPLATES,
    recentFigures,
    filters: {
      groups: uniqueValues([...projectData.overview.groups, ...curveStore.files.map((file) => file.group)]),
      timepoints: uniqueValues([...projectData.overview.timepoints, ...curveStore.files.map((file) => file.timepoint)]).sort(compareTimepointValues),
      metrics: projectData.metrics.map((metric) => ({
        key: metric.key,
        label: metric.label,
        unit: metric.unit
      }))
    },
    dependencies
  };
}

export async function renderProjectChart({ projectId, projectRoot, projectData, request }) {
  const environment = await inspectPythonPlotEnvironment();
  if (!environment.available) {
    throw createHttpError(400, environment.detail, { missing: environment.missing });
  }

  const curveStore = await readProjectCurveStore({ projectId, projectRoot });
  const spec = await buildProjectChartSpec({
    projectId,
    projectRoot,
    projectData,
    curveStore,
    request
  });
  const specHash = createHash("sha1").update(JSON.stringify(spec)).digest("hex");
  const renderRoot = path.join(projectRoot, CHART_OUTPUT_ROOT, projectId, specHash);
  const specPath = path.join(renderRoot, "spec.json");
  const manifestPath = path.join(renderRoot, "manifest.json");

  const existingManifest = await readChartManifest(manifestPath);
  if (existingManifest && (await hasChartAssets(renderRoot))) {
    return existingManifest;
  }

  await fs.mkdir(renderRoot, { recursive: true });
  await fs.writeFile(specPath, JSON.stringify(spec, null, 2), "utf8");
  await runPythonRenderer({ projectRoot, specPath, outputDir: renderRoot });

  const pythonManifest = await readChartManifest(manifestPath);
  if (!pythonManifest) {
    throw createHttpError(500, "Python 已返回，但未写出图表清单。");
  }

  const enrichedManifest = {
    id: specHash,
    templateId: spec.templateId,
    section: spec.section,
    title: pythonManifest.title || spec.title,
    subtitle: pythonManifest.subtitle || spec.subtitle,
    requestSummary: spec.requestSummary,
    createdAt: new Date().toISOString(),
    warnings: Array.isArray(pythonManifest.warnings) ? pythonManifest.warnings : spec.warnings,
    pngFile: "figure.png",
    svgFile: "figure.svg"
  };
  await fs.writeFile(manifestPath, JSON.stringify(enrichedManifest, null, 2), "utf8");
  return enrichedManifest;
}

export async function readProjectChartAsset({ projectId, projectRoot, assetId }) {
  const match = String(assetId || "").match(/^([a-f0-9]{40})\.(png|svg)$/i);
  if (!match) {
    throw createHttpError(404, "图表资源不存在。");
  }

  const figureId = match[1].toLowerCase();
  const ext = match[2].toLowerCase();
  const fullPath = path.join(projectRoot, CHART_OUTPUT_ROOT, projectId, figureId, `figure.${ext}`);
  let data;
  try {
    data = await fs.readFile(fullPath);
  } catch {
    throw createHttpError(404, "图表资源不存在。");
  }

  return {
    data,
    contentType: ext === "svg" ? "image/svg+xml" : "image/png",
    filename: `${figureId}.${ext}`
  };
}

async function readPersistedUploads({ projectId, projectCode, projectRoot }) {
  const projectUploadRoot = path.join(projectRoot, "uploads", projectId);
  const restored = [];

  for (const source of SOURCE_KEYS) {
    const sourceRoot = path.join(projectUploadRoot, source);
    let entries = [];
    try {
      entries = await fs.readdir(sourceRoot, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isFile()) {
        continue;
      }

      const fullPath = path.join(sourceRoot, entry.name);
      const stats = await fs.stat(fullPath);
      const originalName = restoreOriginalName(entry.name);
      restored.push(
        buildUploadMetadata({
          projectId,
          projectCode,
          source,
          originalName,
          storedName: entry.name,
          contentType: inferMimeByName(originalName),
          size: stats.size,
          uploadedAt: stats.mtime
        })
      );
    }
  }

  return restored;
}

async function readProjectCurveStore({ projectId, projectRoot }) {
  const storePath = path.join(projectRoot, CURVE_STORE_DIR, `${projectId}.json`);
  try {
    const raw = await fs.readFile(storePath, "utf8");
    return normalizeProjectCurveStore(projectId, JSON.parse(raw));
  } catch {
    return createEmptyProjectCurveStore(projectId);
  }
}

async function writeProjectCurveStore({ projectId, projectRoot, store }) {
  const storePath = path.join(projectRoot, CURVE_STORE_DIR, `${projectId}.json`);
  await fs.mkdir(path.dirname(storePath), { recursive: true });
  await fs.writeFile(storePath, JSON.stringify(store, null, 2), "utf8");
}

function createEmptyProjectCurveStore(projectId) {
  return {
    projectId,
    updatedAt: "",
    batches: [],
    files: []
  };
}

function normalizeProjectCurveStore(projectId, payload) {
  const files = Array.isArray(payload?.files)
    ? payload.files.map((file) => ({
        ...file,
        source: normalizeText(file.source) || "徐州",
        curveType: normalizeCurveType(file.curveType || "gate-current"),
        curveTypeLabel: normalizeText(file.curveTypeLabel) || CURVE_TYPE_LABELS[normalizeCurveType(file.curveType || "gate-current")],
        columns: Array.isArray(file.columns) ? file.columns.map((column) => normalizeText(column)).filter(Boolean) : [],
        pointCount: toSafeCount(file.pointCount),
        size: toSafeCount(file.size),
        validationStatus: normalizeValidationStatus(file.validationStatus),
        outputGroupKey: normalizeNullableText(file.outputGroupKey),
        sweepLabel: normalizeNullableText(file.sweepLabel),
        relativePath: normalizeText(file.relativePath)
      }))
    : [];

  const batches = Array.isArray(payload?.batches)
    ? payload.batches.map((batch) => ({
        id: normalizeText(batch.id),
        source: normalizeUploadSource(batch.source || "xuzhou"),
        sourceLabel: normalizeText(batch.sourceLabel) || SOURCE_LABELS[normalizeUploadSource(batch.source || "xuzhou")],
        curveType: normalizeCurveType(batch.curveType || "gate-current"),
        curveTypeLabel: normalizeText(batch.curveTypeLabel) || CURVE_TYPE_LABELS[normalizeCurveType(batch.curveType || "gate-current")],
        group: normalizeText(batch.group).toUpperCase(),
        timepoint: normalizeText(batch.timepoint).toUpperCase(),
        temperature: normalizeText(batch.temperature),
        voltage: normalizeText(batch.voltage),
        uploadedAt: normalizeText(batch.uploadedAt),
        fileCount: toSafeCount(batch.fileCount),
        summary: {
          total: toSafeCount(batch?.summary?.total),
          passed: toSafeCount(batch?.summary?.passed),
          flagged: toSafeCount(batch?.summary?.flagged)
        }
      }))
    : [];

  return {
    projectId,
    updatedAt: normalizeText(payload?.updatedAt),
    batches,
    files
  };
}

function buildStoredName(originalName) {
  const rawName = String(originalName || "upload");
  const originalExt = path.extname(rawName) || "";
  const normalizedExt = originalExt.toLowerCase() || ".bin";
  const safeBase =
    path
      .basename(rawName, originalExt)
      .replace(/[^\w#\u4e00-\u9fa5.-]+/g, "_")
      .replace(/\.(xlsx?|csv|tsv)$/i, "")
      .slice(0, 80) || "upload";

  return `${Date.now()}_${safeBase}${normalizedExt}`;
}

function buildUploadMetadata({ projectId, projectCode, source, originalName, storedName, contentType, size, uploadedAt }) {
  const analyzed = analyzeFileName({ projectId, projectCode, source, originalName });
  const recordTime = uploadedAt instanceof Date ? uploadedAt : new Date();

  return {
    id: `upload_${recordTime.getTime().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name: originalName,
    uploadedAt: recordTime.toLocaleString("zh-CN", { hour12: false }),
    fileType: inferFileType(originalName, contentType),
    group: analyzed.group,
    timepoint: analyzed.timepoint,
    parseStatus: analyzed.parseStatus,
    issue: analyzed.issue,
    source: SOURCE_LABELS[source],
    validationStatus: analyzed.validationStatus,
    validationSummary: analyzed.validationSummary,
    storedName,
    size
  };
}

function analyzeFileName({ projectId, projectCode, source, originalName }) {
  const ext = path.extname(originalName);
  const baseName = path.basename(originalName, ext);
  const tokens = baseName.split(/[^A-Za-z0-9#]+/).filter(Boolean);
  const upperTokens = tokens.map((token) => token.toUpperCase());

  const inheritedModelToken = inferProjectModel(projectCode, projectId);
  const inheritedModelDigits = normalizeModelDigits(inheritedModelToken);
  const explicitModelToken =
    upperTokens.find((token) => /^#\d{3,4}$/.test(token)) ||
    upperTokens.find((token) => token === inheritedModelDigits) ||
    "";
  const modelToken = explicitModelToken || inheritedModelToken;
  const groupToken = upperTokens.find((token) => /^Z\d+$/.test(token)) || "待识别";
  const timepointToken = upperTokens.find((token) => /^\d+H$/.test(token)) || "待识别";
  const voltageToken =
    upperTokens
      .map((token) => token.match(/^(\d{2,4})V(?:DC)?$/)?.[1] || token.match(/^V(\d{2,4})$/)?.[1] || "")
      .find((token) => token === "560" || token === "960") ||
    upperTokens.find((token) => token === "560" || token === "960") ||
    "";
  const numericTokens = upperTokens.filter((token) => /^\d{2,4}$/.test(token));
  const temperatureToken =
    numericTokens.find((token) => token !== voltageToken && token !== inheritedModelDigits && Number(token) >= 80 && Number(token) <= 250) ||
    numericTokens.find((token) => token !== voltageToken && token !== inheritedModelDigits) ||
    "";

  if (source === "maanshan") {
    return {
      group: groupToken,
      timepoint: timepointToken,
      parseStatus: "已接收，待补充马鞍山规则",
      issue: "文件已按马鞍山来源归档，等你给我样本后再补专属解析规则。",
      validationStatus: "warning",
      validationSummary: "已记录马鞍山来源；当前先做来源隔离和命名收集。"
    };
  }

  const issues = [];
  if (!modelToken) issues.push("缺少型号（例如 #357）");
  if (groupToken === "待识别") issues.push("缺少器件规格（例如 Z1 / Z2）");
  if (timepointToken === "待识别") issues.push("缺少时间点（例如 0H / 4H）");
  if (!temperatureToken) issues.push("缺少温度（例如 150）");
  if (!voltageToken) issues.push("缺少电压（例如 560 / 960）");

  if (issues.length) {
    return {
      group: groupToken,
      timepoint: timepointToken,
      parseStatus: "命名待修正",
      issue: issues.join("；"),
      validationStatus: "warning",
      validationSummary: `徐州命名未通过：${issues.join("；")}`
    };
  }

  return {
    group: groupToken,
    timepoint: timepointToken,
    parseStatus: "命名校验通过",
    issue: `已识别 ${modelToken} / ${groupToken} / ${timepointToken} / ${temperatureToken}℃ / ${voltageToken}V`,
    validationStatus: "passed",
    validationSummary: `徐州命名已识别：${modelToken}${explicitModelToken ? "" : "（项目继承）"} / ${groupToken} / ${timepointToken} / ${temperatureToken} / ${voltageToken}`
  };
}

function inferProjectModel(projectCode, projectId) {
  const codeMatch = String(projectCode || "").toUpperCase().match(/#?\d{3,4}/);
  if (codeMatch) {
    return codeMatch[0].startsWith("#") ? codeMatch[0] : `#${codeMatch[0]}`;
  }

  const idMatch = String(projectId || "").toUpperCase().match(/(\d{3,4})/);
  if (idMatch) {
    return `#${idMatch[1]}`;
  }

  return "";
}

function normalizeModelDigits(modelToken) {
  return String(modelToken || "").replace(/^#/, "");
}

function restoreOriginalName(storedName) {
  const strippedPrefix = String(storedName || "").replace(/^\d+_/, "");
  return strippedPrefix.replace(/(\.(?:xlsx?|csv|tsv))(?:\1)+$/i, "$1");
}

function inferMimeByName(filename) {
  const ext = path.extname(filename || "").toLowerCase();
  if (ext === ".xlsx") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (ext === ".xls") return "application/vnd.ms-excel";
  if (ext === ".csv") return "text/csv";
  if (ext === ".tsv") return "text/tab-separated-values";
  return "application/octet-stream";
}

function inferFileType(filename, contentType) {
  const ext = path.extname(filename || "").toLowerCase();
  if (ext === ".xlsx" || ext === ".xls") {
    return "Excel";
  }
  if (ext === ".csv") {
    return "CSV";
  }
  if (ext === ".tsv") {
    return "TSV";
  }
  return contentType || "文件";
}

function parseCurveCsvBuffer(buffer) {
  const content = Buffer.from(buffer).toString("utf8").replace(/^\uFEFF/, "");
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!lines.length) {
    return { columns: [], rowCount: 0 };
  }

  return {
    columns: splitCsvLine(lines[0]),
    rowCount: Math.max(lines.length - 1, 0)
  };
}

function parseCurveSeriesFromContent(content) {
  const normalized = String(content || "").replace(/^\uFEFF/, "");
  const lines = normalized
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!lines.length) {
    return { columns: [], rows: [] };
  }

  const columns = splitCsvLine(lines[0]);
  const rows = [];
  for (const line of lines.slice(1)) {
    const values = splitCsvLine(line);
    const row = {};
    columns.forEach((column, index) => {
      row[column] = values[index] ?? "";
    });
    rows.push(row);
  }

  return { columns, rows };
}

function splitCsvLine(line) {
  return String(line || "")
    .split(",")
    .map((value) => value.trim());
}

function validateCurveColumns(curveType, columns, rowCount) {
  const normalizedColumns = new Set(columns.map((column) => column.toLowerCase()));
  const required =
    curveType === "output" ? ["vds", "id", "ig"] : curveType === "transfer" ? ["vgs", "id", "ig"] : ["vgs", "ig"];
  const missing = required.filter((column) => !normalizedColumns.has(column));

  if (missing.length) {
    return {
      parseStatus: "缺少关键列",
      issue: `缺少列：${missing.join(", ").toUpperCase()}`,
      validationStatus: "error",
      validationSummary: `当前文件缺少 ${missing.join(", ").toUpperCase()}，暂时不能参与绘图。`
    };
  }

  if (rowCount <= 2) {
    return {
      parseStatus: "点数较少",
      issue: `仅识别到 ${rowCount} 个点`,
      validationStatus: "warning",
      validationSummary: `当前文件只有 ${rowCount} 个点，仍可保留，但绘图会标记“点数过少”。`
    };
  }

  return {
    parseStatus: "已解析",
    issue: `已识别 ${rowCount} 个点`,
    validationStatus: "passed",
    validationSummary: `已识别关键列并读取 ${rowCount} 个点。`
  };
}

function analyzeCurveFileName({ originalName, curveType, fallbackGroup }) {
  const ext = path.extname(originalName || "");
  const tokens = path
    .basename(originalName || "", ext)
    .split(/[^A-Za-z0-9]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  const upperTokens = tokens.map((token) => token.toUpperCase());
  const groupToken = upperTokens.find((token) => /^Z\d+$/.test(token)) || fallbackGroup || "未知规格";
  const numericTokens = tokens.filter((token) => /^\d+$/.test(token) || /^\d+-\d+$/.test(token));
  const primaryToken = numericTokens[0] || tokens.find((token) => token.toUpperCase() !== groupToken) || path.basename(originalName || "", ext);
  const normalizedPrimary = String(primaryToken).replace(/^0+(\d)/, "$1") || primaryToken;
  const outputGroupKey = curveType === "output" ? `${groupToken}-${normalizedPrimary}` : null;
  const extraTokens = curveType === "output" ? numericTokens.slice(1) : tokens.slice(tokens.indexOf(primaryToken) + 1);
  const sweepLabel = extraTokens.length ? extraTokens.join("_") : null;

  return {
    deviceKey: `${groupToken}-${normalizedPrimary}`,
    deviceLabel: `${groupToken} / ${normalizedPrimary}`,
    outputGroupKey,
    sweepLabel
  };
}

async function buildProjectChartSpec({ projectId, projectRoot, projectData, curveStore, request }) {
  const template = CHART_TEMPLATES.find((item) => item.id === normalizeText(request?.templateId));
  if (!template) {
    throw createHttpError(400, "图模板不存在。", { request });
  }

  const normalizedGroup = normalizeText(request?.group).toUpperCase() || projectData.overview.groups[0] || "";
  const normalizedTimepoints = Array.isArray(request?.timepoints)
    ? request.timepoints.map((timepoint) => normalizeText(timepoint).toUpperCase()).filter(Boolean)
    : [];
  const normalizedMetric = normalizeText(request?.metric) || projectData.metrics[0]?.key || "ron";
  const normalizedCurveType =
    template.curveType && template.curveType !== "all"
      ? template.curveType
      : normalizeCurveType(request?.curveType || "gate-current");
  const normalizedTarget = normalizeText(request?.target);
  const includeFailedInAggregates = Boolean(request?.includeFailedInAggregates);
  const showFailedTraces = request?.showFailedTraces !== false;

  if (template.section === "curve") {
    return buildCurveChartSpec({
      projectId,
      projectRoot,
      curveStore,
      template,
      group: normalizedGroup,
      timepoints: normalizedTimepoints,
      curveType: normalizedCurveType,
      target: normalizedTarget
    });
  }

  return buildStaticChartSpec({
    projectId,
    projectData,
    template,
    group: normalizedGroup,
    timepoints: normalizedTimepoints,
    metricKey: normalizedMetric,
    includeFailedInAggregates,
    showFailedTraces
  });
}

async function buildCurveChartSpec({ projectId, projectRoot, curveStore, template, group, timepoints, curveType, target }) {
  const scopedFiles = curveStore.files.filter((file) => {
    if (file.validationStatus === "error") {
      return false;
    }
    if (curveType && curveType !== "all" && file.curveType !== curveType) {
      return false;
    }
    if (group && file.group !== group) {
      return false;
    }
    if (timepoints.length && !timepoints.includes(file.timepoint)) {
      return false;
    }
    return true;
  });

  if (!scopedFiles.length) {
    throw createHttpError(400, "当前筛选范围下还没有可绘制的曲线文件。");
  }

  const availableTargets = uniqueValues(
    scopedFiles.map((file) => (curveType === "output" ? file.outputGroupKey || file.deviceKey : file.deviceKey)).filter(Boolean)
  );
  const resolvedTarget = template.targetRequired ? target : availableTargets[0] || "";
  const templateTimepointLabel = timepoints.length ? timepoints.join(" / ") : uniqueValues(scopedFiles.map((file) => file.timepoint)).join(" / ");
  const curveMetaText = buildCurveMetaText(scopedFiles);

  if (template.targetRequired) {
    if (!resolvedTarget) {
      throw createHttpError(400, "当前模板需要先选择一个器件。");
    }
    if (!availableTargets.includes(resolvedTarget)) {
      throw createHttpError(400, "当前选择的器件不在筛选范围内，请重新选择。");
    }
  }

  if (template.id === "curve-gate-current-device") {
    const files = scopedFiles.filter((file) => file.curveType === "gate-current" && file.deviceKey === resolvedTarget);
    const series = (
      await Promise.all(files.map((file) => buildCurveLineSeries({ projectRoot, file, xKey: "Vgs", yKey: "Ig" })))
    ).flat();
    return {
      templateId: template.id,
      section: template.section,
      kind: "curve-line",
      title: `${resolvedTarget} 栅电流曲线`,
      subtitle: `${projectId} / ${group} / ${templateTimepointLabel} / ${curveMetaText}`,
      requestSummary: `${template.title} · ${resolvedTarget}`,
      xLabel: "Vgs (V)",
      yLabel: "Ig (A)",
      series,
      warnings: collectCurveWarnings(files, series.length)
    };
  }

  if (template.id === "curve-transfer-device") {
    const files = scopedFiles.filter((file) => file.curveType === "transfer" && file.deviceKey === resolvedTarget);
    const series = (await Promise.all(files.map((file) => buildTransferSeries({ projectRoot, file })))).flat();
    return {
      templateId: template.id,
      section: template.section,
      kind: "curve-transfer",
      title: `${resolvedTarget} 转移特性曲线`,
      subtitle: `${projectId} / ${group} / ${templateTimepointLabel} / ${curveMetaText}`,
      requestSummary: `${template.title} · ${resolvedTarget}`,
      xLabel: "Vgs (V)",
      yLabel: "Id (A)",
      y2Label: "Ig (A)",
      series,
      warnings: collectCurveWarnings(files, series.length)
    };
  }

  if (template.id === "curve-output-device") {
    const files = scopedFiles.filter((file) => file.curveType === "output" && (file.outputGroupKey || file.deviceKey) === resolvedTarget);
    const series = (
      await Promise.all(files.map((file) => buildCurveLineSeries({ projectRoot, file, xKey: "Vds", yKey: "Id", labelKey: "sweepLabel" })))
    ).flat();
    return {
      templateId: template.id,
      section: template.section,
      kind: "curve-output",
      title: `${resolvedTarget} 输出特性曲线`,
      subtitle: `${projectId} / ${group} / ${templateTimepointLabel} / ${curveMetaText}`,
      requestSummary: `${template.title} · ${resolvedTarget}`,
      xLabel: "Vds (V)",
      yLabel: "Id (A)",
      series,
      warnings: collectCurveWarnings(files, series.length)
    };
  }

  const overlayFiles = scopedFiles.filter((file) => file.curveType === curveType);
  const overlaySeries = (
    await Promise.all(
    overlayFiles.map((file) => {
      if (curveType === "transfer") {
        return buildCurveLineSeries({ projectRoot, file, xKey: "Vgs", yKey: "Id" });
      }
      if (curveType === "output") {
        return buildCurveLineSeries({ projectRoot, file, xKey: "Vds", yKey: "Id", labelKey: "deviceKey" });
      }
      return buildCurveLineSeries({ projectRoot, file, xKey: "Vgs", yKey: "Ig" });
    })
    )
  ).flat();

  return {
    templateId: template.id,
    section: template.section,
    kind: "curve-line",
    title: `${CURVE_TYPE_LABELS[curveType]}批量对比`,
    subtitle: `${projectId} / ${group} / ${templateTimepointLabel} / ${curveMetaText}`,
    requestSummary: `${template.title} · ${CURVE_TYPE_LABELS[curveType]}`,
    xLabel: curveType === "output" ? "Vds (V)" : "Vgs (V)",
    yLabel: curveType === "gate-current" ? "Ig (A)" : "Id (A)",
    series: overlaySeries,
    warnings: collectCurveWarnings(overlayFiles, overlaySeries.length)
  };
}

function buildCurveMetaText(files) {
  const temperatures = uniqueValues(files.map((file) => file.temperature));
  const voltages = uniqueValues(files.map((file) => file.voltage));
  return `${temperatures.join(" / ")}℃ · ${voltages.join(" / ")}V`;
}

function collectCurveWarnings(files, seriesCount = files.length) {
  const warnings = [];
  const extraSegments = Math.max(seriesCount - files.length, 0);
  if (extraSegments > 0) {
    warnings.push(`检测到 ${extraSegments} 段重复扫点重置，已自动拆段绘制，避免把不同扫点错误连线。`);
  }
  if (files.some((file) => file.validationStatus === "warning")) {
    warnings.push("当前范围内包含点数较少的曲线文件，解释时需要人工留意。");
  }
  if (seriesCount > 18) {
    warnings.push("当前图中曲线较多，图例已尽量外置，建议放大查看。");
  }
  return warnings;
}

async function buildCurveLineSeries({ projectRoot, file, xKey, yKey, labelKey }) {
  return buildCurveSeriesSet({
    projectRoot,
    file,
    xKey,
    labelKey,
    valueDefinitions: [{ sourceKey: yKey, outputKey: "y" }]
  });
}

async function buildTransferSeries({ projectRoot, file }) {
  return buildCurveSeriesSet({
    projectRoot,
    file,
    xKey: "Vgs",
    valueDefinitions: [
      { sourceKey: "Id", outputKey: "y" },
      { sourceKey: "Ig", outputKey: "y2" }
    ]
  });
}

async function buildCurveSeriesSet({ projectRoot, file, xKey, labelKey, valueDefinitions }) {
  const raw = await fs.readFile(path.join(projectRoot, file.relativePath), "utf8");
  const parsed = parseCurveSeriesFromContent(raw);
  const xColumn = findCurveColumn(parsed.columns, xKey);
  const resolvedValueDefinitions = valueDefinitions.map((definition) => ({
    outputKey: definition.outputKey,
    column: findCurveColumn(parsed.columns, definition.sourceKey)
  }));
  if (!xColumn || resolvedValueDefinitions.some((definition) => !definition.column)) {
    return [];
  }

  const points = parsed.rows
    .map((row) => {
      const point = {
        x: parseNumeric(row[xColumn])
      };
      for (const definition of resolvedValueDefinitions) {
        point[definition.outputKey] = parseNumeric(row[definition.column]);
      }
      return point;
    })
    .filter(
      (point) =>
        Number.isFinite(point.x) &&
        resolvedValueDefinitions.every((definition) => Number.isFinite(point[definition.outputKey]))
    );

  if (!points.length) {
    return [];
  }

  const segments = splitCurveSeriesPoints(points);
  const baseLabel = buildCurveSeriesLabel(file, labelKey);

  return segments.map((segment, index) => {
    const series = {
      label: buildCurveSegmentLabel(baseLabel, index, segments.length),
      x: segment.map((point) => point.x)
    };
    for (const definition of resolvedValueDefinitions) {
      series[definition.outputKey] = segment.map((point) => point[definition.outputKey]);
    }
    return series;
  });
}

function buildCurveSeriesLabel(file, labelKey) {
  if (labelKey === "sweepLabel") {
    return file.sweepLabel || file.deviceLabel || file.name || "曲线";
  }
  if (labelKey === "deviceKey") {
    return file.deviceLabel + (file.sweepLabel ? ` / ${file.sweepLabel}` : "");
  }
  return file.sweepLabel || file.deviceLabel || file.name || "曲线";
}

function buildCurveSegmentLabel(baseLabel, index, totalSegments) {
  return totalSegments > 1 ? `${baseLabel} · 第${index + 1}段` : baseLabel;
}

function splitCurveSeriesPoints(points) {
  const segments = [];
  let currentSegment = [];

  for (const point of points) {
    if (currentSegment.length && shouldStartNewCurveSegment(currentSegment[currentSegment.length - 1], point)) {
      segments.push(currentSegment);
      currentSegment = [];
    }
    currentSegment.push(point);
  }

  if (currentSegment.length) {
    segments.push(currentSegment);
  }

  return segments;
}

function shouldStartNewCurveSegment(previousPoint, nextPoint) {
  return Number.isFinite(previousPoint?.x) && Number.isFinite(nextPoint?.x) && nextPoint.x < previousPoint.x - 1e-9;
}

function buildStaticChartSpec({ projectId, projectData, template, group, timepoints, metricKey, includeFailedInAggregates, showFailedTraces }) {
  const keptRows = projectData.preclean.rows.filter((row) => row.selectionStatus === "kept" && (!group || row.group === group));
  const scopedRows = keptRows.filter((row) => !timepoints.length || timepoints.includes(row.timepoint));
  const sortedTimepoints = uniqueValues(scopedRows.map((row) => row.timepoint)).sort(compareTimepointValues);

  if (!scopedRows.length) {
    throw createHttpError(400, "当前筛选范围下还没有可绘制的清洗后数据。");
  }

  if (template.id === "static-survival") {
    const series = sortedTimepoints.map((timepoint) => {
      const rowsAtTimepoint = scopedRows.filter((row) => row.timepoint === timepoint);
      const deviceCount = uniqueValues(rowsAtTimepoint.map(buildStaticDeviceKey)).length;
      return { timepoint, deviceCount };
    });
    const baseline = series[0]?.deviceCount || 0;
    return {
      templateId: template.id,
      section: template.section,
      kind: "static-survival",
      title: `${group} 器件剩余数与剩余率`,
      subtitle: `${projectId} / ${group} / ${sortedTimepoints.join(" / ")}`,
      requestSummary: template.title,
      xLabel: "时间点",
      yLabel: "器件数",
      y2Label: "剩余率 (%)",
      categories: series.map((item) => item.timepoint),
      values: series.map((item) => item.deviceCount),
      values2: series.map((item) => (baseline > 0 ? (item.deviceCount / baseline) * 100 : 0)),
      warnings: []
    };
  }

  const metricDefinition = projectData.metrics.find((metric) => metric.key === metricKey);
  if (!metricDefinition) {
    throw createHttpError(400, "当前模板需要先选择有效指标。");
  }

  const metricRows = scopedRows.filter((row) => isMetricIncluded(row, metricDefinition.key));
  if (!metricRows.length) {
    throw createHttpError(400, "当前指标在筛选范围内没有可绘制的有效数值。");
  }

  if (template.id === "static-device-trace") {
    const deviceMap = new Map();
    for (const row of metricRows) {
      const deviceKey = buildStaticDeviceKey(row);
      const isFailure = isMetricFailed(row, metricDefinition.key);
      if (!showFailedTraces) {
        const existing = deviceMap.get(deviceKey);
        if ((existing?.failed ?? false) || isFailure) {
          deviceMap.set(deviceKey, { label: buildStaticDeviceLabel(row), failed: true, points: existing?.points || [] });
          continue;
        }
      }

      const series = deviceMap.get(deviceKey) || { label: buildStaticDeviceLabel(row), failed: false, points: [] };
      series.failed = series.failed || isFailure;
      series.points.push({ category: row.timepoint, value: getMetricValue(row, metricDefinition.key) });
      deviceMap.set(deviceKey, series);
    }

    return {
      templateId: template.id,
      section: template.section,
      kind: "static-trace",
      title: `${group} ${metricDefinition.label} 全器件追踪图`,
      subtitle: `${projectId} / ${group} / ${sortedTimepoints.join(" / ")} / ${showFailedTraces ? "显示失效轨迹" : "隐藏失效轨迹"}`,
      requestSummary: `${template.title} · ${metricDefinition.label}`,
      xLabel: "时间点",
      yLabel: `${metricDefinition.label} (${metricDefinition.unit})`,
      series: [...deviceMap.values()]
        .filter((item) => showFailedTraces || !item.failed)
        .map((item) => ({
          label: item.label,
          failed: item.failed,
          categories: item.points.map((point) => point.category),
          values: item.points.map((point) => point.value)
        })),
      warnings: showFailedTraces ? [] : ["当前已隐藏选定范围内命中过失效标签的器件轨迹。"]
    };
  }

  const aggregateRows = metricRows.filter((row) => includeFailedInAggregates || !isMetricFailed(row, metricDefinition.key));
  const groupedValues = sortedTimepoints.map((timepoint) => ({
    timepoint,
    values: aggregateRows
      .filter((row) => row.timepoint === timepoint)
      .map((row) => getMetricValue(row, metricDefinition.key))
      .filter((value) => Number.isFinite(value))
  }));

  if (template.id === "static-trend") {
    return {
      templateId: template.id,
      section: template.section,
      kind: "static-trend",
      title: `${group} ${metricDefinition.label} 整体趋势`,
      subtitle: `${projectId} / ${group} / ${includeFailedInAggregates ? "聚合包含失效器件" : "聚合排除失效器件"}`,
      requestSummary: `${template.title} · ${metricDefinition.label}`,
      xLabel: "时间点",
      yLabel: `${metricDefinition.label} (${metricDefinition.unit})`,
      categories: groupedValues.map((item) => item.timepoint),
      values: groupedValues.map((item) => median(item.values)),
      values2: groupedValues.map((item) => mean(item.values)),
      warnings: includeFailedInAggregates ? [] : ["当前聚合默认排除了命中过失效标签的记录。"]
    };
  }

  return {
    templateId: template.id,
    section: template.section,
    kind: "static-distribution",
    title: `${group} ${metricDefinition.label} 时间点分布`,
    subtitle: `${projectId} / ${group} / ${includeFailedInAggregates ? "聚合包含失效器件" : "聚合排除失效器件"}`,
    requestSummary: `${template.title} · ${metricDefinition.label}`,
    xLabel: "时间点",
    yLabel: `${metricDefinition.label} (${metricDefinition.unit})`,
    groups: groupedValues.map((item) => ({
      label: item.timepoint,
      values: item.values
    })),
    warnings: includeFailedInAggregates ? [] : ["当前分布图默认排除了命中过失效标签的记录。"]
  };
}

function isMetricIncluded(row, metricKey) {
  const state = row.metricStates?.[metricKey];
  return state?.status === "included" && Number.isFinite(state.value);
}

function getMetricValue(row, metricKey) {
  const state = row.metricStates?.[metricKey];
  return Number.isFinite(state?.value) ? state.value : null;
}

function isMetricFailed(row, metricKey) {
  const state = row.metricStates?.[metricKey];
  return state?.failureStatus === "failed" || row.failedMetricKeys?.includes(metricKey);
}

function buildStaticDeviceKey(row) {
  return [row.source, row.model, row.group, row.op].map((value) => normalizeText(value)).join("|");
}

function buildStaticDeviceLabel(row) {
  return `${row.group} / OP ${row.op || "?"}`;
}

function findCurveColumn(columns, expected) {
  const normalizedExpected = String(expected || "").toLowerCase();
  return columns.find((column) => String(column || "").toLowerCase() === normalizedExpected) || null;
}

async function readChartManifest(manifestPath) {
  try {
    const raw = await fs.readFile(manifestPath, "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function hasChartAssets(renderRoot) {
  try {
    await fs.access(path.join(renderRoot, "figure.png"));
    await fs.access(path.join(renderRoot, "figure.svg"));
    return true;
  } catch {
    return false;
  }
}

async function runPythonRenderer({ projectRoot, specPath, outputDir }) {
  const scriptPath = path.join(projectRoot, PYTHON_RENDER_SCRIPT);
  await fs.access(scriptPath).catch(() => {
    throw createHttpError(500, "找不到 Python 绘图脚本 render_project_chart.py。");
  });

  await new Promise((resolve, reject) => {
    const child = spawn("python", [scriptPath, specPath, outputDir], {
      cwd: projectRoot,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => reject(error));
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(stderr.trim() || `Python 绘图失败，退出码 ${code}`));
    });
  }).catch((error) => {
    throw createHttpError(500, error instanceof Error ? error.message : "Python 绘图失败。");
  });
}

async function listProjectChartFigures({ projectId, projectRoot }) {
  const root = path.join(projectRoot, CHART_OUTPUT_ROOT, projectId);
  let entries = [];
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }

  const manifests = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const manifest = await readChartManifest(path.join(root, entry.name, "manifest.json"));
    if (!manifest) {
      continue;
    }
    manifests.push({
      ...manifest,
      pngUrl: `/api/projects/${projectId}/chart-assets/${manifest.id}.png`,
      svgUrl: `/api/projects/${projectId}/chart-assets/${manifest.id}.svg`
    });
  }

  return manifests.sort((left, right) => Date.parse(right.createdAt || "") - Date.parse(left.createdAt || "")).slice(0, 12);
}

async function runPythonSnippet(code) {
  return new Promise((resolve, reject) => {
    const child = spawn("python", ["-c", code], {
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => reject(error));
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `Python 调用失败，退出码 ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout.trim() || "{}"));
      } catch (error) {
        reject(error);
      }
    });
  });
}

function toCurveImportFilePayload(file) {
  return {
    id: file.id,
    batchId: file.batchId,
    name: file.name,
    uploadedAt: file.uploadedAt,
    fileType: file.fileType,
    source: file.source,
    curveType: file.curveType,
    curveTypeLabel: file.curveTypeLabel,
    group: file.group,
    timepoint: file.timepoint,
    temperature: file.temperature,
    voltage: file.voltage,
    deviceKey: file.deviceKey,
    deviceLabel: file.deviceLabel,
    outputGroupKey: file.outputGroupKey || null,
    sweepLabel: file.sweepLabel || null,
    parseStatus: file.parseStatus,
    issue: file.issue,
    validationStatus: normalizeValidationStatus(file.validationStatus),
    validationSummary: file.validationSummary,
    pointCount: toSafeCount(file.pointCount),
    columns: Array.isArray(file.columns) ? file.columns : [],
    storedName: file.storedName,
    size: toSafeCount(file.size)
  };
}

function uniqueValues(values) {
  return [...new Set(values.filter(Boolean))];
}

function compareTimepointValues(left, right) {
  return extractTimepointValue(left) - extractTimepointValue(right) || String(left).localeCompare(String(right), "zh-CN");
}

function extractTimepointValue(value) {
  const match = String(value || "").match(/(\d+(?:\.\d+)?)H/i);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function median(values) {
  if (!Array.isArray(values) || !values.length) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function mean(values) {
  if (!Array.isArray(values) || !values.length) {
    return null;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function parseNumeric(value) {
  const parsed = Number.parseFloat(String(value ?? "").trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeUploadSource(value) {
  const normalized = normalizeText(value).toLowerCase();
  return normalized === "maanshan" ? "maanshan" : "xuzhou";
}

function normalizeCurveType(value) {
  const normalized = normalizeText(value).toLowerCase();
  if (normalized === "transfer" || normalized === "output" || normalized === "gate-current") {
    return normalized;
  }
  return "gate-current";
}

function normalizeValidationStatus(value) {
  const normalized = normalizeText(value).toLowerCase();
  if (normalized === "passed" || normalized === "warning" || normalized === "error") {
    return normalized;
  }
  return "warning";
}

function normalizeNullableText(value) {
  const normalized = normalizeText(value);
  return normalized || null;
}

function normalizeText(value) {
  return String(value || "").trim();
}

function toPortableRelativePath(projectRoot, targetPath) {
  return path.relative(projectRoot, targetPath).replace(/\\/g, "/");
}

function toSafeCount(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? Math.round(numeric) : 0;
}
