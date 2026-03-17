export type TopModuleKey = "workbench" | "projects" | "data" | "rules" | "analysis" | "charts" | "reports";
export type UploadSource = "xuzhou" | "maanshan";

export interface ProjectSummary {
  id: string;
  code: string;
  name: string;
  owner: string;
  updatedAt: string;
  summary: string;
  stats: {
    files: number;
    devices: number;
    charts: number;
    findings: number;
  };
  tags: string[];
}

export interface ProjectCreateInput {
  code: string;
  name: string;
  owner: string;
  summary: string;
}

export interface RuleGroup {
  key: string;
  title: string;
  items: string[];
}

export interface WorkbenchPayload {
  quickActions: string[];
  stages: string[];
  projectTabs: string[];
  projects: ProjectSummary[];
  ruleGroups: RuleGroup[];
}

export interface JsonEnvelope<T> {
  ok: boolean;
  data: T;
}

export interface ErrorEnvelope {
  ok: false;
  error?: {
    message?: string;
    requestId?: string;
  };
}

export type LoadableState<T> = {
  status: "idle" | "loading" | "success" | "error";
  data: T | null;
  error: string | null;
};

export interface ProjectNavigationPayload {
  projectId: string;
  tabs: Array<{ key: string; label: string; href: string }>;
  modules: Array<{ key: TopModuleKey; label: string; href: string }>;
}

export interface ProjectDetailPayload {
  project: ProjectSummary & {
    status: string;
    focus: string;
    headline: string;
    laboratory?: string;
    phase?: string;
    quickActions?: string[];
  };
}

export interface ProjectDataFile {
  id: string;
  name: string;
  uploadedAt: string;
  fileType: string;
  group: string;
  timepoint: string;
  parseStatus: string;
  issue: string;
  source?: string;
  validationStatus?: "passed" | "warning" | "error";
  validationSummary?: string;
  storedName?: string;
  size?: number;
}

export interface ProjectDataRecord {
  id: string;
  sourceFileId: string;
  sourceFileName: string;
  source: string;
  model: string;
  group: string;
  timepoint: string;
  voltage: string;
  temperature: string;
  testedAt: string;
  op: string;
  device: string;
  code: string;
  bin: string;
  ron: number | null;
  vth: number | null;
  igssF: number | null;
  igssR: number | null;
  idss500: number | null;
  rawMetrics: Record<string, number | null>;
}

export interface ProjectCleaningItem {
  id: string;
  title: string;
  detail: string;
  severity: "info" | "warning" | "danger";
}

export interface ProjectDataOverview {
  totalFiles: number;
  totalRecords: number;
  groups: string[];
  timepoints: string[];
  metrics: string[];
}

export interface ProjectMetricDefinition {
  key: string;
  label: string;
  unit: string;
  primaryRawKey: string;
  rawKeys: string[];
}

export interface ProjectRawFieldVariant {
  sourceFileId: string;
  sourceFileName: string;
  group: string;
  timepoint: string;
  temperature: string;
  voltage: string;
  conditionText: string;
  lowerLimit: number | null;
  upperLimit: number | null;
}

export interface ProjectRawFieldDefinition {
  key: string;
  unit: string;
  variants: ProjectRawFieldVariant[];
}

export interface ProjectMetricSnapshot {
  key: string;
  label: string;
  unit: string;
  count: number;
  min: number | null;
  max: number | null;
  avg: number | null;
}

export interface ProjectDataCluster {
  id: string;
  title: string;
  description: string;
  recordCount: number;
  fileCount: number;
  filters: {
    group?: string;
    timepoint?: string;
    metric?: string;
  };
  snapshots: ProjectMetricSnapshot[];
}

export interface ProjectPrecleanSummary {
  rawRecordCount: number;
  keptRowCount: number;
  duplicateGroupCount: number;
  discardedDuplicateCount: number;
  fieldLevelExclusionCount: number;
  manualReviewCount: number;
  manualOverrideCount: number;
  failureRowCount: number;
  metricFailureRowCount: number;
  dropoutFailureRowCount: number;
  stepChangeFailureRowCount: number;
}

export type ProjectPrecleanFailureStatus = "normal" | "failed" | "not-assessed";
export type ProjectPrecleanFailureTag = "群体失效" | "前后突变失效" | "退出失效" | "人工标记失效";
export type ProjectPrecleanFailureReasonType = "cohort" | "step-change" | "dropout" | "manual";
export type ProjectPrecleanMetricFailureMode = "none" | "cohort" | "step-change" | "cohort+step-change";
export type ProjectPrecleanManualDecision = "auto" | "force-failed" | "clear-failed";

