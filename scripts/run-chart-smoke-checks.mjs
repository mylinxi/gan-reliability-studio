import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { buildProjectDataPayload, updateProjectPrecleanOverride } from "../server/project-data.js";
import {
  buildProjectChartsPayload,
  invalidateProjectChartCache,
  renderProjectChart,
  saveProjectCurveImportBatch,
  saveProjectUploadBatch
} from "../server/uploads.js";

const projectRoot = process.cwd();
const projectId = "project-chart-smoke-autotest";
const projectCode = "#357";

await cleanup();
await seedStaticFixtures();

let projectData = await buildProjectDataPayload({
  projectId,
  projectCode,
  projectRoot,
  fallbackDataset: {}
});

const failureRow = findRow(projectData, { group: "Z9", timepoint: "4H", op: "3" });
assert.equal(failureRow.metricStates.ron.failureStatus, "failed", "Z9 / 4H / OP3 的 RON 应先命中失效，便于验证人工复核覆盖。");

await seedCurveFixtures();
await invalidateProjectChartCache({ projectId, projectRoot });

let chartsPayload = await buildProjectChartsPayload({
  projectId,
  projectRoot,
  projectData
});

assert.equal(chartsPayload.curveBatches.length, 3, "应识别三类曲线批次。");
assert(chartsPayload.curveBatches.some((batch) => batch.curveType === "output" && batch.fileCount === 3), "输出特性批次应包含 3 个文件。");

const gateFigure = await renderProjectChart({
  projectId,
  projectRoot,
  projectData,
  request: {
    templateId: "curve-gate-current-device",
    group: "Z9",
    timepoints: ["0H"],
    curveType: "gate-current",
    target: "Z9-1"
  }
});
await assertFigureAssets(gateFigure.id);
const gateSpec = await readFigureSpec(gateFigure.id);
assert.equal(gateSpec.series.length, 2, "重复扫点的栅电流 CSV 应按扫点重置自动拆成多条曲线。");
assert(gateSpec.warnings.some((warning) => warning.includes("自动拆段绘制")), "拆段后的曲线图应提示已自动拆段。");

const transferFigure = await renderProjectChart({
  projectId,
  projectRoot,
  projectData,
  request: {
    templateId: "curve-transfer-device",
    group: "Z9",
    timepoints: ["0H"],
    curveType: "transfer",
    target: "Z9-1"
  }
});
await assertFigureAssets(transferFigure.id);
const transferSpec = await readFigureSpec(transferFigure.id);
assert.equal(transferSpec.series.length, 2, "重复扫点的转移特性 CSV 应按扫点重置自动拆成多条曲线。");
assert(transferSpec.series.every((series) => Array.isArray(series.y2)), "转移特性拆段后应继续保留 Ig 副轴数据。");

const outputFigure = await renderProjectChart({
  projectId,
  projectRoot,
  projectData,
  request: {
    templateId: "curve-output-device",
    group: "Z9",
    timepoints: ["0H"],
    curveType: "output",
    target: "Z9-1"
  }
});
await assertFigureAssets(outputFigure.id);

await assert.rejects(
  () =>
    renderProjectChart({
      projectId,
      projectRoot,
      projectData,
      request: {
        templateId: "curve-transfer-device",
        group: "Z9",
        timepoints: ["0H"],
        curveType: "transfer",
        target: "Z9-999"
      }
    }),
  /当前选择的器件不在筛选范围内/
);

const survivalFigure = await renderProjectChart({
  projectId,
  projectRoot,
  projectData,
  request: {
    templateId: "static-survival",
    group: "Z9",
    timepoints: ["0H", "4H", "48H"],
    metric: "ron",
    showFailedTraces: true,
    includeFailedInAggregates: false
  }
});
await assertFigureAssets(survivalFigure.id);

await assert.rejects(
  () =>
    renderProjectChart({
      projectId,
      projectRoot,
      projectData,
      request: {
        templateId: "static-trend",
        group: "Z9",
        timepoints: ["0H", "4H", "48H"],
        metric: "invalid-metric",
        showFailedTraces: true,
        includeFailedInAggregates: false
      }
    }),
  /当前模板需要先选择有效指标/
);

