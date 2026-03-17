import fs from "node:fs/promises";
import path from "node:path";
import { listProjectUploads } from "./uploads.js";

const SOURCE_PATH_KEYS = {
  "徐州": "xuzhou",
  "马鞍山": "maanshan"
};

const PRECLEAN_OVERRIDE_DIR = path.join("data", "preclean-overrides");
const ALLOWED_MANUAL_PRECLEAN_DECISIONS = new Set(["force-failed", "clear-failed", "reset"]);

const PRIMARY_METRICS = [
  { key: "ron", label: "RON", unit: "mohm", primaryRawKey: "RON1", rawKeys: ["RON1", "RON2", "RON3", "RON4"] },
  { key: "vth", label: "VTH", unit: "V", primaryRawKey: "VTHA1", rawKeys: ["VTHA1", "VTHA2", "VTHA3", "VTHB1", "VTHA4"] },
  { key: "igssF", label: "IGSSF", unit: "A", primaryRawKey: "IGSSF1", rawKeys: ["IGSSF1"] },
  { key: "igssR", label: "IGSSR", unit: "A", primaryRawKey: "IGSSR1", rawKeys: ["IGSSR1"] },
  { key: "idss500", label: "IDSS500", unit: "A", primaryRawKey: "IDSSD_ID1", rawKeys: ["IDSSD_ID1", "IDSSD_IG1"] }
];

const FAILURE_MIN_SAMPLE_SIZE = 5;
const FAILURE_Z_THRESHOLD = 3.5;
const VTH_FAILURE_Z_THRESHOLD = 4;
const VTH_FAILURE_HIGH_Z_THRESHOLD = 5;
const STEP_CHANGE_Z_THRESHOLD = 4;
const VTH_FAILURE_DROP_THRESHOLD = 1.5;
const VTH_FAILURE_RISE_THRESHOLD = 3;
const CURRENT_FAILURE_LOG_DELTA_THRESHOLD = 1;
const STEP_CHANGE_RON_RATIO_THRESHOLD = 3;
const STEP_CHANGE_VTH_DROP_THRESHOLD = 1.5;
const STEP_CHANGE_VTH_RISE_THRESHOLD = 3;
const STEP_CHANGE_CURRENT_LOG_DELTA_THRESHOLD = 2;
const RON_COHORT_STABILITY_RATIO_TOLERANCE = 1.1;
const CURRENT_COHORT_STABILITY_RATIO_TOLERANCE = 1.15;
const VTH_COHORT_STABILITY_TOLERANCE = 0.1;

export async function buildProjectDataPayload({ projectId, projectCode, projectRoot, fallbackDataset }) {
  const files = dedupeLogicalFiles(await listProjectUploads({ projectId, projectCode, projectRoot }));
  if (!files.length) {
    return normalizeFallbackDataset(fallbackDataset);
  }

  const parsedFiles = [];
  const records = [];
  const rawMetricKeys = new Set();
  const rawFieldSources = [];

  for (const file of files) {
    const parsed = await parseUploadedFile({ projectId, projectCode, projectRoot, file });
    parsedFiles.push(file);
    if (!parsed) {
      continue;
    }

    rawFieldSources.push({
      file,
      meta: parsed.meta,
      metricColumns: parsed.metricColumns
    });

    for (const metric of parsed.metricColumns) {
      rawMetricKeys.add(metric.key);
    }

    for (const record of parsed.records) {
      records.push(record);
    }
  }

  if (!records.length) {
    return normalizeFallbackDataset({
      ...fallbackDataset,
      files: parsedFiles,
      cleaning: [
        {
          id: "clean-no-records",
          title: "未解析到结构化记录",
          detail: "当前上传文件已归档，但还没有解析出可用的 OP 记录。",
          severity: "warning"
        }
      ]
    });
  }

  const sortedRecords = records.sort(compareRecords);
  const overview = buildOverview(parsedFiles, sortedRecords);
  const metrics = buildMetricDictionary(rawMetricKeys);
  const rawFieldDefinitions = buildRawFieldDefinitions(rawFieldSources);
  const precleanOverrideStore = await readProjectPrecleanOverrideStore({ projectId, projectRoot });
  const preclean = buildPrecleanPayload(sortedRecords, rawFieldDefinitions, precleanOverrideStore.overrides);
  const cleaning = buildCleaningItems(parsedFiles, sortedRecords, rawFieldDefinitions);
  const clusters = buildClusters(parsedFiles, sortedRecords);

  return {
    files: parsedFiles,
    records: sortedRecords,
    cleaning,
    overview,
    metrics,
    rawFieldDefinitions,
    clusters,
    preclean
  };
}

async function readProjectPrecleanOverrideStore({ projectId, projectRoot }) {
  const storePath = buildProjectPrecleanOverrideStorePath(projectRoot, projectId);

  try {
    const raw = await fs.readFile(storePath, "utf8");
    const payload = JSON.parse(raw);
    return normalizeProjectPrecleanOverrideStore(projectId, payload);
  } catch {
    return createEmptyProjectPrecleanOverrideStore(projectId);
  }
}

async function writeProjectPrecleanOverrideStore({ projectId, projectRoot, store }) {
  const storePath = buildProjectPrecleanOverrideStorePath(projectRoot, projectId);
  await fs.mkdir(path.dirname(storePath), { recursive: true });
  await fs.writeFile(storePath, JSON.stringify(store, null, 2), "utf8");
}

export async function updateProjectPrecleanOverride({ projectId, projectRoot, recordId, metricKey, decision }) {
  const normalizedRecordId = normalizeText(recordId);
  const normalizedMetricKey = normalizeText(metricKey);
  const normalizedDecision = normalizeText(decision);

  if (!normalizedRecordId) {
    throw new Error("recordId 不能为空。");
  }
  if (!isValidPrimaryMetricKey(normalizedMetricKey)) {
    throw new Error("metricKey 不在当前支持的核心指标范围内。");
  }
  if (!ALLOWED_MANUAL_PRECLEAN_DECISIONS.has(normalizedDecision)) {
    throw new Error("decision 必须是 force-failed、clear-failed 或 reset。");
  }

  const store = await readProjectPrecleanOverrideStore({ projectId, projectRoot });
  const nextStore = {
    ...store,
    updatedAt: new Date().toISOString(),
    overrides: {
      ...store.overrides
    }
  };
  const nextRecordEntry = {
    metrics: {
      ...(nextStore.overrides[normalizedRecordId]?.metrics || {})
    }
  };

  if (normalizedDecision === "reset") {
    delete nextRecordEntry.metrics[normalizedMetricKey];
  } else {
    nextRecordEntry.metrics[normalizedMetricKey] = {
      decision: normalizedDecision,
      updatedAt: nextStore.updatedAt
    };
  }

  if (Object.keys(nextRecordEntry.metrics).length) {
    nextStore.overrides[normalizedRecordId] = nextRecordEntry;
  } else {
    delete nextStore.overrides[normalizedRecordId];
  }

  await writeProjectPrecleanOverrideStore({ projectId, projectRoot, store: nextStore });
  return nextStore.overrides[normalizedRecordId]?.metrics?.[normalizedMetricKey] || null;
}

function createEmptyProjectPrecleanOverrideStore(projectId) {
  return {
    projectId,
    updatedAt: null,
    overrides: {}
  };
}

function normalizeProjectPrecleanOverrideStore(projectId, payload) {
  const normalized = createEmptyProjectPrecleanOverrideStore(projectId);
  normalized.updatedAt = normalizeText(payload?.updatedAt) || null;

  const overrideEntries = payload && typeof payload === "object" && payload.overrides && typeof payload.overrides === "object"
    ? payload.overrides
    : {};

  for (const [recordId, entry] of Object.entries(overrideEntries)) {
    const normalizedRecordId = normalizeText(recordId);
    if (!normalizedRecordId) {
      continue;
    }

    const metricEntries = entry && typeof entry === "object" && entry.metrics && typeof entry.metrics === "object"
      ? entry.metrics
      : {};
    const normalizedMetrics = {};

    for (const [metricKey, metricEntry] of Object.entries(metricEntries)) {
      if (!isValidPrimaryMetricKey(metricKey)) {
        continue;
      }

      const normalizedDecision = normalizeManualPrecleanDecision(metricEntry?.decision);
      if (!normalizedDecision) {
        continue;
      }

      normalizedMetrics[metricKey] = {
        decision: normalizedDecision,
        updatedAt: normalizeText(metricEntry?.updatedAt) || null
      };
    }

    if (Object.keys(normalizedMetrics).length) {
      normalized.overrides[normalizedRecordId] = {
        metrics: normalizedMetrics
      };
    }
  }

  return normalized;
}

function normalizeManualPrecleanDecision(value) {
  const normalized = normalizeText(value);
  return normalized === "force-failed" || normalized === "clear-failed" ? normalized : "";
}

function buildProjectPrecleanOverrideStorePath(projectRoot, projectId) {
  return path.join(projectRoot, PRECLEAN_OVERRIDE_DIR, `${sanitizeIdPart(projectId) || "project"}.json`);
}

function isValidPrimaryMetricKey(metricKey) {
  return PRIMARY_METRICS.some((metric) => metric.key === metricKey);
}

async function parseUploadedFile({ projectId, projectCode, projectRoot, file }) {
  const sourceKey = SOURCE_PATH_KEYS[file.source || ""];
  if (!sourceKey || !file.storedName) {
    return null;
  }

  const fullPath = path.join(projectRoot, "uploads", projectId, sourceKey, file.storedName);
  const bytes = await fs.readFile(fullPath);
  const decoded = decodeSpreadsheetText(bytes);
  const parsedTable = parseTabDelimitedTable(decoded);
  if (!parsedTable) {
    return null;
  }

  const meta = extractFileMeta(file.name, file.group, file.timepoint, projectCode);
  const records = parsedTable.rows.map((row, rowIndex) => buildRecord({ file, meta, row, rowIndex, metricColumns: parsedTable.metricColumns }));

  return {
    meta,
    metricColumns: parsedTable.metricColumns,
    records
  };
}

function decodeSpreadsheetText(bytes) {
  return new TextDecoder("gbk").decode(bytes);
}

function parseTabDelimitedTable(content) {
  const lines = content.replace(/\r\n/g, "\n").split("\n").filter((line) => line.trim().length > 0);
  const testItemsIndex = lines.findIndex((line) => line.includes("TEST ITEMS"));
  const conditionStartIndex = lines.findIndex((line) => line.includes("TEST CONDITIONS"));
  const lowerLimitIndex = lines.findIndex((line) => line.includes("LOWER LIMIT"));
  const upperLimitIndex = lines.findIndex((line) => line.includes("UPPER LIMIT"));
  const headerIndex = lines.findIndex((line) => line.startsWith("TIME\tOP\t"));
  if (testItemsIndex === -1 || headerIndex === -1) {
    return null;
  }

  const testItems = lines[testItemsIndex].split("\t");
  const units = lines[headerIndex].split("\t");
  const conditionRows =
    conditionStartIndex === -1
      ? []
      : lines
          .slice(conditionStartIndex, lowerLimitIndex === -1 ? headerIndex : lowerLimitIndex)
          .map((line) => line.split("\t"));
  const lowerLimitRow = lowerLimitIndex === -1 ? [] : lines[lowerLimitIndex].split("\t");
  const upperLimitRow = upperLimitIndex === -1 ? [] : lines[upperLimitIndex].split("\t");

  const metricColumns = [];
  for (let index = 5; index < units.length; index += 1) {
    const key = String(testItems[index] || `COL_${index}`).trim() || `COL_${index}`;
    const conditionParts = conditionRows.map((parts) => String(parts[index] || "").trim()).filter(Boolean);
    metricColumns.push({
      index,
      key,
      unit: String(units[index] || "").trim(),
      conditionParts,
      conditionText: conditionParts.join(" · "),
      lowerLimit: parseNumeric(lowerLimitRow[index]),
      upperLimit: parseNumeric(upperLimitRow[index])
    });
  }

  const rows = lines
    .slice(headerIndex + 1)
    .map((line) => line.split("\t"))
    .filter((parts) => parts.some((value, index) => index >= 1 && String(value || "").trim().length > 0));

  return { metricColumns, rows };
}