export interface ProjectPrecleanFailureReason {
  type: ProjectPrecleanFailureReasonType;
  metricKey?: string;
  fromTimepoint?: string;
  toTimepoint?: string;
  score?: number | null;
  summary: string;
}

export interface ProjectPrecleanMetricState {
  metricKey: string;
  label: string;
  unit: string;
  rawKey: string | null;
  rawLabel: string | null;
  status: "included" | "excluded" | "missing";
  value: number | null;
  reason: string;
  failureStatus: ProjectPrecleanFailureStatus;
  failureScore: number | null;
  failureReason: string;
  failureMode: ProjectPrecleanMetricFailureMode;
  comparedFromTimepoint: string | null;
  manualDecision: ProjectPrecleanManualDecision;
  manualReason: string;
  manualUpdatedAt: string | null;
}

export interface ProjectPrecleanRow {
  id: string;
  sourceFileId: string;
  sourceFileName: string;
  source: string;
  model: string;
  group: string;
  timepoint: string;
  voltage: string;
  temperature: string;
  testedAt: string;
  op: string;
  device: string;
  code: string;
  bin: string;
  selectionStatus: "kept" | "discarded" | "review";
  duplicateGroupId: string | null;
  selectedReason: string;
  excludedRawMetricKeys: string[];
  failureStatus: ProjectPrecleanFailureStatus;
  failureTags: ProjectPrecleanFailureTag[];
  failureReasonSummary: string;
  failedMetricKeys: string[];
  failureReasons: ProjectPrecleanFailureReason[];
  ron: number | null;
  vth: number | null;
  igssF: number | null;
  igssR: number | null;
  idss500: number | null;
  metricStates: Record<string, ProjectPrecleanMetricState>;
}

export interface ProjectPrecleanDuplicateCandidate {
  rowId: string;
  sourceFileName: string;
  testedAt: string;
  availableMetricCount: number;
  continuityScore: number | null;
  cohortScore: number | null;
  totalScore: number | null;
  decision: "kept" | "discarded" | "review";
  selectedReason: string;
  metrics: Record<string, number | null>;
}

export interface ProjectPrecleanFieldBranch {
  signature: string;
  conditionText: string;
  lowerLimit: number | null;
  upperLimit: number | null;
  fileCount: number;
  recordCount: number;
  groups: string[];
  timepoints: string[];
  sourceFileIds: string[];
  sourceFileNames: string[];
}

export interface ProjectPrecleanDuplicateDecision {
  id: string;
  label: string;
  source: string;
  model: string;
  group: string;
  timepoint: string;
  op: string;
  code: string;
  bin: string;
  metricKeys: string[];
  status: "resolved" | "manual-review";
  keptRowId: string | null;
  discardedRowIds: string[];
  selectedReason: string;
  candidates: ProjectPrecleanDuplicateCandidate[];
}

export interface ProjectPrecleanFieldConflict {
  key: string;
  metricKeys: string[];
  label: string;
  status: "resolved" | "manual-review";
  differenceLabel: string;
  primaryBranch: ProjectPrecleanFieldBranch | null;
  excludedBranches: ProjectPrecleanFieldBranch[];
  allBranches: ProjectPrecleanFieldBranch[];
  affectedRecordCount: number;
  groups: string[];
  timepoints: string[];
  explanation: string;
}

export interface ProjectPrecleanManualReviewItem {
  id: string;
  type: "missing-op" | "field-conflict-tie" | "duplicate-score-tie" | "duplicate-no-score";
  title: string;
  detail: string;
  severity: "info" | "warning" | "danger";
  groups: string[];
  timepoints: string[];
  metricKeys: string[];
  recordIds: string[];
}

export interface ProjectPrecleanPayload {
  summary: ProjectPrecleanSummary;
  rows: ProjectPrecleanRow[];
  duplicateDecisions: ProjectPrecleanDuplicateDecision[];
  fieldConflicts: ProjectPrecleanFieldConflict[];
  manualReview: ProjectPrecleanManualReviewItem[];
}