const trendBeforeOverride = await renderProjectChart({
  projectId,
  projectRoot,
  projectData,
  request: {
    templateId: "static-trend",
    group: "Z9",
    timepoints: ["0H", "4H", "48H"],
    metric: "ron",
    showFailedTraces: true,
    includeFailedInAggregates: false
  }
});
await assertFigureAssets(trendBeforeOverride.id);
const beforeSpec = await readFigureSpec(trendBeforeOverride.id);

await updateProjectPrecleanOverride({
  projectId,
  projectRoot,
  recordId: failureRow.id,
  metricKey: "ron",
  decision: "clear-failed"
});
projectData = await buildProjectDataPayload({
  projectId,
  projectCode,
  projectRoot,
  fallbackDataset: {}
});
await invalidateProjectChartCache({ projectId, projectRoot });

const trendAfterOverride = await renderProjectChart({
  projectId,
  projectRoot,
  projectData,
  request: {
    templateId: "static-trend",
    group: "Z9",
    timepoints: ["0H", "4H", "48H"],
    metric: "ron",
    showFailedTraces: true,
    includeFailedInAggregates: false
  }
});
await assertFigureAssets(trendAfterOverride.id);
const afterSpec = await readFigureSpec(trendAfterOverride.id);

assert(
  Number(afterSpec.values2?.[1]) > Number(beforeSpec.values2?.[1]),
  "人工放行后，静态趋势图在 4H 的聚合均值应随之变化。"
);

const distributionAfterOverride = await renderProjectChart({
  projectId,
  projectRoot,
  projectData,
  request: {
    templateId: "static-distribution",
    group: "Z9",
    timepoints: ["0H", "4H", "48H"],
    metric: "ron",
    showFailedTraces: true,
    includeFailedInAggregates: false
  }
});
await assertFigureAssets(distributionAfterOverride.id);

chartsPayload = await buildProjectChartsPayload({
  projectId,
  projectRoot,
  projectData
});
assert(chartsPayload.recentFigures.length >= 2, "近期图清单应包含缓存失效后重新生成的图。");

console.log("Charts smoke OK");
console.log(
  JSON.stringify(
    {
      curveBatches: chartsPayload.curveBatches.length,
      recentFigures: chartsPayload.recentFigures.length,
      pythonDetail: chartsPayload.dependencies.detail
    },
    null,
    2
  )
);

async function cleanup() {
  await fs.rm(path.join(projectRoot, "uploads", projectId), { recursive: true, force: true });
  await fs.rm(path.join(projectRoot, "output", "project-charts", projectId), { recursive: true, force: true });
  await fs.rm(path.join(projectRoot, "data", "preclean-overrides", `${projectId}.json`), { force: true });
  await fs.rm(path.join(projectRoot, "data", "project-curves", `${projectId}.json`), { force: true });
}