function buildRecord({ file, meta, row, rowIndex, metricColumns }) {
  const rawMetrics = {};
  for (const metric of metricColumns) {
    rawMetrics[metric.key] = parseNumeric(row[metric.index]);
  }

  return {
    id: buildStableRecordId({ file, meta, row, rowIndex }),
    sourceFileId: file.id,
    sourceFileName: file.name,
    source: file.source || "",
    model: meta.model,
    group: file.group,
    timepoint: file.timepoint,
    voltage: meta.voltage,
    temperature: meta.temperature,
    testedAt: String(row[0] || "").trim(),
    op: String(row[1] || "").trim() || "未填",
    device: String(row[2] || "").trim(),
    code: String(row[3] || file.group || "").trim(),
    bin: String(row[4] || "").trim(),
    sourceRowIndex: rowIndex + 1,
    ron: pickMetric(rawMetrics, ["RON1", "RON2", "RON3", "RON4"]),
    vth: pickMetric(rawMetrics, ["VTHA1", "VTHA2", "VTHA3", "VTHB1", "VTHA4"]),
    igssF: pickMetric(rawMetrics, ["IGSSF1"]),
    igssR: pickMetric(rawMetrics, ["IGSSR1"]),
    idss500: pickMetric(rawMetrics, ["IDSSD_ID1"]),
    rawMetrics
  };
}

function buildStableRecordId({ file, meta, row, rowIndex }) {
  const parts = [
    sanitizeIdPart(file.source || "source"),
    sanitizeIdPart(file.name || "file"),
    sanitizeIdPart(meta.model || "model"),
    sanitizeIdPart(file.group || meta.group || "group"),
    sanitizeIdPart(file.timepoint || meta.timepoint || "timepoint"),
    sanitizeIdPart(String(row[1] || "").trim() || "op"),
    sanitizeIdPart(String(row[0] || "").trim() || `row-${rowIndex + 1}`),
    `r${rowIndex + 1}`
  ].filter(Boolean);

  return `record-${parts.join("-")}`;
}

