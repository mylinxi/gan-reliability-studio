import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { buildProjectDataPayload, updateProjectPrecleanOverride } from "../server/project-data.js";
import { saveProjectUploadBatch } from "../server/uploads.js";

const projectRoot = process.cwd();
const fixtureRoot = path.join(projectRoot, "output", "preclean-extreme-fixtures");
const projectId = "project-preclean-extreme-autotest";
const projectCode = "#357";

const FIXTURES = [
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
        row("2026/02/09 09:20", "6", "D6", "Z9", "A", 4.18, 2.24, 1.1e-7, -1.1e-7, 2.0e-7),
        row("2026/02/09 10:53", "3", "D3B", "Z9", "A", 9.8, 2.17, 1.1e-7, -1.0e-7, 2.2e-7)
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
        row("2026/02/09 13:12", "4", "D4", "Z9", "A", 4.0, 0.5, 1.1e-7, -1.1e-7, 2.0e-7),
        row("2026/02/09 13:16", "5", "D5", "Z9", "A", 4.2, 2.2, 1e-4, -1.3e-7, 2.4e-7),
        row("2026/02/09 13:20", "6", "D6", "Z9", "A", 4.18, 7.1, 1.0e-7, -1.0e-7, 2.1e-7)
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
        row("2026/02/11 09:08", "3", "D3", "Z9", "A", 15.2, 2.12, 1.2e-7, -1.0e-7, 2.2e-7),
        row("2026/02/11 09:12", "4", "D4", "Z9", "A", 4.02, 0.42, 1.0e-7, -1.0e-7, 2.0e-7)
      ]
    })
  },
  {
    filename: "357_Z9_4H_560V_150_CONFLICT.XLS",
    content: buildFixtureContent({
      idssCondition: "VDS=200V·VGS=0V",
      rows: [row("2026/02/09 13:32", "7", "D7", "Z9", "A", 4.16, 2.18, 1.2e-7, -1.1e-7, 2.2e-7)]
    })
  },
  {
    filename: "357_Z8_0H_560V_150_FT.XLS",
    content: buildFixtureContent({
      idssCondition: "VDS=100V·VGS=0V",
      rows: [
        row("2026/02/09 09:00", "1", "E1", "Z8", "A", 4.2, 2.2, 1e-7, -1e-7, 2e-7),
        row("2026/02/09 09:05", "2", "E2", "Z8", "A", 4.1, 2.2, 1.1e-7, -1.0e-7, 2.1e-7),
        row("2026/02/09 09:10", "3", "E3", "Z8", "A", 4.15, 2.18, 1.2e-7, -1.1e-7, 2.0e-7),
        row("2026/02/09 09:15", "4", "E4", "Z8", "A", 4.18, 2.22, 1.1e-7, -1.1e-7, 2.2e-7)
      ]
    })
  },
  {
    filename: "357_Z8_4H_560V_150_FT.XLS",
    content: buildFixtureContent({
      idssCondition: "VDS=100V·VGS=0V",
      rows: [
        row("2026/02/09 13:00", "1", "E1", "Z8", "A", 4.22, 2.19, 1.1e-7, -1.0e-7, 2.1e-7),
        row("2026/02/09 13:05", "2", "E2", "Z8", "A", 4.16, 2.2, 1e-3, -1.0e-7, 2.2e-7),
        row("2026/02/09 13:10", "3", "E3", "Z8", "A", 4.18, 2.17, 1.2e-7, -1.1e-7, 2.1e-7),
        row("2026/02/09 13:15", "4", "E4", "Z8", "A", 4.2, 2.23, 1.1e-7, -1.0e-7, 2.0e-7)
      ]
    })
  }
];

await fs.rm(path.join(projectRoot, "uploads", projectId), { recursive: true, force: true });
await fs.rm(path.join(projectRoot, "data", "preclean-overrides", `${projectId}.json`), { force: true });
await fs.rm(fixtureRoot, { recursive: true, force: true });
await fs.mkdir(fixtureRoot, { recursive: true });

for (const fixture of FIXTURES) {
  await fs.writeFile(path.join(fixtureRoot, fixture.filename), fixture.content, "utf8");
}

await saveProjectUploadBatch({
  projectId,
  projectCode,
  projectRoot,
  source: "xuzhou",
  files: FIXTURES.map((fixture) => ({
    filename: fixture.filename,
    contentType: "application/vnd.ms-excel",
    data: Buffer.from(fixture.content, "utf8")
  }))
});

