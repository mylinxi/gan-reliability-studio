import { type MouseEvent, useEffect, useMemo, useState } from "react";
import { LoadState } from "../../../components/feedback/LoadState";
import { requestJson } from "../../../lib/api";
import type {
  LoadableState,
  ProjectChartSection,
  ProjectChartTemplate,
  ProjectChartsPayload,
  ProjectCurveImportBatch,
  ProjectCurveImportFile,
  ProjectCurveType
} from "../../../lib/types";

interface ChartsWorkbenchPanelProps {
  projectId: string;
  state: LoadableState<ProjectChartsPayload>;
  data: ProjectChartsPayload | null;
  onChartsReload: () => Promise<void>;
  onChartsChange: (nextData: ProjectChartsPayload) => void;
}

type RenderRequest = {
  templateId: string;
  group: string;
  timepoints: string[];
  metric: string;
  curveType: ProjectCurveType;
  target: string;
  includeFailedInAggregates: boolean;
  showFailedTraces: boolean;
};

const SECTION_OPTIONS: Array<{ key: ProjectChartSection; label: string; description: string }> = [
  { key: "curve", label: "曲线图", description: "调用导入的栅电流、转移和输出特性曲线。" },
  { key: "static", label: "静态测试图", description: "基于当前初步清洗和人工复核结果生成统计图。" }
];

const CURVE_TYPE_OPTIONS: Array<{ key: ProjectCurveType; label: string }> = [
  { key: "gate-current", label: "栅电流" },
  { key: "transfer", label: "转移曲线" },
  { key: "output", label: "输出特性" }
];

const DEFAULT_CURVE_TEMPLATE_BY_TYPE: Record<ProjectCurveType, string> = {
  "gate-current": "curve-gate-current-device",
  transfer: "curve-transfer-device",
  output: "curve-output-device"
};

type PreviewState =
  | { kind: "current" }
  | { kind: "empty"; title: string; description: string }
  | { kind: "unavailable"; title: string; description: string }
  | { kind: "error"; title: string; description: string }
  | { kind: "history"; title: string; description: string };