export interface ProjectDataPayload {
  files: ProjectDataFile[];
  records: ProjectDataRecord[];
  cleaning: ProjectCleaningItem[];
  overview: ProjectDataOverview;
  metrics: ProjectMetricDefinition[];
  rawFieldDefinitions: ProjectRawFieldDefinition[];
  preclean: ProjectPrecleanPayload;
  clusters: {
    byGroup: ProjectDataCluster[];
    byTimepoint: ProjectDataCluster[];
    byGroupTimepoint: ProjectDataCluster[];
    byGroupMetric: ProjectDataCluster[];
  };
}

export interface ProjectProcessingStatus {
  id: string;
  projectId: string;
  status: "idle" | "running" | "completed" | "error";
  progress: number;
  label: string;
  detail: string;
  updatedAt: string;
}

export interface ProjectUploadPayload {
  source: UploadSource;
  sourceLabel: string;
  files: ProjectDataFile[];
  summary: {
    total: number;
    passed: number;
    flagged: number;
  };
  job?: ProjectProcessingStatus;
}

export interface ProjectAnalysisFilter {
  key: string;
  label: string;
  options: string[];
  selected: string;
}

export interface ProjectAnalysisInsight {
  id: string;
  title: string;
  summary: string;
}

export interface ProjectAnalysisPrompt {
  id: string;
  text: string;
}

export interface ProjectAnalysisPayload {
  filters: ProjectAnalysisFilter[];
  insights: ProjectAnalysisInsight[];
  prompts: ProjectAnalysisPrompt[];
}

export interface AnalysisSelectionState {
  group: string;
  timepoint: string;
  subset: string;
  metric: string;
}

export interface AnalysisChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChartTemplateGroup {
  key: string;
  title: string;
  templates: string[];
}

export type ProjectCurveType = "gate-current" | "transfer" | "output";
export type ProjectChartSection = "curve" | "static";

export interface ProjectCurveImportFile {
  id: string;
  batchId: string;
  name: string;
  uploadedAt: string;
  fileType: string;
  source: string;
  curveType: ProjectCurveType;
  curveTypeLabel: string;
  group: string;
  timepoint: string;
  temperature: string;
  voltage: string;
  deviceKey: string;
  deviceLabel: string;
  outputGroupKey: string | null;
  sweepLabel: string | null;
  parseStatus: string;
  issue: string;
  validationStatus: "passed" | "warning" | "error";
  validationSummary: string;
  pointCount: number;
  columns: string[];
  storedName: string;
  size: number;
}

export interface ProjectCurveImportBatch {
  id: string;
  source: UploadSource;
  sourceLabel: string;
  curveType: ProjectCurveType;
  curveTypeLabel: string;
  group: string;
  timepoint: string;
  temperature: string;
  voltage: string;
  uploadedAt: string;
  fileCount: number;
  summary: {
    total: number;
    passed: number;
    flagged: number;
  };
  files: ProjectCurveImportFile[];
}

export interface ProjectCurveImportPayload {
  source: UploadSource;
  sourceLabel: string;
  curveType: ProjectCurveType;
  curveTypeLabel: string;
  batch: ProjectCurveImportBatch;
  summary: {
    total: number;
    passed: number;
    flagged: number;
  };
}

export interface ProjectChartMetricOption {
  key: string;
  label: string;
  unit: string;
}

export interface ProjectChartTemplate {
  id: string;
  section: ProjectChartSection;
  title: string;
  description: string;
  curveType: ProjectCurveType | "all" | null;
  metricRequired: boolean;
  targetRequired: boolean;
}

export interface ProjectChartFigure {
  id: string;
  templateId: string;
  section: ProjectChartSection;
  title: string;
  subtitle: string;
  requestSummary: string;
  createdAt: string;
  warnings: string[];
  pngUrl: string;
  svgUrl: string;
}

export interface ProjectChartsFilters {
  groups: string[];
  timepoints: string[];
  metrics: ProjectChartMetricOption[];
}

export interface ProjectChartsDependencies {
  available: boolean;
  detail: string;
  missing: string[];
}

export interface ReportOption {
  id: string;
  title: string;
  description: string;
}

export interface ProjectChartsPayload {
  curveBatches: ProjectCurveImportBatch[];
  templates: ProjectChartTemplate[];
  recentFigures: ProjectChartFigure[];
  renderedFigureId?: string | null;
  filters: ProjectChartsFilters;
  dependencies: ProjectChartsDependencies;
}

export interface ProjectReportsPayload {
  options: ReportOption[];
  previewTitle: string;
  previewSummary: string;
}

export interface AppRouteContext {
  currentProjectId: string | null;
  currentTab: string | null;
}