async function seedStaticFixtures() {
  const fixtures = [
    {
      filename: "357_Z9_0H_560V_150_FT.XLS",
      content: buildFixtureContent({
        idssCondition: "VDS=100V·VGS=0V",
        rows: [
          row("2026/02/09 09:00", "1", "D1", "Z9", "A", 4.1, 2.2, 1e-7, -1e-7, 2e-7),
          row("2026/02/09 09:04", "2", "D2", "Z9", "A", 4.2, 2.22, 1.1e-7, -1.1e-7, 2.1e-7),
          row("2026/02/09 09:08", "3", "D3", "Z9", "A", 4.05, 2.18, 1.2e-7, -1.0e-7, 2.2e-7),
          row("2026/02/09 09:12", "4", "D4", "Z9", "A", 4.15, 2.21, 1.0e-7, -1.0e-7, 2.0e-7),
          row("2026/02/09 09:16", "5", "D5", "Z9", "A", 4.25, 2.19, 1.2e-7, -1.2e-7, 2.3e-7),
          row("2026/02/09 09:20", "6", "D6", "Z9", "A", 4.18, 2.24, 1.1e-7, -1.1e-7, 2.0e-7)
        ]
      })
    },
    {
      filename: "357_Z9_4H_560V_150_FT.XLS",
      content: buildFixtureContent({
        idssCondition: "VDS=100V·VGS=0V",
        rows: [
          row("2026/02/09 13:00", "1", "D1", "Z9", "A", 4.2, 2.21, 1.2e-7, -1.0e-7, 2.1e-7),
          row("2026/02/09 13:04", "2", "D2", "Z9", "A", 4.3, 2.23, 1.3e-7, -1.2e-7, 2.1e-7),
          row("2026/02/09 13:08", "3", "D3", "Z9", "A", 14.5, 2.16, 1.2e-7, -1.0e-7, 2.2e-7),
          row("2026/02/09 13:12", "4", "D4", "Z9", "A", 4.0, 2.18, 1.1e-7, -1.1e-7, 2.0e-7),
          row("2026/02/09 13:16", "5", "D5", "Z9", "A", 4.2, 2.2, 1e-4, -1.3e-7, 2.4e-7),
          row("2026/02/09 13:20", "6", "D6", "Z9", "A", 4.18, 2.22, 1.0e-7, -1.0e-7, 2.1e-7)
        ]
      })
    },
    {
      filename: "357_Z9_48H_560V_150_FT.XLS",
      content: buildFixtureContent({
        idssCondition: "VDS=100V·VGS=0V",
        rows: [
          row("2026/02/11 09:00", "1", "D1", "Z9", "A", 4.22, 2.2, 1.2e-7, -1.1e-7, 2.1e-7),
          row("2026/02/11 09:04", "2", "D2", "Z9", "A", 4.28, 2.21, 1.4e-7, -1.2e-7, 2.1e-7),
          row("2026/02/11 09:08", "4", "D4", "Z9", "A", 4.02, 2.17, 1.0e-7, -1.0e-7, 2.0e-7),
          row("2026/02/11 09:12", "6", "D6", "Z9", "A", 4.16, 2.22, 1.1e-7, -1.0e-7, 2.1e-7)
        ]
      })
    }
  ];

  await saveProjectUploadBatch({
    projectId,
    projectCode,
    projectRoot,
    source: "xuzhou",
    files: fixtures.map((fixture) => ({
      filename: fixture.filename,
      contentType: "application/vnd.ms-excel",
      data: Buffer.from(fixture.content, "utf8")
    }))
  });
}

async function seedCurveFixtures() {
  await saveProjectCurveImportBatch({
    projectId,
    projectRoot,
    source: "xuzhou",
    curveType: "gate-current",
    group: "Z9",
    timepoint: "0H",
    temperature: "150",
    voltage: "560",
    files: [
      csvFixture("Z9_1_gate.csv", "Vgs,Ig\n-5,1e-9\n0,5e-9\n5,2e-8\n10,6e-8\n15,1.5e-7\n-5,1.5e-9\n0,7e-9\n5,3e-8\n10,8e-8\n15,2.2e-7\n"),
      csvFixture("Z9_2_gate.csv", "Vgs,Ig\n-5,2e-9\n0,6e-9\n5,2.5e-8\n10,7e-8\n15,1.9e-7\n")
    ]
  });

  await saveProjectCurveImportBatch({
    projectId,
    projectRoot,
    source: "xuzhou",
    curveType: "transfer",
    group: "Z9",
    timepoint: "0H",
    temperature: "150",
    voltage: "560",
    files: [
      csvFixture("Z9_1_transfer.csv", "Vgs,Id,Ig\n0,1e-7,2e-9\n1,2e-5,3e-9\n2,1e-3,5e-9\n3,0.08,8e-9\n4,0.42,2e-8\n0,1.1e-7,2.2e-9\n1,1.8e-5,3.4e-9\n2,8.5e-4,5.4e-9\n3,0.074,8.4e-9\n4,0.39,2.1e-8\n"),
      csvFixture("Z9_2_transfer.csv", "Vgs,Id,Ig\n0,1e-7,2.5e-9\n1,1.5e-5,3.1e-9\n2,9e-4,5.2e-9\n3,0.074,8.5e-9\n4,0.39,2.1e-8\n")
    ]
  });

  await saveProjectCurveImportBatch({
    projectId,
    projectRoot,
    source: "xuzhou",
    curveType: "output",
    group: "Z9",
    timepoint: "0H",
    temperature: "150",
    voltage: "560",
    files: [
      csvFixture("Z9_1_1.csv", "Vds,Ig,Id\n0,1e-9,0\n5,1e-9,0.04\n10,1e-9,0.11\n15,1e-9,0.18\n"),
      csvFixture("Z9_1_2.csv", "Vds,Ig,Id\n0,1e-9,0\n5,1e-9,0.06\n10,1e-9,0.15\n15,1e-9,0.24\n"),
      csvFixture("Z9_1_4.csv", "Vds,Ig,Id\n0,1e-9,0\n5,1e-9,0.09\n10,1e-9,0.21\n15,1e-9,0.32\n")
    ]
  });
}