function extractFileMeta(fileName, fallbackGroup, fallbackTimepoint, projectCode) {
  const baseName = String(fileName || "").replace(/\.(xlsx?|csv|tsv)$/i, "");
  const tokens = baseName.split(/[^A-Za-z0-9#]+/).filter(Boolean).map((token) => token.toUpperCase());
  const group = tokens.find((token) => /^Z\d+$/.test(token)) || fallbackGroup || "";
  const timepoint = tokens.find((token) => /^\d+H$/.test(token)) || fallbackTimepoint || "";
  const voltage =
    tokens
      .map((token) => token.match(/^(\d{2,4})V(?:DC)?$/)?.[1] || token.match(/^V(\d{2,4})$/)?.[1] || "")
      .find((token) => token === "560" || token === "960") ||
    tokens.find((token) => token === "560" || token === "960") ||
    "";
  const numericTokens = tokens.filter((token) => /^\d{2,4}$/.test(token));
  const temperature = numericTokens.find((token) => token !== voltage && Number(token) >= 80 && Number(token) <= 250) || "";
  const inheritedModelDigits = String(projectCode || "357").replace(/^#/, "");
  const modelDigits =
    tokens.find((token) => /^#\d{3,4}$/.test(token)) ||
    tokens.find((token) => token === inheritedModelDigits) ||
    inheritedModelDigits;

  return {
    model: modelDigits.startsWith("#") ? modelDigits : `#${modelDigits}`,
    group,
    timepoint,
    voltage,
    temperature
  };
}

function buildOverview(files, records) {
  const groups = uniqueValues(records.map((record) => record.group));
  const timepoints = uniqueValues(records.map((record) => record.timepoint), compareTimepointValues);
  return {
    totalFiles: files.length,
    totalRecords: records.length,
    groups,
    timepoints,
    metrics: PRIMARY_METRICS.map((metric) => metric.label)
  };
}

function buildMetricDictionary(rawMetricKeys) {
  const availableRawKeys = [...rawMetricKeys].sort();
  return PRIMARY_METRICS.map((metric) => ({
    key: metric.key,
    label: metric.label,
    unit: metric.unit,
    primaryRawKey: metric.primaryRawKey,
    rawKeys: metric.rawKeys.filter((rawKey) => availableRawKeys.includes(rawKey))
  }));
}

function buildRawFieldDefinitions(rawFieldSources) {
  const definitions = new Map();

  for (const source of rawFieldSources) {
    for (const metric of source.metricColumns) {
      if (!definitions.has(metric.key)) {
        definitions.set(metric.key, {
          key: metric.key,
          unit: metric.unit,
          variants: []
        });
      }

      definitions.get(metric.key).variants.push({
        sourceFileId: source.file.id,
        sourceFileName: source.file.name,
        group: source.meta.group || source.file.group || "",
        timepoint: source.meta.timepoint || source.file.timepoint || "",
        temperature: source.meta.temperature || "",
        voltage: source.meta.voltage || "",
        conditionText: metric.conditionText || "条件未写",
        lowerLimit: metric.lowerLimit,
        upperLimit: metric.upperLimit
      });
    }
  }

  return [...definitions.values()]
    .map((definition) => ({
      ...definition,
      variants: definition.variants.sort(compareFieldVariant)
    }))
    .sort((left, right) => compareText(left.key, right.key));
}

function buildCleaningItems(files, records, rawFieldDefinitions = []) {
  const items = [];
  items.push({
    id: "clean-overview",
    title: "解析概览",
    detail: `已读取 ${files.length} 个文件，抽取 ${records.length} 条 OP 记录。`,
    severity: "info"
  });

  const duplicateGroups = [];
  const duplicateMap = new Map();
  for (const record of records) {
    const key = `${record.group}|${record.timepoint}|${record.op}`;
    duplicateMap.set(key, (duplicateMap.get(key) || 0) + 1);
  }
  for (const [key, count] of duplicateMap.entries()) {
    if (count > 1 && !key.endsWith("|未填")) {
      duplicateGroups.push(`${key.replaceAll("|", " / ")} x${count}`);
    }
  }
  if (duplicateGroups.length) {
    items.push({
      id: "clean-duplicates",
      title: "OP 重复提醒",
      detail: `以下分组存在重复 OP 记录：${duplicateGroups.slice(0, 6).join("；")}${duplicateGroups.length > 6 ? "…" : ""}`,
      severity: "warning"
    });
  }

  const missingOpCount = records.filter((record) => record.op === "未填").length;
  if (missingOpCount) {
    items.push({
      id: "clean-missing-op",
      title: "OP 缺失",
      detail: `发现 ${missingOpCount} 条记录没有 OP 编号，建议后续回到原表复核。`,
      severity: "warning"
    });
  }

  const strongLeakCount = records.filter((record) => (record.idss500 ?? 0) >= 1e-3).length;
  if (strongLeakCount) {
    items.push({
      id: "clean-high-leakage",
      title: "IDSS500 高漏电提醒",
      detail: `当前有 ${strongLeakCount} 条记录的 IDSS500 >= 1e-3 A，建议在回查时优先关注 4H 批次。`,
      severity: "danger"
    });
  }

  const conflictedFields = rawFieldDefinitions
    .filter((definition) => new Set(definition.variants.map((variant) => variant.conditionText || "")).size > 1)
    .map((definition) => ({
      key: definition.key,
      diff: summarizeFieldConflict(definition.variants)
    }));
  if (conflictedFields.length) {
    items.push({
      id: "clean-condition-conflicts",
      title: "字段参数分叉提醒",
      detail: `优先复核这些不一致项：${conflictedFields.slice(0, 8).map((item) => `${item.key}(${item.diff})`).join(" / ")}${conflictedFields.length > 8 ? " …" : ""}。按当前口径建议单独复核这些字段。`,
      severity: "warning"
    });
  }

  return items;
}

function buildClusters(files, records) {
  return {
    byGroup: uniqueValues(records.map((record) => record.group)).map((group) =>
      createCluster({
        id: `group-${group}`,
        title: `${group} 所有时间段`,
        description: `同一规格 ${group} 的所有上传时间点集合。`,
        files,
        records: records.filter((record) => record.group === group),
        filters: { group }
      })
    ),
    byTimepoint: uniqueValues(records.map((record) => record.timepoint), compareTimepointValues).map((timepoint) =>
      createCluster({
        id: `timepoint-${timepoint}`,
        title: `${timepoint} 同时间点跨规格`,
        description: `把 Z1 / Z2 在 ${timepoint} 的记录放在一起对照。`,
        files,
        records: records.filter((record) => record.timepoint === timepoint),
        filters: { timepoint }
      })
    ),
    byGroupTimepoint: uniqueCompositeValues(records, (record) => `${record.group}|${record.timepoint}`, compareCompositeValues).map((value) => {
      const [group, timepoint] = value.split("|");
      return createCluster({
        id: `group-timepoint-${group}-${timepoint}`,
        title: `${group} / ${timepoint}`,
        description: "特定规格 + 特定时间点的回查分组。",
        files,
        records: records.filter((record) => record.group === group && record.timepoint === timepoint),
        filters: { group, timepoint }
      });
    }),
    byGroupMetric: uniqueCompositeValues(records, (record) => record.group, compareText).flatMap((group) =>
      PRIMARY_METRICS.map((metric) =>
        createCluster({
          id: `group-metric-${group}-${metric.key}`,
          title: `${group} / ${metric.label}`,
          description: `用于直接回查 ${group} 在 ${metric.label} 这个指标上的所有时间点表现。`,
          files,
          records: records.filter((record) => record.group === group && record[metric.key] !== null),
          filters: { group, metric: metric.key }
        })
      )
    )
  };
}

function createCluster({ id, title, description, files, records, filters }) {
  return {
    id,
    title,
    description,
    recordCount: records.length,
    fileCount: countFiles(files, records),
    filters,
    snapshots: PRIMARY_METRICS.map((metric) => buildSnapshot(records, metric))
  };
}

function buildSnapshot(records, metric) {
  const values = records.map((record) => record[metric.key]).filter((value) => typeof value === "number" && Number.isFinite(value));
  return {
    key: metric.key,
    label: metric.label,
    unit: metric.unit,
    count: values.length,
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
    avg: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
  };
}

function buildPrecleanPayload(records, rawFieldDefinitions, manualOverrides = {}) {
  const fieldConflictResult = analyzeFieldConflicts(rawFieldDefinitions, records);
  const recordInfos = records.map((record) => buildPrecleanRecordInfo(record, fieldConflictResult.fieldPolicies));
  const defaultSelections = new Map();

  for (const info of recordInfos) {
    defaultSelections.set(info.record.id, {
      duplicateGroupId: null,
      selectionStatus: isMissingOp(info.record.op) ? "review" : "kept",
      selectedReason: isMissingOp(info.record.op)
        ? "OP 缺失，当前不参与自动复测保留，已转人工复核。"
        : "当前记录无复测冲突，字段级分叉已按指标处理。"
    });
  }

  const duplicateResult = analyzeDuplicateGroups(recordInfos);
  for (const [recordId, selection] of duplicateResult.selectionByRecordId.entries()) {
    defaultSelections.set(recordId, selection);
  }

  const failureResult = analyzePrecleanFailures(recordInfos, defaultSelections, manualOverrides);

  const rows = recordInfos.map((info) => {
    const selection = defaultSelections.get(info.record.id);
    const failure = failureResult.byRecordId.get(info.record.id) || buildDefaultPrecleanFailureAssessment(info, selection?.selectionStatus);
    return {
      id: info.record.id,
      sourceFileId: info.record.sourceFileId,
      sourceFileName: info.record.sourceFileName,
      source: info.record.source || "",
      model: info.record.model,
      group: info.record.group,
      timepoint: info.record.timepoint,
      voltage: info.record.voltage,
      temperature: info.record.temperature,
      testedAt: info.record.testedAt,
      op: info.record.op,
      device: info.record.device,
      code: info.record.code,
      bin: info.record.bin,
      selectionStatus: selection.selectionStatus,
      duplicateGroupId: selection.duplicateGroupId,
      selectedReason: selection.selectedReason,
      excludedRawMetricKeys: [...info.excludedRawMetricKeys],
      failureStatus: failure.failureStatus,
      failureTags: [...failure.failureTags],
      failureReasonSummary: failure.failureReasonSummary,
      failedMetricKeys: [...failure.failedMetricKeys],
      failureReasons: [...failure.failureReasons],
      ron: info.metricValues.ron,
      vth: info.metricValues.vth,
      igssF: info.metricValues.igssF,
      igssR: info.metricValues.igssR,
      idss500: info.metricValues.idss500,
      metricStates: failure.metricStates
    };
  });

  const manualReview = [
    ...buildMissingOpManualReview(recordInfos),
    ...fieldConflictResult.manualReview,
    ...duplicateResult.manualReview
  ].sort(compareManualReviewItems);

  return {
    summary: {
      rawRecordCount: rows.length,
      keptRowCount: rows.filter((row) => row.selectionStatus === "kept").length,
      duplicateGroupCount: duplicateResult.decisions.length,
      discardedDuplicateCount: rows.filter((row) => row.selectionStatus === "discarded").length,
      fieldLevelExclusionCount: recordInfos.reduce((sum, info) => sum + info.excludedRawMetricKeys.length, 0),
      manualReviewCount: manualReview.length,
      manualOverrideCount: countAppliedManualPrecleanOverrides(rows),
      failureRowCount: failureResult.summary.failureRowCount,
      metricFailureRowCount: failureResult.summary.metricFailureRowCount,
      dropoutFailureRowCount: failureResult.summary.dropoutFailureRowCount,
      stepChangeFailureRowCount: failureResult.summary.stepChangeFailureRowCount
    },
    rows,
    duplicateDecisions: duplicateResult.decisions,
    fieldConflicts: fieldConflictResult.fieldConflicts,
    manualReview
  };
}

function analyzeFieldConflicts(rawFieldDefinitions, records) {
  const fieldPolicies = new Map();
  const fieldConflicts = [];
  const manualReview = [];

  for (const definition of rawFieldDefinitions) {
    const branchMap = new Map();

    for (const variant of definition.variants) {
      const signature = buildFieldBranchSignature(variant);
      if (!branchMap.has(signature)) {
        branchMap.set(signature, {
          signature,
          conditionText: variant.conditionText || "条件未写",
          lowerLimit: variant.lowerLimit,
          upperLimit: variant.upperLimit,
          sourceFileIds: new Set(),
          sourceFileNames: new Set(),
          groups: new Set(),
          timepoints: new Set()
        });
      }

      const branch = branchMap.get(signature);
      branch.sourceFileIds.add(variant.sourceFileId);
      branch.sourceFileNames.add(variant.sourceFileName);
      if (variant.group) {
        branch.groups.add(variant.group);
      }
      if (variant.timepoint) {
        branch.timepoints.add(variant.timepoint);
      }
    }

    if (branchMap.size <= 1) {
      continue;
    }

    const branches = [...branchMap.values()].map((branch) => {
      const sourceFileIds = [...branch.sourceFileIds];
      return {
        ...branch,
        fileCount: sourceFileIds.length,
        recordCount: records.filter(
          (record) => branch.sourceFileIds.has(record.sourceFileId) && typeof record.rawMetrics?.[definition.key] === "number"
        ).length
      };
    });

    const maxFileCount = Math.max(...branches.map((branch) => branch.fileCount));
    const fileLeaders = branches.filter((branch) => branch.fileCount === maxFileCount);
    let primaryBranch = null;

    if (fileLeaders.length === 1) {
      primaryBranch = fileLeaders[0];
    } else {
      const maxRecordCount = Math.max(...fileLeaders.map((branch) => branch.recordCount));
      const recordLeaders = fileLeaders.filter((branch) => branch.recordCount === maxRecordCount);
      if (recordLeaders.length === 1) {
        primaryBranch = recordLeaders[0];
      }
    }

    const metricKeys = getMetricKeysForRawField(definition.key);
    const allBranches = branches
      .map((branch) => serializeFieldBranch(branch))
      .sort(compareSerializedFieldBranches);
    const groups = uniqueValues(branches.flatMap((branch) => [...branch.groups]));
    const timepoints = uniqueValues(
      branches.flatMap((branch) => [...branch.timepoints]),
      compareTimepointValues
    );

    if (!primaryBranch) {
      const reason = `${definition.key} 的主流测试条件出现平票，当前字段全部暂不进入统计。`;
      fieldPolicies.set(definition.key, {
        status: "manual-review",
        excludedFileIds: new Set(branches.flatMap((branch) => [...branch.sourceFileIds])),
        reason
      });
      fieldConflicts.push({
        key: definition.key,
        metricKeys,
        label: definition.key,
        status: "manual-review",
        differenceLabel: summarizeFieldConflict(definition.variants),
        primaryBranch: null,
        excludedBranches: allBranches,
        allBranches,
        affectedRecordCount: branches.reduce((sum, branch) => sum + branch.recordCount, 0),
        groups,
        timepoints,
        explanation: `${definition.key} 存在 ${branches.length} 套测试条件，但主流分支按“文件数最多、再看记录数”仍无法定案，因此该字段全部进入待人工复核。`
      });
      manualReview.push({
        id: `review-field-${definition.key}`,
        type: "field-conflict-tie",
        title: `${definition.key} 主流条件待人工确认`,
        detail: `${definition.key} 存在 ${branches.length} 套条件，文件数和记录数都无法打破平票；该字段当前全部不进入统计，请人工指定主流条件。`,
        severity: "warning",
        groups,
        timepoints,
        metricKeys,
        recordIds: []
      });
      continue;
    }

    const excludedBranches = branches.filter((branch) => branch.signature !== primaryBranch.signature);
    const excludedFileIds = new Set(excludedBranches.flatMap((branch) => [...branch.sourceFileIds]));
    const primarySerialized = serializeFieldBranch(primaryBranch);
    const excludedSerialized = excludedBranches
      .map((branch) => serializeFieldBranch(branch))
      .sort(compareSerializedFieldBranches);

    fieldPolicies.set(definition.key, {
      status: "resolved",
      excludedFileIds,
      reason: buildFieldPolicyReason(definition.key, primaryBranch, excludedBranches)
    });

    fieldConflicts.push({
      key: definition.key,
      metricKeys,
      label: definition.key,
      status: "resolved",
      differenceLabel: summarizeFieldConflict(definition.variants),
      primaryBranch: primarySerialized,
      excludedBranches: excludedSerialized,
      allBranches,
      affectedRecordCount: excludedBranches.reduce((sum, branch) => sum + branch.recordCount, 0),
      groups,
      timepoints,
      explanation: buildResolvedFieldConflictExplanation(definition.key, primarySerialized, excludedSerialized)
    });
  }

  return {
    fieldPolicies,
    fieldConflicts: fieldConflicts.sort(compareFieldConflictItems),
    manualReview
  };
}

function buildPrecleanRecordInfo(record, fieldPolicies) {
  const metricStates = {};
  const metricValues = {};

  for (const metric of PRIMARY_METRICS) {
    const metricState = buildPrecleanMetricState(record, metric, fieldPolicies);
    metricStates[metric.key] = metricState;
    metricValues[metric.key] = metricState.status === "included" ? metricState.value : null;
  }

  return {
    record,
    metricStates,
    metricValues,
    availableMetricCount: PRIMARY_METRICS.filter((metric) => metricStates[metric.key].status === "included").length,
    excludedRawMetricKeys: collectExcludedRawMetricKeys(record, fieldPolicies)
  };
}

function buildPrecleanMetricState(record, metric, fieldPolicies) {
  const excludedReasons = [];
  const excludedRawKeys = [];

  for (const rawKey of metric.rawKeys) {
    const value = record.rawMetrics?.[rawKey];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      continue;
    }

    const exclusionReason = readRawMetricExclusionReason(record, rawKey, fieldPolicies);
    if (exclusionReason) {
      excludedRawKeys.push(rawKey);
      excludedReasons.push(exclusionReason);
      continue;
    }

    return {
      metricKey: metric.key,
      label: metric.label,
      unit: metric.unit,
      rawKey,
      rawLabel: rawKey,
      status: "included",
      value,
      reason: `已保留 ${rawKey}。`
    };
  }

  if (excludedRawKeys.length) {
    return {
      metricKey: metric.key,
      label: metric.label,
      unit: metric.unit,
      rawKey: excludedRawKeys[0],
      rawLabel: excludedRawKeys[0],
      status: "excluded",
      value: null,
      reason: uniqueValues(excludedReasons).join("；")
    };
  }

  return {
    metricKey: metric.key,
    label: metric.label,
    unit: metric.unit,
    rawKey: null,
    rawLabel: null,
    status: "missing",
    value: null,
    reason: `${metric.label} 当前没有可统计的字段值。`
  };
}

function collectExcludedRawMetricKeys(record, fieldPolicies) {
  return Object.keys(record.rawMetrics || {}).filter((rawKey) => {
    const value = record.rawMetrics?.[rawKey];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return false;
    }
    return Boolean(readRawMetricExclusionReason(record, rawKey, fieldPolicies));
  });
}

function readRawMetricExclusionReason(record, rawKey, fieldPolicies) {
  const policy = fieldPolicies.get(rawKey);
  if (!policy) {
    return "";
  }

  if (policy.status === "manual-review") {
    return policy.reason;
  }

  if (policy.excludedFileIds.has(record.sourceFileId)) {
    return policy.reason;
  }

  return "";
}

function analyzePrecleanFailures(recordInfos, selectionByRecordId, manualOverrides = {}) {
  const byRecordId = new Map();

  for (const info of recordInfos) {
    const selectionStatus = selectionByRecordId.get(info.record.id)?.selectionStatus || "review";
    byRecordId.set(info.record.id, buildDefaultPrecleanFailureAssessment(info, selectionStatus));
  }

  const keptInfos = recordInfos.filter((info) => selectionByRecordId.get(info.record.id)?.selectionStatus === "kept");
  const cohortGroups = groupBy(keptInfos, (info) => buildFailureCohortKey(info.record));

  for (const cohortInfos of cohortGroups.values()) {
    for (const metric of PRIMARY_METRICS) {
      const comparableInfos = cohortInfos.filter((info) => info.metricStates[metric.key].status === "included");
      if (comparableInfos.length < FAILURE_MIN_SAMPLE_SIZE) {
        for (const info of comparableInfos) {
          applyMetricFailureAssessment(
            byRecordId.get(info.record.id),
            metric.key,
            {
              failureStatus: "not-assessed",
              failureScore: null,
              failureReason: `同一规格同一时间点 ${metric.label} 可比样本少于 ${FAILURE_MIN_SAMPLE_SIZE} 条，当前不自动判群体失效。`,
              failed: false
            },
            {
              type: "cohort",
              currentInfo: info
            }
          );
        }
        continue;
      }

      const reference = buildFailureMetricReference(metric.key, comparableInfos.map((info) => info.metricValues[metric.key]));
      for (const info of comparableInfos) {
        const assessment = assessCohortMetricFailure(metric.key, info.metricValues[metric.key], reference);
        applyMetricFailureAssessment(byRecordId.get(info.record.id), metric.key, assessment, {
          type: "cohort",
          currentInfo: info
        });
      }
    }
  }

  const availableTimepointsByGroup = new Map();
  for (const info of keptInfos) {
    if (!availableTimepointsByGroup.has(info.record.group)) {
      availableTimepointsByGroup.set(info.record.group, new Set());
    }
    availableTimepointsByGroup.get(info.record.group).add(info.record.timepoint);
  }

  const deviceGroups = groupBy(keptInfos.filter((info) => !isMissingOp(info.record.op)), (info) => buildFailureTrajectoryKey(info.record));
  const stepChangeSamplesByKey = new Map();

  for (const deviceInfos of deviceGroups.values()) {
    const sortedInfos = [...deviceInfos].sort((left, right) => compareTimepointValues(left.record.timepoint, right.record.timepoint));

    for (let index = 1; index < sortedInfos.length; index += 1) {
      const previousInfo = sortedInfos[index - 1];
      const currentInfo = sortedInfos[index];
      for (const metric of PRIMARY_METRICS) {
        const previousValue = previousInfo.metricValues[metric.key];
        const currentValue = currentInfo.metricValues[metric.key];
        const deltaValue = buildStepChangeDeltaValue(metric.key, previousValue, currentValue);
        if (deltaValue == null) {
          continue;
        }

        const sampleKey = buildStepChangeGroupKey(currentInfo.record.group, previousInfo.record.timepoint, currentInfo.record.timepoint, metric.key);
        if (!stepChangeSamplesByKey.has(sampleKey)) {
          stepChangeSamplesByKey.set(sampleKey, []);
        }
        stepChangeSamplesByKey.get(sampleKey).push({
          metricKey: metric.key,
          previousInfo,
          currentInfo,
          previousValue,
          currentValue,
          deltaValue
        });
      }
    }

    const lastInfo = sortedInfos[sortedInfos.length - 1];
    const groupTimepoints = [...(availableTimepointsByGroup.get(lastInfo.record.group) || [])].sort(compareTimepointValues);
    const finalTimepoint = groupTimepoints[groupTimepoints.length - 1];
    if (!finalTimepoint || lastInfo.record.timepoint === finalTimepoint) {
      continue;
    }

    const remainingTimepoints = groupTimepoints.filter((timepoint) => compareTimepointValues(timepoint, lastInfo.record.timepoint) > 0);
    const assessment = byRecordId.get(lastInfo.record.id);
    if (!assessment) {
      continue;
    }
    assessment.pendingDropoutInfo = lastInfo;
    assessment.pendingDropoutTimepoints = remainingTimepoints;
  }

  for (const samples of stepChangeSamplesByKey.values()) {
    const metricKey = samples[0]?.metricKey;
    const fromTimepoint = samples[0]?.previousInfo.record.timepoint || "";
    const toTimepoint = samples[0]?.currentInfo.record.timepoint || "";
    if (!metricKey) {
      continue;
    }

    if (samples.length < FAILURE_MIN_SAMPLE_SIZE) {
      for (const sample of samples) {
        applyMetricFailureAssessment(
          byRecordId.get(sample.currentInfo.record.id),
          metricKey,
          {
            failureStatus: "not-assessed",
            failureScore: null,
            failureReason: `${buildFailureMetricLabel(metricKey)} 在 ${fromTimepoint} -> ${toTimepoint} 的可比样本少于 ${FAILURE_MIN_SAMPLE_SIZE} 条，当前不自动判前后突变。`,
            failed: false
          },
          {
            type: "step-change",
            currentInfo: sample.currentInfo,
            previousInfo: sample.previousInfo
          }
        );
      }
      continue;
    }

    const reference = buildStepChangeMetricReference(samples.map((sample) => sample.deltaValue));
    for (const sample of samples) {
      const assessment = assessStepChangeFailure(
        metricKey,
        sample.previousValue,
        sample.currentValue,
        reference,
        sample.deltaValue,
        sample.previousInfo.record.timepoint,
        sample.currentInfo.record.timepoint
      );
      applyMetricFailureAssessment(byRecordId.get(sample.currentInfo.record.id), metricKey, assessment, {
        type: "step-change",
        currentInfo: sample.currentInfo,
        previousInfo: sample.previousInfo
      });
    }
  }

  applyCohortTrendOverrides(byRecordId, deviceGroups);
  applyManualPrecleanOverrides(byRecordId, selectionByRecordId, manualOverrides);

  for (const assessment of byRecordId.values()) {
    if (!assessment.pendingDropoutInfo) {
      continue;
    }
    addDropoutFailure(assessment, assessment.pendingDropoutInfo, assessment.pendingDropoutTimepoints || []);
    delete assessment.pendingDropoutInfo;
    delete assessment.pendingDropoutTimepoints;
  }

  for (const assessment of byRecordId.values()) {
    refreshRowFailureCollections(assessment);
  }

  finalizePrecleanFailureAssessments(byRecordId, selectionByRecordId);

  return {
    byRecordId,
    summary: summarizeFailureAssessments(byRecordId)
  };
}

function buildDefaultPrecleanFailureAssessment(info, selectionStatus) {
  const isKept = selectionStatus === "kept";
  const metricStates = {};

  for (const metric of PRIMARY_METRICS) {
    const metricState = info.metricStates[metric.key];
    metricStates[metric.key] = {
      ...metricState,
      failureStatus: !isKept || metricState.status !== "included" ? "not-assessed" : "normal",
      failureScore: null,
      failureReason: !isKept
        ? "当前行未进入失效评估。"
        : metricState.status === "excluded"
          ? "当前指标已被字段分叉排除，不参与失效判断。"
          : metricState.status === "missing"
            ? "当前指标没有可统计值，不参与失效判断。"
            : "当前指标未命中失效判定。",
      failureMode: "none",
      comparedFromTimepoint: null,
      manualDecision: "auto",
      manualReason: "当前未设置人工复核标签。",
      manualUpdatedAt: null,
      __cohortAssessment: null,
      __stepChangeAssessment: null,
      __manualOverride: null
    };
  }

  return {
    failureStatus: isKept ? "normal" : "not-assessed",
    failureTags: [],
    failureReasonSummary: isKept ? "当前未命中失效判定。" : "当前行未进入失效评估。",
    failedMetricKeys: [],
    failureReasons: [],
    metricStates,
    reasons: []
  };
}

function buildFailureCohortKey(record) {
  return `${record.group || ""}|${record.timepoint || ""}`;
}

function buildFailureMetricReference(metricKey, values) {
  const finiteValues = values.filter((value) => typeof value === "number" && Number.isFinite(value));
  const transformedValues = finiteValues.map((value) => transformFailureMetricValue(metricKey, value));
  const transformedMedian = median(transformedValues);
  const rawMedian = median(finiteValues);
  const mad = transformedMedian == null ? null : median(transformedValues.map((value) => Math.abs(value - transformedMedian)));

  return {
    rawMedian,
    transformedMedian,
    mad
  };
}

function assessCohortMetricFailure(metricKey, value, reference) {
  if (typeof value !== "number" || !Number.isFinite(value) || reference.rawMedian == null || reference.transformedMedian == null) {
    return {
      failureStatus: "not-assessed",
      failureScore: null,
      failureReason: "当前指标缺少可比基准，暂不评估失效。",
      failed: false
    };
  }

  const transformedValue = transformFailureMetricValue(metricKey, value);
  const directionalDistance = buildDirectionalFailureDistance(metricKey, transformedValue, reference.transformedMedian);
  const threshold = metricKey === "vth" ? VTH_FAILURE_Z_THRESHOLD : FAILURE_Z_THRESHOLD;
  const fallbackAssessment = assessCohortMetricFailureByFallback(metricKey, value, reference.rawMedian, reference.transformedMedian, transformedValue);

  if (typeof reference.mad === "number" && Number.isFinite(reference.mad) && reference.mad > 0) {
    const scale = 1.4826 * reference.mad;
    const lowRawScore = scale > 0 ? directionalDistance / scale : null;
    const lowScore = lowRawScore != null && lowRawScore > 0 ? lowRawScore : null;

    if (metricKey === "vth") {
      const highDistance = transformedValue - reference.transformedMedian;
      const highRawScore = scale > 0 ? highDistance / scale : null;
      const highScore = highRawScore != null && highRawScore > 0 ? highRawScore : null;
      const lowFailed = Boolean(lowScore != null && lowScore >= threshold);
      const highFailed = Boolean(highScore != null && highScore >= VTH_FAILURE_HIGH_Z_THRESHOLD);
      if (lowFailed) {
        return {
          failureStatus: "failed",
          failureScore: lowScore,
          failureReason: buildRobustFailureReason(metricKey, reference.rawMedian, lowScore, true, threshold, "low"),
          failed: true
        };
      }
      if (highFailed) {
        return {
          failureStatus: "failed",
          failureScore: highScore,
          failureReason: buildRobustFailureReason(metricKey, reference.rawMedian, highScore, true, VTH_FAILURE_HIGH_Z_THRESHOLD, "high"),
          failed: true
        };
      }
      if (fallbackAssessment.failed) {
        return fallbackAssessment;
      }
      return {
        failureStatus: "normal",
        failureScore: lowScore ?? highScore,
        failureReason: buildRobustFailureReason(metricKey, reference.rawMedian, lowScore ?? highScore, false, threshold, "balanced"),
        failed: false
      };
    }

    const score = lowScore;
    const failed = Boolean(score != null && score >= threshold);
    return {
      failureStatus: failed ? "failed" : "normal",
      failureScore: score,
      failureReason: buildRobustFailureReason(metricKey, reference.rawMedian, score, failed, threshold),
      failed
    };
  }

  return fallbackAssessment;
}

function buildDirectionalFailureDistance(metricKey, transformedValue, transformedMedian) {
  if (metricKey === "vth") {
    return transformedMedian - transformedValue;
  }
  return transformedValue - transformedMedian;
}

function assessCohortMetricFailureByFallback(metricKey, value, rawMedian, transformedMedian, transformedValue) {
  if (metricKey === "ron") {
    const score = rawMedian > 0 ? value / rawMedian : null;
    const failed = Boolean(score != null && score >= STEP_CHANGE_RON_RATIO_THRESHOLD);
    return {
      failureStatus: failed ? "failed" : "normal",
      failureScore: score,
      failureReason: failed
        ? `RON 达到同组中位数的 ${formatFailureScore(score)}x，超过 ${STEP_CHANGE_RON_RATIO_THRESHOLD.toFixed(2)}x 保守阈值，按群体失效记为失效。`
        : "RON 未超过当前群体失效阈值。",
      failed
    };
  }

  if (metricKey === "vth") {
    const lowScore = rawMedian - value;
    const highScore = value - rawMedian;
    const positiveLowScore = lowScore > 0 ? lowScore : null;
    const positiveHighScore = highScore > 0 ? highScore : null;
    const lowFailed = Boolean(positiveLowScore != null && positiveLowScore >= VTH_FAILURE_DROP_THRESHOLD);
    const highFailed = Boolean(positiveHighScore != null && positiveHighScore >= VTH_FAILURE_RISE_THRESHOLD);
    return {
      failureStatus: lowFailed || highFailed ? "failed" : "normal",
      failureScore: lowFailed ? positiveLowScore : highFailed ? positiveHighScore : positiveLowScore ?? positiveHighScore,
      failureReason: lowFailed
        ? `VTH 低于同组中位数 ${formatFailureScore(positiveLowScore)}V，超过 ${VTH_FAILURE_DROP_THRESHOLD.toFixed(2)}V 保守阈值，按群体失效记为失效。`
        : highFailed
          ? `VTH 高于同组中位数 ${formatFailureScore(positiveHighScore)}V，超过 ${VTH_FAILURE_RISE_THRESHOLD.toFixed(2)}V 极端高侧阈值，按群体失效记为失效。`
          : "VTH 未出现明显低塌陷或异常飙高。",
      failed: lowFailed || highFailed
    };
  }

  const score = transformedValue - transformedMedian;
  const positiveScore = score > 0 ? score : null;
  const failed = Boolean(positiveScore != null && positiveScore >= CURRENT_FAILURE_LOG_DELTA_THRESHOLD);
  return {
    failureStatus: failed ? "failed" : "normal",
    failureScore: positiveScore,
    failureReason: failed
      ? `${buildFailureMetricLabel(metricKey)} 幅值比同组中位数高 ${formatFailureScore(positiveScore)} 个数量级，超过 ${CURRENT_FAILURE_LOG_DELTA_THRESHOLD.toFixed(2)} 个数量级保守阈值，按群体失效记为失效。`
      : `${buildFailureMetricLabel(metricKey)} 幅值未超过当前群体失效阈值。`,
    failed
  };
}

function buildStepChangeGroupKey(group, fromTimepoint, toTimepoint, metricKey) {
  return `${group || ""}|${fromTimepoint || ""}|${toTimepoint || ""}|${metricKey || ""}`;
}

function buildStepChangeMetricReference(values) {
  const finiteValues = values.filter((value) => typeof value === "number" && Number.isFinite(value));
  const referenceMedian = median(finiteValues);
  const mad = referenceMedian == null ? null : median(finiteValues.map((value) => Math.abs(value - referenceMedian)));
  return {
    median: referenceMedian,
    mad
  };
}

function buildStepChangeDeltaValue(metricKey, previousValue, currentValue) {
  if (typeof previousValue !== "number" || !Number.isFinite(previousValue) || typeof currentValue !== "number" || !Number.isFinite(currentValue)) {
    return null;
  }

  if (metricKey === "ron") {
    if (previousValue <= 0 || currentValue <= 0) {
      return null;
    }
    return Math.log10(currentValue / previousValue);
  }

  if (metricKey === "vth") {
    return previousValue - currentValue;
  }

  return toLogMagnitude(currentValue) - toLogMagnitude(previousValue);
}

function assessStepChangeFailure(metricKey, previousValue, currentValue, reference, deltaValue, fromTimepoint, toTimepoint) {
  if (
    typeof previousValue !== "number" ||
    !Number.isFinite(previousValue) ||
    typeof currentValue !== "number" ||
    !Number.isFinite(currentValue) ||
    reference.median == null
  ) {
    return {
      failureStatus: "not-assessed",
      failureScore: null,
      failureReason: `${buildFailureMetricLabel(metricKey)} 在 ${fromTimepoint} -> ${toTimepoint} 缺少可比基准，暂不评估前后突变。`,
      failed: false
    };
  }

  const fallbackAssessment = assessStepChangeFailureByFallback(metricKey, previousValue, currentValue, fromTimepoint, toTimepoint);

  if (typeof reference.mad === "number" && Number.isFinite(reference.mad) && reference.mad > 0) {
    const scale = 1.4826 * reference.mad;
    const rawScore = scale > 0 ? (deltaValue - reference.median) / scale : null;
    const score = rawScore != null && rawScore > 0 ? rawScore : null;
    const failed = Boolean(score != null && score >= STEP_CHANGE_Z_THRESHOLD);
    if (failed) {
      return {
        failureStatus: "failed",
        failureScore: score,
        failureReason: buildStepChangeRobustFailureReason(metricKey, fromTimepoint, toTimepoint, score, true),
        failed: true
      };
    }
    if (fallbackAssessment.failed) {
      return fallbackAssessment;
    }
    return {
      failureStatus: "normal",
      failureScore: score,
      failureReason: buildStepChangeRobustFailureReason(metricKey, fromTimepoint, toTimepoint, score, false),
      failed: false
    };
  }

  return fallbackAssessment;
}

function assessStepChangeFailureByFallback(metricKey, previousValue, currentValue, fromTimepoint, toTimepoint) {
  if (metricKey === "ron") {
    const score = previousValue > 0 ? currentValue / previousValue : null;
    const failed = Boolean(score != null && score >= STEP_CHANGE_RON_RATIO_THRESHOLD);
    return {
      failureStatus: failed ? "failed" : "normal",
      failureScore: score,
      failureReason: failed
        ? `RON 在 ${fromTimepoint} -> ${toTimepoint} 上升到 ${formatFailureScore(score)}x，超过 ${STEP_CHANGE_RON_RATIO_THRESHOLD.toFixed(2)}x 保守阈值，按前后突变记为失效。`
        : `RON 在 ${fromTimepoint} -> ${toTimepoint} 未超过前后突变阈值。`,
      failed
    };
  }

  if (metricKey === "vth") {
    const dropScore = previousValue - currentValue;
    const riseScore = currentValue - previousValue;
    const positiveDropScore = dropScore > 0 ? dropScore : null;
    const positiveRiseScore = riseScore > 0 ? riseScore : null;
    const dropFailed = Boolean(positiveDropScore != null && positiveDropScore >= STEP_CHANGE_VTH_DROP_THRESHOLD);
    const riseFailed = Boolean(positiveRiseScore != null && positiveRiseScore >= STEP_CHANGE_VTH_RISE_THRESHOLD);
    return {
      failureStatus: dropFailed || riseFailed ? "failed" : "normal",
      failureScore: dropFailed ? positiveDropScore : riseFailed ? positiveRiseScore : positiveDropScore ?? positiveRiseScore,
      failureReason: dropFailed
        ? `VTH 在 ${fromTimepoint} -> ${toTimepoint} 下跌 ${formatFailureScore(positiveDropScore)}V，超过 ${STEP_CHANGE_VTH_DROP_THRESHOLD.toFixed(2)}V 保守阈值，按前后突变记为失效。`
        : riseFailed
          ? `VTH 在 ${fromTimepoint} -> ${toTimepoint} 飙升 ${formatFailureScore(positiveRiseScore)}V，超过 ${STEP_CHANGE_VTH_RISE_THRESHOLD.toFixed(2)}V 极端高侧阈值，按前后突变记为失效。`
          : `VTH 在 ${fromTimepoint} -> ${toTimepoint} 未出现明显塌陷或异常飙升。`,
      failed: dropFailed || riseFailed
    };
  }

  const score = toLogMagnitude(currentValue) - toLogMagnitude(previousValue);
  const positiveScore = score > 0 ? score : null;
  const failed = Boolean(positiveScore != null && positiveScore >= STEP_CHANGE_CURRENT_LOG_DELTA_THRESHOLD);
  return {
    failureStatus: failed ? "failed" : "normal",
    failureScore: positiveScore,
    failureReason: failed
      ? `${buildFailureMetricLabel(metricKey)} 在 ${fromTimepoint} -> ${toTimepoint} 幅值增大 ${formatFailureScore(positiveScore)} 个数量级，超过 ${STEP_CHANGE_CURRENT_LOG_DELTA_THRESHOLD.toFixed(2)} 个数量级保守阈值，按前后突变记为失效。`
      : `${buildFailureMetricLabel(metricKey)} 在 ${fromTimepoint} -> ${toTimepoint} 未超过前后突变阈值。`,
    failed
  };
}

function applyMetricFailureAssessment(rowAssessment, metricKey, metricFailure, context) {
  if (!rowAssessment) {
    return;
  }

  const metricState = rowAssessment.metricStates[metricKey];
  if (!metricState) {
    return;
  }

  if (context.type === "cohort") {
    metricState.__cohortAssessment = metricFailure;
  } else {
    metricState.__stepChangeAssessment = metricFailure;
    metricState.comparedFromTimepoint = context.previousInfo?.record.timepoint || metricState.comparedFromTimepoint || null;
  }

  if (!metricFailure.failed) {
    return;
  }

  const failureTag = context.type === "cohort" ? "群体失效" : "前后突变失效";
  if (!rowAssessment.failureTags.includes(failureTag)) {
    rowAssessment.failureTags.push(failureTag);
  }
  if (!rowAssessment.failedMetricKeys.includes(metricKey)) {
    rowAssessment.failedMetricKeys.push(metricKey);
  }
  rowAssessment.reasons.push(metricFailure.failureReason);
  addRowFailureReason(rowAssessment, {
    type: context.type,
    metricKey,
    fromTimepoint: context.previousInfo?.record.timepoint,
    toTimepoint: context.currentInfo?.record.timepoint,
    score: metricFailure.failureScore,
    summary: metricFailure.failureReason
  });
}

function addRowFailureReason(rowAssessment, reason) {
  const duplicate = rowAssessment.failureReasons.some((candidate) => {
    return (
      candidate.type === reason.type &&
      candidate.metricKey === reason.metricKey &&
      candidate.fromTimepoint === reason.fromTimepoint &&
      candidate.toTimepoint === reason.toTimepoint &&
      candidate.summary === reason.summary
    );
  });
  if (!duplicate) {
    rowAssessment.failureReasons.push(reason);
  }
}

function applyCohortTrendOverrides(byRecordId, deviceGroups) {
  for (const deviceInfos of deviceGroups.values()) {
    const sortedInfos = [...deviceInfos].sort((left, right) => compareTimepointValues(left.record.timepoint, right.record.timepoint));
    for (let index = 1; index < sortedInfos.length; index += 1) {
      const previousInfo = sortedInfos[index - 1];
      const currentInfo = sortedInfos[index];
      const rowAssessment = byRecordId.get(currentInfo.record.id);
      if (!rowAssessment) {
        continue;
      }

      for (const metric of PRIMARY_METRICS) {
        const metricState = rowAssessment.metricStates[metric.key];
        if (!metricState) {
          continue;
        }

        const cohortAssessment = metricState.__cohortAssessment;
        const stepChangeAssessment = metricState.__stepChangeAssessment;
        const previousValue = previousInfo.metricValues[metric.key];
        const currentValue = currentInfo.metricValues[metric.key];
        if (!shouldSuppressCohortFailure(metric.key, previousValue, currentValue, cohortAssessment, stepChangeAssessment)) {
          continue;
        }

        const originalReason = cohortAssessment.failureReason;
        metricState.__cohortAssessment = {
          failureStatus: "normal",
          failureScore: null,
          failureReason: buildCohortTrendOverrideReason(metric.key, previousValue, currentValue, previousInfo.record.timepoint, currentInfo.record.timepoint),
          failed: false
        };
        rowAssessment.failureReasons = rowAssessment.failureReasons.filter((reason) => {
          return !(reason.type === "cohort" && reason.metricKey === metric.key && reason.toTimepoint === currentInfo.record.timepoint);
        });
        rowAssessment.reasons = rowAssessment.reasons.filter((reason) => reason !== originalReason);
      }
    }
  }
}

function shouldSuppressCohortFailure(metricKey, previousValue, currentValue, cohortAssessment, stepChangeAssessment) {
  if (!cohortAssessment?.failed || stepChangeAssessment?.failed) {
    return false;
  }
  if (typeof previousValue !== "number" || !Number.isFinite(previousValue) || typeof currentValue !== "number" || !Number.isFinite(currentValue)) {
    return false;
  }

  if (metricKey === "vth") {
    return currentValue >= previousValue - VTH_COHORT_STABILITY_TOLERANCE;
  }
  if (metricKey === "ron") {
    return currentValue <= previousValue * RON_COHORT_STABILITY_RATIO_TOLERANCE;
  }
  return Math.abs(currentValue) <= Math.abs(previousValue) * CURRENT_COHORT_STABILITY_RATIO_TOLERANCE;
}

function buildCohortTrendOverrideReason(metricKey, previousValue, currentValue, fromTimepoint, toTimepoint) {
  if (metricKey === "vth") {
    if (currentValue >= previousValue) {
      return `虽然 VTH 在 ${toTimepoint} 相对群体偏高，但和 ${fromTimepoint} 相比没有继续异常飙升（${formatFailureValue(previousValue, metricKey)} -> ${formatFailureValue(currentValue, metricKey)}），按前后趋势优先原则，本次不单独记为群体失效。`;
    }
    return `虽然 VTH 在 ${toTimepoint} 相对群体仍偏低，但和 ${fromTimepoint} 相比没有继续塌陷（${formatFailureValue(previousValue, metricKey)} -> ${formatFailureValue(currentValue, metricKey)}），按前后趋势优先原则，本次不单独记为群体失效。`;
  }
  if (metricKey === "ron") {
    return `虽然 RON 在 ${toTimepoint} 相对群体仍偏高，但和 ${fromTimepoint} 相比没有继续恶化（${formatFailureValue(previousValue, metricKey)} -> ${formatFailureValue(currentValue, metricKey)}），按前后趋势优先原则，本次不单独记为群体失效。`;
  }
  return `虽然 ${buildFailureMetricLabel(metricKey)} 在 ${toTimepoint} 相对群体仍偏高，但和 ${fromTimepoint} 相比没有继续恶化（${formatFailureValue(previousValue, metricKey)} -> ${formatFailureValue(currentValue, metricKey)}），按前后趋势优先原则，本次不单独记为群体失效。`;
}

function refreshRowFailureCollections(rowAssessment) {
  const failureTags = [];
  const failedMetricKeys = [];

  for (const reason of rowAssessment.failureReasons) {
    if (reason.type === "cohort" && !failureTags.includes("群体失效")) {
      failureTags.push("群体失效");
    }
    if (reason.type === "step-change" && !failureTags.includes("前后突变失效")) {
      failureTags.push("前后突变失效");
    }
    if (reason.type === "manual" && !failureTags.includes("人工标记失效")) {
      failureTags.push("人工标记失效");
    }
    if (reason.type === "dropout" && !failureTags.includes("退出失效")) {
      failureTags.push("退出失效");
    }
    if (reason.metricKey && !failedMetricKeys.includes(reason.metricKey)) {
      failedMetricKeys.push(reason.metricKey);
    }
  }

  rowAssessment.failureTags = failureTags;
  rowAssessment.failedMetricKeys = failedMetricKeys;
  rowAssessment.reasons = [...new Set(rowAssessment.failureReasons.map((reason) => reason.summary).filter(Boolean))];
}

function applyManualPrecleanOverrides(byRecordId, selectionByRecordId, manualOverrides) {
  for (const [recordId, recordOverride] of Object.entries(manualOverrides || {})) {
    const rowAssessment = byRecordId.get(recordId);
    if (!rowAssessment || !recordOverride?.metrics || typeof recordOverride.metrics !== "object") {
      continue;
    }

    const selectionStatus = selectionByRecordId.get(recordId)?.selectionStatus || "review";
    for (const metric of PRIMARY_METRICS) {
      const override = recordOverride.metrics[metric.key];
      if (!override) {
        continue;
      }

      const metricState = rowAssessment.metricStates[metric.key];
      if (!metricState) {
        continue;
      }

      if (override.decision === "force-failed") {
        const summary = buildManualForceFailureReason(metric.key, selectionStatus, metricState.status);
        metricState.__manualOverride = {
          decision: "force-failed",
          updatedAt: override.updatedAt || null,
          reason: summary
        };
        rowAssessment.failureReasons = rowAssessment.failureReasons.filter((reason) => !(reason.type === "manual" && reason.metricKey === metric.key));
        addRowFailureReason(rowAssessment, {
          type: "manual",
          metricKey: metric.key,
          toTimepoint: null,
          score: null,
          summary
        });
        continue;
      }

      if (override.decision === "clear-failed") {
        metricState.__manualOverride = {
          decision: "clear-failed",
          updatedAt: override.updatedAt || null,
          reason: buildManualClearFailureReason(metricState.__cohortAssessment, metricState.__stepChangeAssessment, selectionStatus, metricState.status)
        };
        rowAssessment.failureReasons = rowAssessment.failureReasons.filter((reason) => {
          return !(reason.metricKey === metric.key && (reason.type === "cohort" || reason.type === "step-change" || reason.type === "manual"));
        });
      }
    }
  }
}

function buildManualForceFailureReason(metricKey, selectionStatus, metricStatus) {
  const label = buildFailureMetricLabel(metricKey);
  if (selectionStatus !== "kept" || metricStatus !== "included") {
    return `已记录 ${label} 的人工失效标签；当前指标未进入统计，后续若进入统计会优先生效。`;
  }
  return `已由人工复核将 ${label} 标记为失效，后续处理按人工失效执行。`;
}

function buildManualClearFailureReason(cohortAssessment, stepChangeAssessment, selectionStatus, metricStatus) {
  if (selectionStatus !== "kept" || metricStatus !== "included") {
    return "已记录人工放行标签；当前指标未进入统计，后续若进入统计会优先生效。";
  }

  const autoMessages = [cohortAssessment, stepChangeAssessment]
    .filter((assessment) => assessment?.failed && assessment.failureReason)
    .map((assessment) => assessment.failureReason);

  if (!autoMessages.length) {
    return "已由人工复核标记为放行，当前不按自动失效处理。";
  }

  return `已由人工复核取消自动失效标签。原自动判定：${[...new Set(autoMessages)].join("；")}`;
}

function addDropoutFailure(rowAssessment, info, remainingTimepoints) {
  if (!rowAssessment.failureTags.includes("退出失效")) {
    rowAssessment.failureTags.push("退出失效");
  }

  const missingLabel = remainingTimepoints.length ? `后续时间点 ${remainingTimepoints.join(" / ")} 未再出现` : "后续时间点未再出现";
  const summary = `${info.record.group || "当前规格"} / OP ${info.record.op || "未写"} 在 ${info.record.timepoint || "当前时间点"} 后 ${missingLabel}，按当前口径记为失效退出。 ${buildDropoutDiagnosticText(rowAssessment)}`;
  rowAssessment.reasons.push(summary);
  addRowFailureReason(rowAssessment, {
    type: "dropout",
    summary,
    toTimepoint: info.record.timepoint || undefined,
    score: null
  });
}

function buildDropoutDiagnosticText(rowAssessment) {
  const diagnostics = rowAssessment.failureReasons.filter((reason) => reason.type === "cohort" || reason.type === "step-change");
  if (!diagnostics.length) {
    return "当前按轨迹退出记为失效，未找到单一指标超阈值，建议人工复核。";
  }

  const labels = diagnostics.map((reason) => {
    if (reason.type === "cohort") {
      return `${buildFailureMetricLabel(reason.metricKey)} 已命中群体失效`;
    }
    return `${buildFailureMetricLabel(reason.metricKey)} 在 ${reason.fromTimepoint || "上一时间点"} -> ${reason.toTimepoint || "当前时间点"} 命中前后突变`;
  });
  return `退出时数值诊断：${labels.join("；")}。`;
}

function finalizePrecleanFailureAssessments(byRecordId, selectionByRecordId) {
  for (const [recordId, assessment] of byRecordId.entries()) {
    const selectionStatus = selectionByRecordId.get(recordId)?.selectionStatus || "review";

    for (const metric of PRIMARY_METRICS) {
      const metricState = assessment.metricStates[metric.key];
      const cohortAssessment = metricState.__cohortAssessment;
      const stepChangeAssessment = metricState.__stepChangeAssessment;
      const manualOverride = metricState.__manualOverride;
      metricState.failureMode = buildMetricFailureMode(cohortAssessment, stepChangeAssessment);
      metricState.failureStatus = buildMetricFailureStatus(metricState, cohortAssessment, stepChangeAssessment, manualOverride, selectionStatus);
      metricState.failureScore = pickMetricFailureScore(cohortAssessment, stepChangeAssessment, metricState.failureStatus);
      metricState.failureReason = buildCombinedMetricFailureReason(metricState, cohortAssessment, stepChangeAssessment, manualOverride, selectionStatus);
      metricState.manualDecision = manualOverride?.decision || "auto";
      metricState.manualReason = manualOverride?.reason || "当前未设置人工复核标签。";
      metricState.manualUpdatedAt = manualOverride?.updatedAt || null;
      delete metricState.__cohortAssessment;
      delete metricState.__stepChangeAssessment;
      delete metricState.__manualOverride;
    }

    if (selectionStatus !== "kept") {
      assessment.failureStatus = "not-assessed";
      assessment.failureReasonSummary = "当前行未进入失效评估。";
      assessment.failureReasons = [];
      delete assessment.reasons;
      continue;
    }

    if (assessment.failureTags.length) {
      assessment.failureStatus = "failed";
      assessment.failureReasonSummary = assessment.reasons.join("；");
      assessment.failureReasons = sortFailureReasons(assessment.failureReasons);
      delete assessment.reasons;
      continue;
    }

    const includedMetricStates = PRIMARY_METRICS.map((metric) => assessment.metricStates[metric.key]).filter((metricState) => metricState.status === "included");
    const hasNormalMetric = includedMetricStates.some((metricState) => metricState.failureStatus === "normal");
    const hasAssessableMetric = includedMetricStates.length > 0;

    if (!hasAssessableMetric || !hasNormalMetric) {
      assessment.failureStatus = "not-assessed";
      assessment.failureReasonSummary = hasAssessableMetric
        ? "当前未命中失效判定，但可比样本不足或缺少上一时间点，失效评估未完全覆盖。"
        : "当前保留行没有可用于失效判断的核心指标。";
      assessment.failureReasons = [];
      delete assessment.reasons;
      continue;
    }

    assessment.failureStatus = "normal";
    assessment.failureReasonSummary = "当前未命中失效判定。";
    assessment.failureReasons = [];
    delete assessment.reasons;
  }
}

function buildMetricFailureMode(cohortAssessment, stepChangeAssessment) {
  const cohortFailed = Boolean(cohortAssessment?.failed);
  const stepChangeFailed = Boolean(stepChangeAssessment?.failed);
  if (cohortFailed && stepChangeFailed) {
    return "cohort+step-change";
  }
  if (cohortFailed) {
    return "cohort";
  }
  if (stepChangeFailed) {
    return "step-change";
  }
  return "none";
}

function buildMetricFailureStatus(metricState, cohortAssessment, stepChangeAssessment, manualOverride, selectionStatus) {
  if (selectionStatus !== "kept" || metricState.status !== "included") {
    return "not-assessed";
  }
  if (manualOverride?.decision === "force-failed") {
    return "failed";
  }
  if (manualOverride?.decision === "clear-failed") {
    return "normal";
  }
  if (cohortAssessment?.failed || stepChangeAssessment?.failed) {
    return "failed";
  }
  if (cohortAssessment?.failureStatus === "normal" || stepChangeAssessment?.failureStatus === "normal") {
    return "normal";
  }
  return "not-assessed";
}

function pickMetricFailureScore(cohortAssessment, stepChangeAssessment, failureStatus) {
  if (failureStatus === "not-assessed") {
    return null;
  }

  const failedScores = [cohortAssessment, stepChangeAssessment]
    .filter((assessment) => assessment?.failed && typeof assessment.failureScore === "number" && Number.isFinite(assessment.failureScore))
    .map((assessment) => assessment.failureScore);
  if (failedScores.length) {
    return Math.max(...failedScores);
  }

  const assessedScores = [stepChangeAssessment, cohortAssessment]
    .filter((assessment) => typeof assessment?.failureScore === "number" && Number.isFinite(assessment.failureScore))
    .map((assessment) => assessment.failureScore);
  return assessedScores[0] ?? null;
}

function buildCombinedMetricFailureReason(metricState, cohortAssessment, stepChangeAssessment, manualOverride, selectionStatus) {
  if (selectionStatus !== "kept") {
    return "当前行未进入失效评估。";
  }
  if (metricState.status === "excluded") {
    return "当前指标已被字段分叉排除，不参与失效判断。";
  }
  if (metricState.status === "missing") {
    return "当前指标没有可统计值，不参与失效判断。";
  }
  if (manualOverride?.decision === "force-failed" || manualOverride?.decision === "clear-failed") {
    return manualOverride.reason;
  }

  const messages = [cohortAssessment?.failureReason, stepChangeAssessment?.failureReason].filter(Boolean);
  if (!messages.length) {
    return "当前指标缺少可比基准，暂不评估失效。";
  }
  return [...new Set(messages)].join("；");
}

function sortFailureReasons(reasons) {
  const order = {
    cohort: 0,
    "step-change": 1,
    manual: 2,
    dropout: 3
  };
  return [...reasons].sort((left, right) => {
    const typeCompare = (order[left.type] ?? 99) - (order[right.type] ?? 99);
    if (typeCompare !== 0) {
      return typeCompare;
    }
    const metricCompare = compareText(left.metricKey || "", right.metricKey || "");
    if (metricCompare !== 0) {
      return metricCompare;
    }
    const fromCompare = compareTimepointValues(left.fromTimepoint || "", right.fromTimepoint || "");
    if (fromCompare !== 0) {
      return fromCompare;
    }
    return compareTimepointValues(left.toTimepoint || "", right.toTimepoint || "");
  });
}

function transformFailureMetricValue(metricKey, value) {
  if (metricKey === "igssF" || metricKey === "igssR" || metricKey === "idss500") {
    return toLogMagnitude(value);
  }
  return value;
}

function buildRobustFailureReason(metricKey, rawMedian, score, failed, threshold, direction = "default") {
  const scoreLabel = formatFailureScore(score);
  if (!failed) {
    if (metricKey === "vth") {
      return "VTH 未出现明显低塌陷或异常飙高。";
    }
    if (metricKey === "ron") {
      return "RON 未超过稳健群体失效阈值。";
    }
    return `${buildFailureMetricLabel(metricKey)} 幅值未超过稳健群体失效阈值。`;
  }

  if (metricKey === "ron") {
    return `RON 明显高于同组中位数 ${formatFailureValue(rawMedian, metricKey)}，稳健分数 ${scoreLabel} >= ${threshold.toFixed(2)}，按群体失效记为失效。`;
  }

  if (metricKey === "vth") {
    if (direction === "high") {
      return `VTH 明显高于同组中位数 ${formatFailureValue(rawMedian, metricKey)}，稳健分数 ${scoreLabel} >= ${threshold.toFixed(2)}，按群体失效记为失效。`;
    }
    return `VTH 明显低于同组中位数 ${formatFailureValue(rawMedian, metricKey)}，稳健分数 ${scoreLabel} >= ${threshold.toFixed(2)}，按群体失效记为失效。`;
  }

  return `${buildFailureMetricLabel(metricKey)} 幅值明显高于同组中位数 ${formatFailureValue(rawMedian, metricKey)}，稳健分数 ${scoreLabel} >= ${threshold.toFixed(2)}，按群体失效记为失效。`;
}

function buildStepChangeRobustFailureReason(metricKey, fromTimepoint, toTimepoint, score, failed) {
  const scoreLabel = formatFailureScore(score);
  if (!failed) {
    if (metricKey === "vth") {
      return `VTH 在 ${fromTimepoint} -> ${toTimepoint} 未出现明显塌陷或异常飙升。`;
    }
    return `${buildFailureMetricLabel(metricKey)} 在 ${fromTimepoint} -> ${toTimepoint} 未超过前后突变阈值。`;
  }

  if (metricKey === "ron") {
    return `RON 在 ${fromTimepoint} -> ${toTimepoint} 出现明显上升，稳健分数 ${scoreLabel} >= ${STEP_CHANGE_Z_THRESHOLD.toFixed(2)}，按前后突变记为失效。`;
  }

  if (metricKey === "vth") {
    return `VTH 在 ${fromTimepoint} -> ${toTimepoint} 出现明显低塌陷，稳健分数 ${scoreLabel} >= ${STEP_CHANGE_Z_THRESHOLD.toFixed(2)}，按前后突变记为失效。`;
  }

  return `${buildFailureMetricLabel(metricKey)} 在 ${fromTimepoint} -> ${toTimepoint} 幅值陡增，稳健分数 ${scoreLabel} >= ${STEP_CHANGE_Z_THRESHOLD.toFixed(2)}，按前后突变记为失效。`;
}

function buildFailureMetricLabel(metricKey) {
  return PRIMARY_METRICS.find((metric) => metric.key === metricKey)?.label || metricKey;
}

function formatFailureValue(value, metricKey) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "-";
  }

  if (metricKey === "ron") {
    return value.toFixed(2);
  }
  if (metricKey === "vth") {
    return value.toFixed(3);
  }
  return Math.abs(value).toExponential(2);
}