export function ChartsWorkbenchPanel({ projectId, state, data, onChartsReload, onChartsChange }: ChartsWorkbenchPanelProps) {
  const [section, setSection] = useState<ProjectChartSection>("curve");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [selectedGroup, setSelectedGroup] = useState("");
  const [selectedTimepoints, setSelectedTimepoints] = useState<string[]>([]);
  const [selectedMetric, setSelectedMetric] = useState("");
  const [selectedCurveType, setSelectedCurveType] = useState<ProjectCurveType>("gate-current");
  const [selectedTarget, setSelectedTarget] = useState("");
  const [showFailedTraces, setShowFailedTraces] = useState(true);
  const [includeFailedInAggregates, setIncludeFailedInAggregates] = useState(false);
  const [selectedFigureId, setSelectedFigureId] = useState<string | null>(null);
  const [renderBusy, setRenderBusy] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [isPreviewExpanded, setIsPreviewExpanded] = useState(false);
  const [lastRenderedSelectionKey, setLastRenderedSelectionKey] = useState<string | null>(null);
  const [lastRenderedFigureId, setLastRenderedFigureId] = useState<string | null>(null);

  const visibleTemplates = useMemo(
    () => (data?.templates || []).filter((template) => template.section === section),
    [data, section]
  );
  const activeTemplate = useMemo(
    () => visibleTemplates.find((template) => template.id === selectedTemplateId) || visibleTemplates[0] || null,
    [selectedTemplateId, visibleTemplates]
  );
  const effectiveCurveType = activeTemplate?.curveType && activeTemplate.curveType !== "all" ? activeTemplate.curveType : selectedCurveType;
  const allCurveFiles = useMemo(() => flattenCurveFiles(data?.curveBatches || []), [data?.curveBatches]);
  const curveFilesByGroup = useMemo(
    () => allCurveFiles.filter((file) => !selectedGroup || file.group === selectedGroup),
    [allCurveFiles, selectedGroup]
  );
  const curveFilesByGroupAndType = useMemo(
    () => (section === "curve" && effectiveCurveType ? curveFilesByGroup.filter((file) => file.curveType === effectiveCurveType) : curveFilesByGroup),
    [curveFilesByGroup, effectiveCurveType, section]
  );
  const availableCurveTimepoints = useMemo(
    () => new Set(curveFilesByGroupAndType.map((file) => file.timepoint)),
    [curveFilesByGroupAndType]
  );
  const effectiveSelectedTimepoints = useMemo(
    () => (section === "curve" ? selectedTimepoints.filter((timepoint) => availableCurveTimepoints.has(timepoint)) : selectedTimepoints),
    [availableCurveTimepoints, section, selectedTimepoints]
  );
  const curveFilesByGroupAndTimepoint = useMemo(
    () =>
      curveFilesByGroup.filter(
        (file) => !effectiveSelectedTimepoints.length || effectiveSelectedTimepoints.includes(file.timepoint)
      ),
    [curveFilesByGroup, effectiveSelectedTimepoints]
  );
  const availableCurveTypes = useMemo(
    () => new Set(curveFilesByGroupAndTimepoint.map((file) => file.curveType)),
    [curveFilesByGroupAndTimepoint]
  );
  const scopedCurveFiles = useMemo(
    () =>
      allCurveFiles.filter((file) => {
        if (selectedGroup && file.group !== selectedGroup) {
          return false;
        }
        if (effectiveSelectedTimepoints.length && !effectiveSelectedTimepoints.includes(file.timepoint)) {
          return false;
        }
        if (section === "curve" && effectiveCurveType && file.curveType !== effectiveCurveType) {
          return false;
        }
        return true;
      }),
    [allCurveFiles, effectiveCurveType, effectiveSelectedTimepoints, section, selectedGroup]
  );
  const curveTargetOptions = useMemo(() => collectCurveTargets(scopedCurveFiles), [scopedCurveFiles]);
  const selectedMetricOption = useMemo(
    () => data?.filters.metrics.find((metric) => metric.key === selectedMetric) || data?.filters.metrics[0] || null,
    [data?.filters.metrics, selectedMetric]
  );
  const selectedCurveTypeLabel = useMemo(
    () => CURVE_TYPE_OPTIONS.find((option) => option.key === effectiveCurveType)?.label || "曲线",
    [effectiveCurveType]
  );
  const selectedTargetLabel = useMemo(
    () => curveTargetOptions.find((option) => option.key === selectedTarget)?.label || "",
    [curveTargetOptions, selectedTarget]
  );
  const sectionRecentFigures = useMemo(
    () => (data?.recentFigures || []).filter((figure) => figure.section === section),
    [data?.recentFigures, section]
  );
  const hiddenSectionFigureCount = Math.max((data?.recentFigures.length || 0) - sectionRecentFigures.length, 0);
  const currentFigure = useMemo(
    () => sectionRecentFigures.find((figure) => figure.id === selectedFigureId) || sectionRecentFigures[0] || null,
    [sectionRecentFigures, selectedFigureId]
  );
  const previewImageUrl = currentFigure ? `${currentFigure.pngUrl}?ts=${encodeURIComponent(currentFigure.createdAt)}` : "";
  const currentSelectionKey = useMemo(
    () =>
      JSON.stringify({
        section,
        templateId: activeTemplate?.id || "",
        group: selectedGroup,
        timepoints: effectiveSelectedTimepoints,
        metric: selectedMetric,
        curveType: effectiveCurveType,
        target: selectedTarget,
        includeFailedInAggregates,
        showFailedTraces
      }),
    [
      activeTemplate?.id,
      effectiveCurveType,
      effectiveSelectedTimepoints,
      includeFailedInAggregates,
      section,
      selectedGroup,
      selectedMetric,
      selectedTarget,
      showFailedTraces
    ]
  );
  const curveSelectionUnavailableReason = useMemo(() => {
    if (section !== "curve") {
      return null;
    }
    if (!selectedGroup) {
      return "请先选择规格。";
    }
    if (!scopedCurveFiles.length) {
      return "当前筛选范围下还没有可绘制的曲线文件。";
    }
    if (activeTemplate?.targetRequired && !curveTargetOptions.length) {
      return "当前范围暂无可选器件，请先调整规格、时间点或图模板。";
    }
    return null;
  }, [activeTemplate?.targetRequired, curveTargetOptions.length, scopedCurveFiles.length, section, selectedGroup]);
  const canRenderCurrentSelection = useMemo(() => {
    if (!activeTemplate) {
      return false;
    }
    if (section === "curve") {
      return !curveSelectionUnavailableReason && (!activeTemplate.targetRequired || Boolean(selectedTarget));
    }
    return true;
  }, [activeTemplate, curveSelectionUnavailableReason, section, selectedTarget]);
  const hasCurrentPreview = Boolean(
    currentFigure &&
      lastRenderedSelectionKey === currentSelectionKey &&
      lastRenderedFigureId === currentFigure.id &&
      !renderError &&
      !curveSelectionUnavailableReason
  );
  const previewState = useMemo<PreviewState>(() => {
    if (renderError) {
      return {
        kind: "error",
        title: "当前筛选预览失败",
        description: renderError
      };
    }
    if (section === "curve" && curveSelectionUnavailableReason) {
      return {
        kind: "unavailable",
        title: "当前筛选不可预览",
        description: curveSelectionUnavailableReason
      };
    }
    if (hasCurrentPreview) {
      return { kind: "current" };
    }
    if (currentFigure) {
      return {
        kind: "history",
        title: "当前筛选还没有生成图表",
        description: "当前筛选已经变化，下方仅保留最近历史图供参考。"
      };
    }
    if (hiddenSectionFigureCount > 0) {
      return {
        kind: "empty",
        title: "当前分区还没有历史图",
        description: "另一分区已有历史图，请切换“曲线图 / 静态测试图”后查看。"
      };
    }
    return {
      kind: "empty",
      title: "当前还没有生成图表",
      description: "先从左侧定好范围再点“生成当前图表”。"
    };
  }, [curveSelectionUnavailableReason, currentFigure, hasCurrentPreview, hiddenSectionFigureCount, renderError, section]);
  const timepointHelperText = useMemo(() => {
    if (section !== "curve") {
      return selectedTimepoints.length ? `当前已选 ${selectedTimepoints.join(" / ")}` : "当前不限制时间点。";
    }
    if (!availableCurveTimepoints.size) {
      return "当前范围下没有可选时间点。";
    }
    return effectiveSelectedTimepoints.length ? `当前已选 ${effectiveSelectedTimepoints.join(" / ")}` : "当前不限制时间点。";
  }, [availableCurveTimepoints, effectiveSelectedTimepoints, section, selectedTimepoints]);
  const selectionSummary = useMemo(() => {
    if (!activeTemplate) {
      return {
        title: "先选一个图模板",
        description: "左侧筛选会和右侧模板一起收敛到真实可出图范围。",
        helper: "也可以直接点下方“已导入曲线批次”，一键带入对应范围。"
      };
    }

    if (section === "curve") {
      const timepointLabel = effectiveSelectedTimepoints.length ? effectiveSelectedTimepoints.join(" / ") : "全部时间点";
      const targetLabel = activeTemplate.targetRequired ? selectedTargetLabel || "待定目标器件" : "按当前范围自动叠加";
      return {
        title: `当前准备生成：${activeTemplate.title}`,
        description: `${selectedGroup || "未选规格"} / ${timepointLabel} / ${selectedCurveTypeLabel} / ${targetLabel}`,
        helper:
          curveSelectionUnavailableReason ||
          (activeTemplate.targetRequired ? "目标器件会随当前范围自动回填，可直接生成。" : "当前模板不需要单独选器件，可直接生成。")
      };
    }

    const timepointLabel = selectedTimepoints.length ? selectedTimepoints.join(" / ") : "全部时间点";
    const metricLabel = selectedMetricOption ? `${selectedMetricOption.label} (${selectedMetricOption.unit})` : "未选指标";
    return {
      title: `当前准备生成：${activeTemplate.title}`,
      description: `${selectedGroup || "未选规格"} / ${timepointLabel} / ${metricLabel}`,
      helper: `${showFailedTraces ? "显示失效轨迹" : "隐藏失效轨迹"} · ${includeFailedInAggregates ? "聚合包含失效器件" : "聚合排除失效器件"}`
    };
  }, [
    activeTemplate,
    curveSelectionUnavailableReason,
    effectiveSelectedTimepoints,
    includeFailedInAggregates,
    section,
    selectedCurveTypeLabel,
    selectedGroup,
    selectedMetricOption,
    selectedTargetLabel,
    selectedTimepoints,
    showFailedTraces
  ]);
  const previewRenderLabel = hasCurrentPreview ? "重新生成" : "生成当前图表";

  useEffect(() => {
    if (!data) {
      return;
    }

    if (!selectedGroup || !data.filters.groups.includes(selectedGroup)) {
      setSelectedGroup(data.filters.groups[0] || "");
    }

    if (!selectedMetric || !data.filters.metrics.some((metric) => metric.key === selectedMetric)) {
      setSelectedMetric(data.filters.metrics[0]?.key || "");
    }
  }, [data, selectedGroup, selectedMetric]);

  useEffect(() => {
    if (section !== "curve") {
      return;
    }

    if (selectedTimepoints.length === effectiveSelectedTimepoints.length) {
      return;
    }

    setSelectedTimepoints(effectiveSelectedTimepoints);
  }, [effectiveSelectedTimepoints, section, selectedTimepoints]);

  useEffect(() => {
    if (!visibleTemplates.length) {
      return;
    }

    if (!activeTemplate) {
      setSelectedTemplateId(visibleTemplates[0].id);
    }
  }, [activeTemplate, visibleTemplates]);

  useEffect(() => {
    if (!sectionRecentFigures.length) {
      setSelectedFigureId(null);
      return;
    }

    if (!selectedFigureId || !sectionRecentFigures.some((figure) => figure.id === selectedFigureId)) {
      setSelectedFigureId(sectionRecentFigures[0].id);
    }
  }, [sectionRecentFigures, selectedFigureId]);

  useEffect(() => {
    if (!curveTargetOptions.length) {
      setSelectedTarget("");
      return;
    }

    if (!selectedTarget || !curveTargetOptions.some((option) => option.key === selectedTarget)) {
      setSelectedTarget(curveTargetOptions[0].key);
    }
  }, [curveTargetOptions, selectedTarget]);

  useEffect(() => {
    setRenderError(null);
  }, [activeTemplate?.id, effectiveCurveType, effectiveSelectedTimepoints, section, selectedGroup, selectedMetric, selectedTarget]);

  useEffect(() => {
    if (hasCurrentPreview) {
      return;
    }

    setIsPreviewExpanded(false);
  }, [hasCurrentPreview]);

  async function handleRender() {
    if (!data || !activeTemplate || renderBusy) {
      return;
    }

    if (!canRenderCurrentSelection) {
      if (section === "curve" && curveSelectionUnavailableReason) {
        setRenderError(curveSelectionUnavailableReason);
      }
      return;
    }

    const requestBody: RenderRequest = {
      templateId: activeTemplate.id,
      group: selectedGroup,
      timepoints: effectiveSelectedTimepoints,
      metric: selectedMetric,
      curveType: effectiveCurveType,
      target: selectedTarget,
      includeFailedInAggregates,
      showFailedTraces
    };

    setRenderBusy(true);
    setRenderError(null);

    try {
      const nextPayload = await requestJson<ProjectChartsPayload>(`/api/projects/${projectId}/charts/render`, {
        method: "POST",
        headers: {
          "content-type": "application/json"
        },
        body: JSON.stringify(requestBody)
      });
      const nextFigureId = pickRenderedFigureId(nextPayload, {
        section,
        templateId: activeTemplate.id,
        metricLabel: selectedMetricOption?.label || "",
        target: selectedTarget
      });
      onChartsChange(nextPayload);
      setSelectedFigureId(nextFigureId);
      setLastRenderedSelectionKey(currentSelectionKey);
      setLastRenderedFigureId(nextFigureId);
    } catch (error) {
      setRenderError(error instanceof Error ? error.message : "图表生成失败。");
    } finally {
      setRenderBusy(false);
    }
  }

  function handleSelectSection(nextSection: ProjectChartSection) {
    setSection(nextSection);
    if (!data) {
      return;
    }

    if (nextSection === "curve") {
      const preferredCurveTemplate =
        pickCurveTemplate(data.templates, selectedCurveType) || data.templates.find((template) => template.section === "curve") || null;
      if (preferredCurveTemplate) {
        setSelectedTemplateId(preferredCurveTemplate.id);
        if (preferredCurveTemplate.curveType && preferredCurveTemplate.curveType !== "all") {
          setSelectedCurveType(preferredCurveTemplate.curveType);
        }
      }
      return;
    }

    const nextTemplate = data.templates.find((template) => template.section === nextSection) || null;
    if (nextTemplate) {
      setSelectedTemplateId(nextTemplate.id);
    }
  }

  function handleSelectTemplate(template: ProjectChartTemplate) {
    setSelectedTemplateId(template.id);
    if (template.section !== section) {
      setSection(template.section);
    }
    if (template.section === "curve" && template.curveType && template.curveType !== "all") {
      setSelectedCurveType(template.curveType);
    }
  }

  function handleToggleTimepoint(timepoint: string) {
    setSelectedTimepoints((current) =>
      current.includes(timepoint) ? current.filter((item) => item !== timepoint) : [...current, timepoint].sort(compareTimepoints)
    );
  }

  function handleApplyCurveBatch(batch: ProjectCurveImportBatch) {
    setSection("curve");
    setSelectedGroup(batch.group);
    setSelectedTimepoints([batch.timepoint]);
    setSelectedCurveType(batch.curveType);
    setSelectedTarget("");
    const preferredTemplate = data ? pickCurveTemplate(data.templates, batch.curveType) : null;
    if (preferredTemplate) {
      setSelectedTemplateId(preferredTemplate.id);
    }
  }

  function handlePreviewDownloadClick(event: MouseEvent<HTMLAnchorElement>) {
    if (!hasCurrentPreview) {
      event.preventDefault();
    }
  }

  if (!data) {
    return renderAsyncState(state);
  }

  return (
    <>
      <div className="charts-workbench">
        <aside className="charts-sidebar">
          <article className="tab-panel-card charts-filter-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Chart Scope</p>
                <h3>先定筛选，再出图</h3>
              </div>
              <p>图表页默认承接当前项目清洗结果，并把曲线导入和静态测试图放进同一个工作区。</p>
            </div>

            <div className="charts-sidebar-group">
              <span>图谱分区</span>
              <div className="data-view-switcher-row charts-switch-row">
                {SECTION_OPTIONS.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    className={section === option.key ? "data-view-switch is-active" : "data-view-switch"}
                    onClick={() => handleSelectSection(option.key)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p>{SECTION_OPTIONS.find((option) => option.key === section)?.description}</p>
            </div>

            <div className="charts-sidebar-group">
              <span>规格</span>
              <div className="charts-chip-grid">
                {data.filters.groups.map((group) => (
                  <button
                    key={group}
                    type="button"
                    className={selectedGroup === group ? "data-view-switch is-active" : "data-view-switch"}
                    onClick={() => setSelectedGroup(group)}
                  >
                    {group}
                  </button>
                ))}
              </div>
            </div>

            <div className="charts-sidebar-group">
              <div className="charts-sidebar-head">
                <span>时间点</span>
                <button type="button" className="charts-clear-button" onClick={() => setSelectedTimepoints([])}>
                  全部
                </button>
              </div>
              <div className="charts-chip-grid">
                {data.filters.timepoints.map((timepoint) => (
                  <button
                    key={timepoint}
                    type="button"
                    className={effectiveSelectedTimepoints.includes(timepoint) ? "data-view-switch is-active" : "data-view-switch"}
                    onClick={() => handleToggleTimepoint(timepoint)}
                    disabled={section === "curve" && !availableCurveTimepoints.has(timepoint)}
                  >
                    {timepoint}
                  </button>
                ))}
              </div>
              <p>{timepointHelperText}</p>
            </div>

            {section === "curve" ? (
              <>
                <div className="charts-sidebar-group">
                  <span>曲线类型</span>
                  <div className="charts-chip-grid">
                    {CURVE_TYPE_OPTIONS.map((option) => {
                      const isLocked = activeTemplate?.curveType && activeTemplate.curveType !== "all" && activeTemplate.curveType !== option.key;
                      const isActive = effectiveCurveType === option.key;
                      const isUnavailable = !availableCurveTypes.has(option.key);
                      return (
                        <button
                          key={option.key}
                          type="button"
                          className={isActive ? "data-view-switch is-active" : "data-view-switch"}
                          onClick={() => setSelectedCurveType(option.key)}
                          disabled={Boolean(isLocked) || (!isActive && isUnavailable)}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="charts-field">
                  <span>目标器件</span>
                  <select
                    value={selectedTarget}
                    onChange={(event) => setSelectedTarget(event.target.value)}
                    disabled={!activeTemplate?.targetRequired || !curveTargetOptions.length}
                  >
                    {curveTargetOptions.length ? (
                      curveTargetOptions.map((option) => (
                        <option key={option.key} value={option.key}>
                          {option.label}
                        </option>
                      ))
                    ) : (
                      <option value="">当前范围暂无可选器件</option>
                    )}
                  </select>
                  <small>{activeTemplate?.targetRequired ? "单器件图会用这个器件作为主目标。" : "当前模板不需要单独选择器件。"}</small>
                </label>
              </>
            ) : (
              <>
                <label className="charts-field">
                  <span>指标</span>
                  <select value={selectedMetric} onChange={(event) => setSelectedMetric(event.target.value)}>
                    {data.filters.metrics.map((metric) => (
                      <option key={metric.key} value={metric.key}>
                        {metric.label} ({metric.unit})
                      </option>
                    ))}
                  </select>
                </label>

                <div className="charts-sidebar-group">
                  <span>失效控制</span>
                  <div className="charts-toggle-stack">
                    <button
                      type="button"
                      className={showFailedTraces ? "data-view-switch is-active" : "data-view-switch"}
                      onClick={() => setShowFailedTraces((current) => !current)}
                    >
                      {showFailedTraces ? "显示失效轨迹" : "隐藏失效轨迹"}
                    </button>
                    <button
                      type="button"
                      className={includeFailedInAggregates ? "data-view-switch is-active" : "data-view-switch"}
                      onClick={() => setIncludeFailedInAggregates((current) => !current)}
                    >
                      {includeFailedInAggregates ? "聚合包含失效" : "聚合排除失效"}
                    </button>
                  </div>
                </div>
              </>
            )}

            <div className="data-upload-hint-card charts-scope-card">
              <strong>{selectionSummary.title}</strong>
              <p>{selectionSummary.description}</p>
              <small>{selectionSummary.helper}</small>
            </div>

            <div className="charts-sidebar-foot">
              <button
                type="button"
                className="analysis-submit-button"
                disabled={renderBusy || !canRenderCurrentSelection}
                onClick={() => void handleRender()}
              >
                {renderBusy ? "图表生成中..." : "生成当前图表"}
              </button>
              {!renderError && section === "curve" && curveSelectionUnavailableReason ? (
                <div className="data-upload-hint-card">{curveSelectionUnavailableReason}</div>
              ) : null}
              {renderError ? <div className="curve-import-error charts-render-error">{renderError}</div> : null}
            </div>
          </article>
        </aside>

        <div className="charts-main">
          <section className="charts-summary-grid">
            <article className="tab-panel-card charts-summary-card">
              <span>曲线批次</span>
              <strong>{data.curveBatches.length}</strong>
              <p>当前项目已归档的曲线导入批次数。</p>
            </article>
            <article className="tab-panel-card charts-summary-card">
              <span>曲线文件</span>
              <strong>{allCurveFiles.length}</strong>
              <p>按文件保留原始曲线，支持重复扫点和平行导入。</p>
            </article>
            <article className="tab-panel-card charts-summary-card">
              <span>已生成图</span>
              <strong>{sectionRecentFigures.length}</strong>
              <p>当前分区历史图数量，全部历史图共 {data.recentFigures.length} 张。</p>
            </article>
            <article className={data.dependencies.available ? "tab-panel-card charts-summary-card is-ready" : "tab-panel-card charts-summary-card is-warning"}>
              <span>Python 环境</span>
              <strong>{data.dependencies.available ? "可绘图" : "待补依赖"}</strong>
              <p>{data.dependencies.detail}</p>
            </article>
          </section>

          <section className="tab-panel-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Imported Curves</p>
                <h3>已导入曲线批次</h3>
              </div>
              <button type="button" className="analysis-prompt-button charts-refresh-button" onClick={() => void onChartsReload()}>
                刷新批次
              </button>
            </div>
            {data.curveBatches.length ? (
              <div className="charts-batch-grid">
                {data.curveBatches.slice(0, 8).map((batch) => {
                  const isApplied = isBatchApplied(batch, {
                    section,
                    selectedGroup,
                    selectedTimepoints: effectiveSelectedTimepoints,
                    selectedCurveType: effectiveCurveType
                  });
                  return (
                    <button
                      key={batch.id}
                      type="button"
                      className={isApplied ? "curve-batch-card charts-batch-card is-active" : "curve-batch-card charts-batch-card"}
                      onClick={() => handleApplyCurveBatch(batch)}
                    >
                      <div className="curve-batch-title">
                        <strong>{batch.curveTypeLabel}</strong>
                        <span>{batch.group} / {batch.timepoint} / {batch.temperature}℃ / {batch.voltage}V</span>
                      </div>
                      <div className="curve-batch-meta">
                        <span>{batch.sourceLabel}</span>
                        <span>{batch.fileCount} 个文件 · {countCurveTargets(batch.files)} 个可选器件</span>
                        <span>{batch.uploadedAt}</span>
                      </div>
                      <small>{isApplied ? "当前筛选已对准这批曲线，可直接出图。" : "点击即可带入这批曲线的规格、时间点和曲线类型。"}</small>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="data-upload-hint-card">当前还没有曲线批次，先去数据页导入一批。</div>
            )}
          </section>

          <section className="tab-panel-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Templates</p>
                <h3>图模板</h3>
              </div>
              <p>{activeTemplate ? `${activeTemplate.title}：${activeTemplate.description}` : "先选择一个图模板。"}</p>
            </div>
            <div className="charts-template-grid">
              {visibleTemplates.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  className={activeTemplate?.id === template.id ? "charts-template-card is-active" : "charts-template-card"}
                  onClick={() => handleSelectTemplate(template)}
                >
                  <strong>{template.title}</strong>
                  <span>{template.description}</span>
                  <small>
                    {template.targetRequired ? "需要选器件" : "不需要选器件"} · {template.metricRequired ? "需要选指标" : "不需要选指标"}
                  </small>
                </button>
              ))}
            </div>
          </section>

          <section className="tab-panel-card charts-preview-board">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Figure Preview</p>
                <h3>当前图预览与下载</h3>
              </div>
              <div className="charts-preview-actions">
                <button type="button" className="analysis-prompt-button" onClick={() => void handleRender()} disabled={renderBusy || !canRenderCurrentSelection}>
                  {previewRenderLabel}
                </button>
                <button type="button" className="analysis-prompt-button" onClick={() => setIsPreviewExpanded(true)} disabled={!hasCurrentPreview}>
                  放大查看
                </button>
                <a
                  className={hasCurrentPreview ? "analysis-prompt-button" : "analysis-prompt-button is-disabled"}
                  href={hasCurrentPreview ? currentFigure?.pngUrl || "#" : "#"}
                  download
                  aria-disabled={!hasCurrentPreview}
                  onClick={handlePreviewDownloadClick}
                >
                  下载 PNG
                </a>
                <a
                  className={hasCurrentPreview ? "analysis-prompt-button" : "analysis-prompt-button is-disabled"}
                  href={hasCurrentPreview ? currentFigure?.svgUrl || "#" : "#"}
                  download
                  aria-disabled={!hasCurrentPreview}
                  onClick={handlePreviewDownloadClick}
                >
                  下载 SVG
                </a>
              </div>
            </div>

            {sectionRecentFigures.length ? (
              <div className="charts-figure-strip">
                {sectionRecentFigures.map((figure) => (
                  <button
                    key={figure.id}
                    type="button"
                    className={currentFigure?.id === figure.id ? "charts-figure-chip is-active" : "charts-figure-chip"}
                    onClick={() => setSelectedFigureId(figure.id)}
                  >
                    <strong>{figure.title}</strong>
                    <span>{figure.createdAt.slice(0, 16).replace("T", " ")}</span>
                  </button>
                ))}
              </div>
            ) : null}
            {hiddenSectionFigureCount > 0 ? <p className="charts-preview-note">另有 {hiddenSectionFigureCount} 张其他分区历史图，切换分区后可查看。</p> : null}

            {previewState.kind !== "current" ? (
              <div className="data-upload-hint-card">
                <strong>{previewState.title}</strong>
                <p>{previewState.description}</p>
              </div>
            ) : null}

            {hasCurrentPreview && currentFigure ? (
              <div className="charts-figure-board">
                <div className="charts-figure-meta">
                  <strong>{currentFigure.title}</strong>
                  <span>{currentFigure.subtitle}</span>
                  <small>{currentFigure.requestSummary}</small>
                </div>
                <div className="charts-figure-preview">
                  <img src={previewImageUrl} alt={currentFigure.title} />
                </div>
                {currentFigure.warnings.length ? (
                  <div className="charts-warning-list">
                    {currentFigure.warnings.map((warning) => (
                      <div key={warning} className="data-upload-hint-card charts-warning-card">
                        {warning}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : currentFigure ? (
              <div className="charts-figure-board">
                <div className="charts-figure-meta">
                  <strong>历史图预览</strong>
                  <span>{currentFigure.title}</span>
                  <span>{currentFigure.subtitle}</span>
                  <small>{currentFigure.requestSummary}</small>
                </div>
                <div className="charts-figure-preview">
                  <img src={previewImageUrl} alt={currentFigure.title} />
                </div>
                <div className="data-upload-hint-card">这张图来自历史生成结果，仅供对照，不代表当前筛选结果。</div>
              </div>
            ) : (
              <div className="data-upload-hint-card">{previewState.kind === "current" ? "" : previewState.description}</div>
            )}
          </section>
        </div>
      </div>

      {isPreviewExpanded && hasCurrentPreview && currentFigure ? (
        <div className="data-table-modal-backdrop" onClick={() => setIsPreviewExpanded(false)}>
          <div className="data-table-modal charts-figure-modal" onClick={(event) => event.stopPropagation()}>
            <div className="data-table-modal-head">
              <div>
                <h4>{currentFigure.title}</h4>
                <p>{currentFigure.subtitle}</p>
              </div>
              <div className="charts-preview-actions">
                <a className="analysis-prompt-button" href={currentFigure.pngUrl} download>
                  下载 PNG
                </a>
                <a className="analysis-prompt-button" href={currentFigure.svgUrl} download>
                  下载 SVG
                </a>
                <button type="button" className="analysis-prompt-button" onClick={() => setIsPreviewExpanded(false)}>
                  关闭
                </button>
              </div>
            </div>
            <div className="charts-figure-modal-body">
              <img src={previewImageUrl} alt={currentFigure.title} />
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function renderAsyncState(state: LoadableState<ProjectChartsPayload>) {
  if (state.status === "loading") {
    return <LoadState title="图表页加载中" description="正在读取曲线批次、图模板和近期图表。" />;
  }

  if (state.status === "error") {
    return <LoadState title="图表页加载失败" description={state.error || "当前无法读取图表页。"} tone="error" />;
  }

  return <LoadState title="暂无图表数据" description="先上传静态测试或曲线文件，这里会生成真实图表工作区。" />;
}

function flattenCurveFiles(batches: ProjectCurveImportBatch[]) {
  return batches.flatMap((batch) => batch.files);
}

function pickCurveTemplate(templates: ProjectChartTemplate[], curveType: ProjectCurveType) {
  const preferredId = DEFAULT_CURVE_TEMPLATE_BY_TYPE[curveType];
  return (
    templates.find((template) => template.id === preferredId) ||
    templates.find((template) => template.section === "curve" && (template.curveType === curveType || template.curveType === "all")) ||
    null
  );
}

function pickRenderedFigureId(
  payload: ProjectChartsPayload,
  expected: {
    section: ProjectChartSection;
    templateId: string;
    metricLabel: string;
    target: string;
  }
) {
  if (payload.renderedFigureId && payload.recentFigures.some((figure) => figure.id === payload.renderedFigureId)) {
    return payload.renderedFigureId;
  }

  const sameTemplateFigures = payload.recentFigures.filter(
    (figure) => figure.section === expected.section && figure.templateId === expected.templateId
  );
  if (!sameTemplateFigures.length) {
    return payload.recentFigures.find((figure) => figure.section === expected.section)?.id || payload.recentFigures[0]?.id || null;
  }

  if (expected.section === "curve" && expected.target) {
    const exactCurveFigure = sameTemplateFigures.find(
      (figure) => figure.requestSummary.endsWith(`· ${expected.target}`) || figure.title.includes(expected.target)
    );
    if (exactCurveFigure) {
      return exactCurveFigure.id;
    }
  }

  if (expected.section === "static" && expected.metricLabel) {
    const exactStaticFigure = sameTemplateFigures.find((figure) => figure.requestSummary.endsWith(`· ${expected.metricLabel}`));
    if (exactStaticFigure) {
      return exactStaticFigure.id;
    }
  }

  return sameTemplateFigures[0]?.id || null;
}

function collectCurveTargets(files: ProjectCurveImportFile[]) {
  const targetMap = new Map<string, { key: string; label: string }>();
  for (const file of files) {
    const targetKey = file.outputGroupKey || file.deviceKey;
    if (!targetKey || targetMap.has(targetKey)) {
      continue;
    }
    targetMap.set(targetKey, {
      key: targetKey,
      label: `${file.deviceLabel}${file.sweepLabel ? ` · ${file.sweepLabel}` : ""}`
    });
  }
  return [...targetMap.values()];
}

function countCurveTargets(files: ProjectCurveImportFile[]) {
  return new Set(files.map((file) => file.outputGroupKey || file.deviceKey).filter(Boolean)).size;
}

function isBatchApplied(
  batch: ProjectCurveImportBatch,
  filters: {
    section: ProjectChartSection;
    selectedGroup: string;
    selectedTimepoints: string[];
    selectedCurveType: ProjectCurveType;
  }
) {
  return (
    filters.section === "curve" &&
    filters.selectedGroup === batch.group &&
    filters.selectedCurveType === batch.curveType &&
    filters.selectedTimepoints.length === 1 &&
    filters.selectedTimepoints[0] === batch.timepoint
  );
}

function compareTimepoints(left: string, right: string) {
  return extractTimepointValue(left) - extractTimepointValue(right) || left.localeCompare(right, "zh-CN");
}

function extractTimepointValue(value: string) {
  const match = String(value || "").match(/(\d+(?:\.\d+)?)H/i);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}