function csvFixture(filename, content) {
  return {
    filename,
    contentType: "text/csv",
    data: Buffer.from(content, "utf8")
  };
}

async function assertFigureAssets(figureId) {
  const figureRoot = path.join(projectRoot, "output", "project-charts", projectId, figureId);
  await fs.access(path.join(figureRoot, "figure.png"));
  await fs.access(path.join(figureRoot, "figure.svg"));
  await fs.access(path.join(figureRoot, "manifest.json"));
  await fs.access(path.join(figureRoot, "spec.json"));
}

async function readFigureSpec(figureId) {
  const specPath = path.join(projectRoot, "output", "project-charts", projectId, figureId, "spec.json");
  const raw = await fs.readFile(specPath, "utf8");
  return JSON.parse(raw);
}

function buildFixtureContent({ idssCondition, rows }) {
  const columns = ["RON1", "VTHA1", "IGSSF1", "IGSSR1", "IDSSD_ID1"];
  const conditions = ["VGS=10V·IDS=20A", "IDS=1mA", "VGS=20V·VDS=0V", "VGS=-20V·VDS=0V", idssCondition];
  const units = ["mohm", "V", "A", "A", "A"];
  const lowers = ["0", "0", "0", "0", "0"];
  const uppers = ["999", "999", "999", "999", "999"];
  const lines = [
    ["TEST ITEMS", "", "", "", "", ...columns].join("\t"),
    ["TEST CONDITIONS", "", "", "", "", ...conditions].join("\t"),
    ["LOWER LIMIT", "", "", "", "", ...lowers].join("\t"),
    ["UPPER LIMIT", "", "", "", "", ...uppers].join("\t"),
    ["TIME", "OP", "DEVICE", "CODE", "BIN", ...units].join("\t"),
    ...rows.map((item) =>
      [
        item.testedAt,
        item.op,
        item.device,
        item.code,
        item.bin,
        formatNumber(item.ron),
        formatNumber(item.vth),
        formatNumber(item.igssF),
        formatNumber(item.igssR),
        formatNumber(item.idss500)
      ].join("\t")
    )
  ];

  return lines.join("\n");
}

function row(testedAt, op, device, code, bin, ron, vth, igssF, igssR, idss500) {
  return { testedAt, op, device, code, bin, ron, vth, igssF, igssR, idss500 };
}

function formatNumber(value) {
  if (Math.abs(value) >= 1000 || (Math.abs(value) > 0 && Math.abs(value) < 0.01)) {
    return value.toExponential(3).replace("+", "");
  }
  return String(value);
}

function findRow(payload, filters) {
  const row = payload.preclean.rows.find((candidate) => {
    return Object.entries(filters).every(([key, value]) => candidate[key] === value);
  });
  assert(row, `找不到行：${JSON.stringify(filters)}`);
  return row;
}