function formatFailureScore(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "-";
  }
  return value.toFixed(2);
}
function analyzeDuplicateGroups(recordInfos) {
  const selectionByRecordId = new Map();
  const decisions = [];
  const manualReview = [];

  const duplicateGroups = groupBy(recordInfos.filter((info) => !isMissingOp(info.record.op)), (info) => buildDuplicateGroupKey(info.record));
  for (const groupInfos of duplicateGroups.values()) {
    if (groupInfos.length <= 1) {
      continue;
    }

    const firstRecord = groupInfos[0].record;
    const decisionId = `duplicate-${sanitizeIdPart(buildDuplicateGroupKey(firstRecord))}`;
    const candidateRows = groupInfos.map((info) => buildDuplicateCandidate(info, groupInfos, recordInfos));
    const resolution = resolveDuplicateCandidates(candidateRows, groupInfos);
    const metricKeys = uniqueValues(
      candidateRows.flatMap((candidate) => Object.keys(candidate.metrics).filter((key) => candidate.metrics[key] != null))
    );

    if (resolution.status === "manual-review") {
      for (const info of groupInfos) {
        selectionByRecordId.set(info.record.id, {
          duplicateGroupId: decisionId,
          selectionStatus: "review",
          selectedReason: resolution.reason
        });
      }

      manualReview.push({
        id: `${decisionId}-review`,
        type: resolution.reasonType,
        title: `${firstRecord.group} / ${firstRecord.timepoint} / OP ${firstRecord.op} 复测待人工确认`,
        detail: resolution.reason,
        severity: "warning",
        groups: uniqueValues(groupInfos.map((info) => info.record.group)),
        timepoints: uniqueValues(groupInfos.map((info) => info.record.timepoint), compareTimepointValues),
        metricKeys: metricKeys.length ? metricKeys : PRIMARY_METRICS.map((metric) => metric.key),
        recordIds: groupInfos.map((info) => info.record.id)
      });

      decisions.push({
        id: decisionId,
        label: buildDuplicateDecisionLabel(firstRecord),
        source: firstRecord.source,
        model: firstRecord.model,
        group: firstRecord.group,
        timepoint: firstRecord.timepoint,
        op: firstRecord.op,
        code: firstRecord.code,
        bin: firstRecord.bin,
        metricKeys: metricKeys.length ? metricKeys : PRIMARY_METRICS.map((metric) => metric.key),
        status: "manual-review",
        keptRowId: null,
        discardedRowIds: [],
        selectedReason: resolution.reason,
        candidates: candidateRows.map((candidate) => ({
          ...candidate,
          decision: "review",
          selectedReason: resolution.reason
        }))
      });
      continue;
    }

    const keptRowId = resolution.keptRowId;
    const discardedRowIds = groupInfos
      .map((info) => info.record.id)
      .filter((recordId) => recordId !== keptRowId);

    for (const candidate of candidateRows) {
      const isKept = candidate.rowId === keptRowId;
      selectionByRecordId.set(candidate.rowId, {
        duplicateGroupId: decisionId,
        selectionStatus: isKept ? "kept" : "discarded",
        selectedReason: isKept
          ? resolution.reason
          : `同组复测中未被保留：${buildDiscardReason(candidate, resolution.keptCandidate)}`
      });
    }

    decisions.push({
      id: decisionId,
      label: buildDuplicateDecisionLabel(firstRecord),
      source: firstRecord.source,
      model: firstRecord.model,
      group: firstRecord.group,
      timepoint: firstRecord.timepoint,
      op: firstRecord.op,
      code: firstRecord.code,
      bin: firstRecord.bin,
      metricKeys: metricKeys.length ? metricKeys : PRIMARY_METRICS.map((metric) => metric.key),
      status: "resolved",
      keptRowId,
      discardedRowIds,
      selectedReason: resolution.reason,
      candidates: candidateRows.map((candidate) => ({
        ...candidate,
        decision: candidate.rowId === keptRowId ? "kept" : "discarded",
        selectedReason:
          candidate.rowId === keptRowId
            ? resolution.reason
            : `同组复测中未被保留：${buildDiscardReason(candidate, resolution.keptCandidate)}`
      }))
    });
  }

  return {
    selectionByRecordId,
    decisions: decisions.sort(compareDuplicateDecisions),
    manualReview
  };
}