const payload = await buildProjectDataPayload({
  projectId,
  projectCode,
  projectRoot,
  fallbackDataset: {}
});

const duplicateDecision = payload.preclean.duplicateDecisions.find((decision) => decision.group === "Z9" && decision.timepoint === "0H" && decision.op === "3");
assert(duplicateDecision, "应识别 Z9 / 0H / OP3 的复测组。");
assert.equal(duplicateDecision.status, "resolved");
assert.equal(duplicateDecision.candidates.length, 2);

const keptDuplicateRow = payload.preclean.rows.find((row) => row.id === duplicateDecision.keptRowId);
assert(keptDuplicateRow, "应能找到被保留的复测行。");
assert(Math.abs((keptDuplicateRow.ron || 0) - 4.05) < 0.001, "复测保留应选接近群体中心的那条 RON。");

const ronStepChangeRow = findRow(payload, { group: "Z9", timepoint: "4H", op: "3" });
assert.equal(ronStepChangeRow.metricStates.ron.failureStatus, "failed", "Z9 OP3 的 RON 应命中前后突变失效。");
assert(ronStepChangeRow.failureReasons.some((reason) => reason.type === "step-change" && reason.metricKey === "ron"));

const vthCollapseRow = findRow(payload, { group: "Z9", timepoint: "4H", op: "4" });
assert.equal(vthCollapseRow.metricStates.vth.failureStatus, "failed", "Z9 OP4 的 VTH 低塌陷应命中失效。");

const vthHighSpikeRow = findRow(payload, { group: "Z9", timepoint: "4H", op: "6" });
assert.equal(vthHighSpikeRow.metricStates.vth.failureStatus, "failed", "Z9 OP6 的 VTH 极端飙高应命中失效。");
assert(vthHighSpikeRow.failureReasons.some((reason) => reason.metricKey === "vth"), "VTH 极端飙高应留下对应失效原因。");

const igssFailureRow = findRow(payload, { group: "Z9", timepoint: "4H", op: "5" });
assert.equal(igssFailureRow.metricStates.igssF.failureStatus, "failed", "Z9 OP5 的 IGSSF 应命中群体失效。");
assert(igssFailureRow.failureTags.includes("退出失效"), "Z9 OP5 因 48H 消失应同时命中退出失效。");

const conflict = payload.preclean.fieldConflicts.find((item) => item.key === "IDSSD_ID1");
assert(conflict, "应识别 IDSSD_ID1 的参数分叉。");
assert(conflict.excludedBranches.some((branch) => branch.conditionText.includes("VDS=200V")), "应排除 200V 的少数分支。");

const lowSampleRow = findRow(payload, { group: "Z8", timepoint: "4H", op: "2" });
assert.notEqual(lowSampleRow.metricStates.igssF.failureStatus, "failed", "Z8 只有 4 个样本时，极端 IGSSF 不应被自动判失效。");

await updateProjectPrecleanOverride({
  projectId,
  projectRoot,
  recordId: ronStepChangeRow.id,
  metricKey: "ron",
  decision: "clear-failed"
});
const manualPayload = await buildProjectDataPayload({
  projectId,
  projectCode,
  projectRoot,
  fallbackDataset: {}
});
const manuallyClearedRow = findRow(manualPayload, { group: "Z9", timepoint: "4H", op: "3" });
assert.equal(manuallyClearedRow.metricStates.ron.manualDecision, "clear-failed", "人工放行应写回到清洗结果。");
assert.equal(manuallyClearedRow.metricStates.ron.failureStatus, "normal", "人工放行后该指标应回到正常。");

await updateProjectPrecleanOverride({
  projectId,
  projectRoot,
  recordId: ronStepChangeRow.id,
  metricKey: "ron",
  decision: "reset"
});

console.log("Extremes OK");
console.log(JSON.stringify(
  {
    fixtureRoot,
    duplicateGroups: payload.preclean.duplicateDecisions.length,
    fieldConflicts: payload.preclean.fieldConflicts.length,
    failureRows: payload.preclean.summary.failureRowCount,
    stepChangeRows: payload.preclean.summary.stepChangeFailureRowCount,
    manualOverrideCountAfterCheck: manualPayload.preclean.summary.manualOverrideCount
  },
  null,
  2
));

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
  if (Math.abs(value) >= 1000 || Math.abs(value) < 0.01) {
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