function buildDuplicateCandidate(info, groupInfos, allRecordInfos) {
  const continuityScore = calculateContinuityScore(info, allRecordInfos);
  const cohortScore = calculateCohortScore(info, groupInfos, allRecordInfos);
  const totalScore =
    continuityScore != null && cohortScore != null
      ? continuityScore * 0.7 + cohortScore * 0.3
      : continuityScore ?? cohortScore ?? null;

  return {
    rowId: info.record.id,
    sourceFileName: info.record.sourceFileName,
    testedAt: info.record.testedAt,
    availableMetricCount: info.availableMetricCount,
    continuityScore,
    cohortScore,
    totalScore,
    testedAtRank: buildTestedAtRank(info.record.testedAt),
    rowOrder: Number(info.record.sourceRowIndex || extractRowIndexFromRecordId(info.record.id)),
    metrics: { ...info.metricValues }
  };
}

function calculateContinuityScore(info, allRecordInfos) {
  const currentHours = extractHourValue(info.record.timepoint);
  if (!Number.isFinite(currentHours)) {
    return null;
  }

  const sameDeviceRecords = allRecordInfos.filter((candidate) => {
    return (
      candidate.record.id !== info.record.id &&
      buildContinuityKey(candidate.record) === buildContinuityKey(info.record) &&
      extractHourValue(candidate.record.timepoint) !== currentHours
    );
  });

  if (!sameDeviceRecords.length) {
    return null;
  }

  const previousHours = Math.max(
    ...sameDeviceRecords
      .map((candidate) => extractHourValue(candidate.record.timepoint))
      .filter((hours) => Number.isFinite(hours) && hours < currentHours),
    Number.NEGATIVE_INFINITY
  );
  const nextHours = Math.min(
    ...sameDeviceRecords
      .map((candidate) => extractHourValue(candidate.record.timepoint))
      .filter((hours) => Number.isFinite(hours) && hours > currentHours),
    Number.POSITIVE_INFINITY
  );

  const references = [];
  if (Number.isFinite(previousHours)) {
    references.push(
      aggregateMetricReference(
        sameDeviceRecords.filter((candidate) => extractHourValue(candidate.record.timepoint) === previousHours)
      )
    );
  }
  if (Number.isFinite(nextHours)) {
    references.push(
      aggregateMetricReference(
        sameDeviceRecords.filter((candidate) => extractHourValue(candidate.record.timepoint) === nextHours)
      )
    );
  }

  const distances = [];
  for (const reference of references) {
    for (const metric of PRIMARY_METRICS) {
      const candidateValue = info.metricValues[metric.key];
      const referenceValue = reference[metric.key];
      if (typeof candidateValue !== "number" || typeof referenceValue !== "number") {
        continue;
      }
      distances.push(calculateMetricDistance(metric.key, candidateValue, referenceValue));
    }
  }

  return distances.length ? average(distances) : null;
}

function calculateCohortScore(info, groupInfos, allRecordInfos) {
  const cohortKey = buildCohortKey(info.record);
  const groupIds = new Set(groupInfos.map((candidate) => candidate.record.id));
  let peers = allRecordInfos.filter((candidate) => {
    return buildCohortKey(candidate.record) === cohortKey && !groupIds.has(candidate.record.id);
  });

  if (!peers.length) {
    peers = groupInfos.filter((candidate) => candidate.record.id !== info.record.id);
  }

  if (!peers.length) {
    return null;
  }

  const reference = aggregateMetricReference(peers);
  const distances = [];
  for (const metric of PRIMARY_METRICS) {
    const candidateValue = info.metricValues[metric.key];
    const referenceValue = reference[metric.key];
    if (typeof candidateValue !== "number" || typeof referenceValue !== "number") {
      continue;
    }
    distances.push(calculateMetricDistance(metric.key, candidateValue, referenceValue));
  }

  return distances.length ? average(distances) : null;
}

function resolveDuplicateCandidates(candidateRows, groupInfos) {
  const finiteCandidates = candidateRows.filter((candidate) => typeof candidate.totalScore === "number");
  if (!finiteCandidates.length) {
    return {
      status: "manual-review",
      reasonType: "duplicate-no-score",
      reason: `${buildDuplicateDecisionLabel(groupInfos[0].record)} 没有可用于评分的核心指标，系统无法自动保留，请人工确认。`
    };
  }

  const minimumScore = Math.min(...finiteCandidates.map((candidate) => candidate.totalScore));
  let contenders = finiteCandidates.filter((candidate) => Math.abs(candidate.totalScore - minimumScore) <= 1e-9);

  if (contenders.length > 1) {
    const maxMetricCount = Math.max(...contenders.map((candidate) => candidate.availableMetricCount));
    contenders = contenders.filter((candidate) => candidate.availableMetricCount === maxMetricCount);
  }

  if (contenders.length > 1) {
    const maxTestedAtRank = Math.max(...contenders.map((candidate) => candidate.testedAtRank));
    contenders = contenders.filter((candidate) => candidate.testedAtRank === maxTestedAtRank);
  }

  if (contenders.length > 1) {
    const maxRowOrder = Math.max(...contenders.map((candidate) => candidate.rowOrder));
    contenders = contenders.filter((candidate) => candidate.rowOrder === maxRowOrder);
  }

  if (contenders.length > 1) {
    return {
      status: "manual-review",
      reasonType: "duplicate-score-tie",
      reason: `${buildDuplicateDecisionLabel(groupInfos[0].record)} 在综合评分、可用指标数、测试时间和原始行顺序上仍然平手，已转人工复核。`
    };
  }

  const keptCandidate = contenders[0];
  return {
    status: "resolved",
    keptRowId: keptCandidate.rowId,
    keptCandidate,
    reason: buildKeptReason(keptCandidate)
  };
}

function buildMissingOpManualReview(recordInfos) {
  return recordInfos
    .filter((info) => isMissingOp(info.record.op))
    .map((info) => ({
      id: `review-missing-op-${sanitizeIdPart(info.record.id)}`,
      type: "missing-op",
      title: `${info.record.group || "未分组"} / ${info.record.timepoint || "时间点未写"} / OP 缺失`,
      detail: `来源文件 ${info.record.sourceFileName} 中有一条记录没有 OP 编号，当前不会参与自动复测保留，请先回到原表补全身份信息。`,
      severity: "warning",
      groups: info.record.group ? [info.record.group] : [],
      timepoints: info.record.timepoint ? [info.record.timepoint] : [],
      metricKeys: PRIMARY_METRICS.map((metric) => metric.key),
      recordIds: [info.record.id]
    }));
}

function buildFieldBranchSignature(variant) {
  return String(variant.conditionText || "条件未写").trim();
}

function serializeFieldBranch(branch) {
  return {
    signature: branch.signature,
    conditionText: branch.conditionText,
    lowerLimit: branch.lowerLimit,
    upperLimit: branch.upperLimit,
    fileCount: branch.fileCount,
    recordCount: branch.recordCount,
    groups: uniqueValues([...branch.groups]),
    timepoints: uniqueValues([...branch.timepoints], compareTimepointValues),
    sourceFileIds: [...branch.sourceFileIds].sort(compareText),
    sourceFileNames: [...branch.sourceFileNames].sort(compareText)
  };
}

function buildFieldBranchDisplayLabel(branch) {
  return branch.conditionText || "条件未写";
}

function buildFieldPolicyReason(rawKey, primaryBranch, excludedBranches) {
  if (!excludedBranches.length) {
    return `${rawKey} 当前没有少数条件分支。`;
  }

  const excludedLabels = excludedBranches.map((branch) => buildFieldBranchDisplayLabel(branch));
  return `${rawKey} 以“${buildFieldBranchDisplayLabel(primaryBranch)}”作为主流条件，少数分支 ${excludedLabels.join(" / ")} 当前只排除对应字段值。`;
}

function buildResolvedFieldConflictExplanation(rawKey, primaryBranch, excludedBranches) {
  const excludedSummary = excludedBranches
    .map((branch) => `${buildFieldBranchDisplayLabel(branch)}（${branch.fileCount} 个文件 / ${branch.recordCount} 条记录）`)
    .join("；");
  return `${rawKey} 已按“文件数最多，若平票再看记录数”的规则认定 ${buildFieldBranchDisplayLabel(primaryBranch)} 为主流条件；其余少数分支 ${excludedSummary} 仅排除对应字段值，不排整条记录。`;
}

function getMetricKeysForRawField(rawKey) {
  return PRIMARY_METRICS.filter((metric) => metric.rawKeys.includes(rawKey)).map((metric) => metric.key);
}

function buildDuplicateGroupKey(record) {
  return [record.source || "", record.model || "", record.group || "", record.code || "", record.bin || "", record.op || "", record.timepoint || ""].join("|");
}

function buildContinuityKey(record) {
  return [record.source || "", record.model || "", record.group || "", record.code || "", record.bin || "", record.op || ""].join("|");
}

function buildFailureTrajectoryKey(record) {
  return [record.source || "", record.model || "", record.group || "", record.op || ""].join("|");
}

function buildCohortKey(record) {
  return [record.source || "", record.model || "", record.group || "", record.timepoint || ""].join("|");
}

function aggregateMetricReference(recordInfos) {
  const reference = {};
  for (const metric of PRIMARY_METRICS) {
    const values = recordInfos
      .map((info) => info.metricValues[metric.key])
      .filter((value) => typeof value === "number" && Number.isFinite(value));
    reference[metric.key] = values.length ? median(values) : null;
  }
  return reference;
}

function calculateMetricDistance(metricKey, candidateValue, referenceValue) {
  if (metricKey === "igssF" || metricKey === "igssR" || metricKey === "idss500") {
    return Math.abs(toLogMagnitude(candidateValue) - toLogMagnitude(referenceValue));
  }

  const denominator = Math.max(Math.abs(referenceValue), 1);
  return Math.abs(candidateValue - referenceValue) / denominator;
}

function toLogMagnitude(value) {
  return Math.log10(Math.max(Math.abs(value), 1e-12));
}

function buildTestedAtRank(testedAt) {
  const digits = String(testedAt || "").match(/\d+/g);
  if (!digits?.length) {
    return 0;
  }
  return Number(digits.map((part) => part.padStart(4, "0")).join(""));
}

function extractRowIndexFromRecordId(recordId) {
  const match = String(recordId || "").match(/-row-(\d+)$/);
  return match ? Number(match[1]) : 0;
}

function buildDuplicateDecisionLabel(record) {
  return [record.group || "未分组", record.timepoint || "时间点未写", `OP ${record.op || "未写"}`].join(" / ");
}

function buildKeptReason(candidate) {
  const reasons = [];
  if (candidate.continuityScore != null) {
    reasons.push("更贴近器件前后时间点");
  }
  if (candidate.cohortScore != null) {
    reasons.push("更接近同组同时间点群体中心");
  }
  if (!reasons.length) {
    reasons.push("当前可用指标更多");
  }
  return `优先保留：${reasons.join("，")}。综合评分 ${formatScore(candidate.totalScore)}。`;
}

function buildDiscardReason(candidate, keptCandidate) {
  const keptScore = formatScore(keptCandidate?.totalScore);
  const currentScore = formatScore(candidate.totalScore);
  return `该条记录综合评分 ${currentScore}，保留记录为 ${keptScore}。`;
}

function formatScore(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "未评分";
  }
  return value.toFixed(4);
}

function compareDuplicateDecisions(left, right) {
  const groupCompare = compareText(left.group, right.group);
  if (groupCompare !== 0) {
    return groupCompare;
  }
  const timeCompare = compareTimepointValues(left.timepoint, right.timepoint);
  if (timeCompare !== 0) {
    return timeCompare;
  }
  return compareText(left.op, right.op);
}

function compareFieldConflictItems(left, right) {
  return compareText(left.key, right.key);
}

function compareSerializedFieldBranches(left, right) {
  if (right.fileCount !== left.fileCount) {
    return right.fileCount - left.fileCount;
  }
  if (right.recordCount !== left.recordCount) {
    return right.recordCount - left.recordCount;
  }
  return compareText(left.conditionText, right.conditionText);
}

function compareManualReviewItems(left, right) {
  const leftGroup = left.groups?.[0] || "";
  const rightGroup = right.groups?.[0] || "";
  const groupCompare = compareText(leftGroup, rightGroup);
  if (groupCompare !== 0) {
    return groupCompare;
  }
  const timeCompare = compareTimepointValues(left.timepoints?.[0] || "", right.timepoints?.[0] || "");
  if (timeCompare !== 0) {
    return timeCompare;
  }
  return compareText(left.title, right.title);
}

function sanitizeIdPart(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function isMissingOp(op) {
  return !String(op || "").trim() || String(op || "").trim() === "未填";
}

function summarizeFailureAssessments(byRecordId) {
  const summary = {
    failureRowCount: 0,
    metricFailureRowCount: 0,
    dropoutFailureRowCount: 0,
    stepChangeFailureRowCount: 0
  };

  for (const assessment of byRecordId.values()) {
    if (assessment.failureStatus !== "failed") {
      continue;
    }
    summary.failureRowCount += 1;
    if (assessment.failedMetricKeys.length) {
      summary.metricFailureRowCount += 1;
    }
    if (assessment.failureTags.includes("退出失效")) {
      summary.dropoutFailureRowCount += 1;
    }
    if (assessment.failureReasons.some((reason) => reason.type === "step-change")) {
      summary.stepChangeFailureRowCount += 1;
    }
  }

  return summary;
}

function countAppliedManualPrecleanOverrides(rows) {
  return rows.reduce((sum, row) => {
    return (
      sum +
      PRIMARY_METRICS.reduce((metricSum, metric) => {
        return metricSum + (row.metricStates?.[metric.key]?.manualDecision && row.metricStates[metric.key].manualDecision !== "auto" ? 1 : 0);
      }, 0)
    );
  }, 0);
}

function median(values) {
  if (!values.length) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[middle - 1] + sorted[middle]) / 2;
  }
  return sorted[middle];
}

function average(values) {
  if (!values.length) {
    return null;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function groupBy(items, selector) {
  const grouped = new Map();
  for (const item of items) {
    const key = selector(item);
    if (!grouped.has(key)) {
      grouped.set(key, []);
    }
    grouped.get(key).push(item);
  }
  return grouped;
}

function normalizeFallbackDataset(fallbackDataset = {}) {
  const files = Array.isArray(fallbackDataset.files) ? fallbackDataset.files : [];
  const records = Array.isArray(fallbackDataset.records) ? fallbackDataset.records : [];
  const cleaning = Array.isArray(fallbackDataset.cleaning) ? fallbackDataset.cleaning : [];
  return {
    files,
    records,
    cleaning,
    overview: {
      totalFiles: files.length,
      totalRecords: records.length,
      groups: uniqueValues(records.map((record) => record.group)),
      timepoints: uniqueValues(records.map((record) => record.timepoint), compareTimepointValues),
      metrics: PRIMARY_METRICS.map((metric) => metric.label)
    },
    metrics: PRIMARY_METRICS.map((metric) => ({
      key: metric.key,
      label: metric.label,
      unit: metric.unit,
      primaryRawKey: metric.primaryRawKey,
      rawKeys: [...metric.rawKeys]
    })),
    rawFieldDefinitions: [],
    preclean: {
      summary: {
        rawRecordCount: 0,
        keptRowCount: 0,
        duplicateGroupCount: 0,
        discardedDuplicateCount: 0,
        fieldLevelExclusionCount: 0,
        manualReviewCount: 0,
        manualOverrideCount: 0,
        failureRowCount: 0,
        metricFailureRowCount: 0,
        dropoutFailureRowCount: 0,
        stepChangeFailureRowCount: 0
      },
      rows: [],
      duplicateDecisions: [],
      fieldConflicts: [],
      manualReview: []
    },
    clusters: {
      byGroup: [],
      byTimepoint: [],
      byGroupTimepoint: [],
      byGroupMetric: []
    }
  };
}

function parseNumeric(value) {
  const text = String(value || "").trim();
  if (!text) {
    return null;
  }
  const normalized = text.replace(/,/g, "");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function pickMetric(rawMetrics, rawKeys) {
  for (const rawKey of rawKeys) {
    const value = rawMetrics[rawKey];
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
  }
  return null;
}

function countFiles(files, records) {
  const fileIds = new Set(records.map((record) => record.sourceFileId));
  return files.filter((file) => fileIds.has(file.id)).length;
}

function uniqueValues(values, sorter = compareText) {
  return [...new Set(values.filter(Boolean))].sort(sorter);
}

function uniqueCompositeValues(records, selector, sorter) {
  return [...new Set(records.map(selector).filter(Boolean))].sort(sorter);
}

function compareRecords(left, right) {
  const groupCompare = compareText(left.group, right.group);
  if (groupCompare !== 0) return groupCompare;
  const timepointCompare = compareTimepointValues(left.timepoint, right.timepoint);
  if (timepointCompare !== 0) return timepointCompare;
  const leftOp = left.op === "未填" ? Number.MAX_SAFE_INTEGER : Number(left.op);
  const rightOp = right.op === "未填" ? Number.MAX_SAFE_INTEGER : Number(right.op);
  return leftOp - rightOp;
}

function compareFieldVariant(left, right) {
  const groupCompare = compareText(left.group, right.group);
  if (groupCompare !== 0) return groupCompare;
  const timepointCompare = compareTimepointValues(left.timepoint, right.timepoint);
  if (timepointCompare !== 0) return timepointCompare;
  return compareText(left.sourceFileName, right.sourceFileName);
}

function compareCompositeValues(left, right) {
  const [leftGroup, leftTimepoint] = String(left).split("|");
  const [rightGroup, rightTimepoint] = String(right).split("|");
  const groupCompare = compareText(leftGroup, rightGroup);
  if (groupCompare !== 0) return groupCompare;
  return compareTimepointValues(leftTimepoint, rightTimepoint);
}

function compareTimepointValues(left, right) {
  return extractHourValue(left) - extractHourValue(right);
}

function compareText(left, right) {
  return String(left).localeCompare(String(right), "zh-CN", { numeric: true });
}

function normalizeText(value) {
  return String(value || "").trim();
}

function extractHourValue(value) {
  const match = String(value || "").match(/(\d+)H/i);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function dedupeLogicalFiles(files) {
  const chosen = new Map();
  for (const file of files) {
    const key = `${file.source || ""}|${normalizeLogicalFileName(file.name)}`;
    const existing = chosen.get(key);
    if (!existing || extractStoredTimestamp(file.storedName) > extractStoredTimestamp(existing.storedName)) {
      chosen.set(key, file);
    }
  }
  return [...chosen.values()];
}

function normalizeLogicalFileName(name) {
  return String(name || "").replace(/\.(xlsx?|csv|tsv)$/i, (match) => match.toLowerCase()).toLowerCase();
}

function extractStoredTimestamp(storedName) {
  const match = String(storedName || "").match(/^(\d+)_/);
  return match ? Number(match[1]) : 0;
}


function summarizeFieldConflict(variants) {
  const changed = [];
  if (new Set(variants.map((variant) => extractConditionToken(variant.conditionText, "VGS"))).size > 1) {
    changed.push("VGS");
  }
  if (new Set(variants.map((variant) => extractConditionToken(variant.conditionText, "VDS"))).size > 1) {
    changed.push("VDS");
  }
  if (new Set(variants.map((variant) => extractConditionToken(variant.conditionText, "IDS"))).size > 1) {
    changed.push("IDS");
  }
  return changed.length ? changed.join("/") : "条件文本";
}

function extractConditionToken(conditionText, key) {
  const match = String(conditionText || "").match(new RegExp(`${key}=([^·]+)`, "i"));
  return match ? match[1].trim() : "";
}





