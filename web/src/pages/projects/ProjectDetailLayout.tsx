import { useEffect, useMemo, useState } from "react";
import { ProjectSectionNav } from "../../app/layout/ProjectSectionNav";
import { LoadState } from "../../components/feedback/LoadState";
import { fetchJson } from "../../lib/api";
import type {
  AnalysisChatMessage,
  AnalysisSelectionState,
  LoadableState,
  ProjectAnalysisPayload,
  ProjectChartsPayload,
  ProjectDataFile,
  ProjectDataPayload,
  ProjectDetailPayload,
  ProjectNavigationPayload,
  ProjectProcessingStatus,
  ProjectReportsPayload,
  ProjectUploadPayload,
  UploadSource
} from "../../lib/types";
import { AnalysisAssistantPanel } from "./analysis/AnalysisAssistantPanel";
import { AnalysisCanvasPanel } from "./analysis/AnalysisCanvasPanel";
import { AnalysisFiltersPanel } from "./analysis/AnalysisFiltersPanel";
import { ChartsWorkbenchPanel } from "./charts/ChartsWorkbenchPanel";
import { CurveImportPanel } from "./data/CurveImportPanel";
import { DataWorkbenchPanel } from "./data/DataWorkbenchPanel";

interface ProjectDetailLayoutProps {
  projectId: string;
  activeTab: string;
}

const TAB_COPY: Record<string, { title: string; copy: string; bullets: string[] }> = {
  overview: {
    title: "概览",
    copy: "先确认项目状态、当前焦点和下一步动作，再继续进入上传和分析主线。",
    bullets: ["项目状态", "当前焦点", "下一步动作"]
  },
  data: {
    title: "数据",
    copy: "先上传、回读并确认当前工作区文件，再进入数据筛查和清洗。",
    bullets: ["上传入口", "工作区文件", "数据工作台"]
  },
  rules: {
    title: "规则",
    copy: "这里统一放当前项目采用的数据口径、判定方式和输出约定。",
    bullets: ["数据口径", "判定规则", "输出规则"]
  },
  analysis: {
    title: "分析",
    copy: "先定范围，再看系统信号，最后进入 AI 数据处理区。",
    bullets: ["范围限定", "信号提炼", "AI 处理"]
  },
  charts: {
    title: "图表",
    copy: "把分析结果整理成图表模板、近期图表和导出动作。",
    bullets: ["模板", "近期图表", "导出"]
  },
  reports: {
    title: "报告",
    copy: "把图表和结论继续组织成摘要、讲稿和汇报口径。",
    bullets: ["摘要", "讲稿", "问答"]
  }
};

export function ProjectDetailLayout({ projectId, activeTab }: ProjectDetailLayoutProps) {
  const [projectState, setProjectState] = useState<LoadableState<ProjectDetailPayload["project"]>>({
    status: "loading",
    data: null,
    error: null
  });
  const [navigationState, setNavigationState] = useState<LoadableState<ProjectNavigationPayload>>({
    status: "loading",
    data: null,
    error: null
  });
  const [dataState, setDataState] = useState<LoadableState<ProjectDataPayload>>({
    status: "loading",
    data: null,
    error: null
  });
  const [analysisState, setAnalysisState] = useState<LoadableState<ProjectAnalysisPayload>>({
    status: "loading",
    data: null,
    error: null
  });
  const [chartsState, setChartsState] = useState<LoadableState<ProjectChartsPayload>>({
    status: "loading",
    data: null,
    error: null
  });
  const [reportsState, setReportsState] = useState<LoadableState<ProjectReportsPayload>>({
    status: "loading",
    data: null,
    error: null
  });
  const [analysisSelection, setAnalysisSelection] = useState<AnalysisSelectionState>({
    group: "全部",
    timepoint: "全部",
    subset: "全部器件",
    metric: "IDSS@500V"
  });
  const [analysisDraft, setAnalysisDraft] = useState("");
  const [analysisMessages, setAnalysisMessages] = useState<AnalysisChatMessage[]>([]);
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const [uploadSource, setUploadSource] = useState<UploadSource>("xuzhou");
  const [selectedUploadFiles, setSelectedUploadFiles] = useState<File[]>([]);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadResult, setUploadResult] = useState<ProjectUploadPayload | null>(null);
  const [processingState, setProcessingState] = useState<ProjectProcessingStatus | null>(null);
  const [uploadInputKey, setUploadInputKey] = useState(0);

  const panel = TAB_COPY[activeTab] || TAB_COPY.overview;
  const project = projectState.data;
  const navigation = navigationState.data;
  const projectData = dataState.data;
  const analysisData = analysisState.data;
  const chartsData = chartsState.data;
  const reportsData = reportsState.data;
  const latestAssistantMessage = [...analysisMessages].reverse().find((message) => message.role === "assistant")?.content || "";
  const analysisContextLabel = [analysisSelection.group, analysisSelection.timepoint, analysisSelection.subset, analysisSelection.metric].join(" / ");

  const uploadNamingTips =
    uploadSource === "xuzhou"
      ? [
          "徐州文件名可直接使用：Z1_0H_560V_150_FT.XLS 这一类写法。",
          "#357 会优先从当前项目继承，文件名没写时也能正确归档。",
          "系统会校验型号、规格、时间点、温度、电压，并保留原始文件。"
        ]
      : [
          "马鞍山数据会先按来源独立归档。",
          "等样本规则补全后，会继续增加马鞍山专属命名解析。",
          "当前阶段先确保来源分开、原始文件可回读。"
        ];

  const archivedFiles = useMemo(() => {
    return [...(projectData?.files || [])].sort((left, right) => {
      return new Date(right.uploadedAt).getTime() - new Date(left.uploadedAt).getTime();
    });
  }, [projectData]);

  async function loadProjectData(preserveCurrent = false) {
    setDataState((current) => ({
      status: preserveCurrent && current.data ? "success" : "loading",
      data: preserveCurrent ? current.data : null,
      error: null
    }));

    try {
      const result = await fetchJson<ProjectDataPayload>(`/api/projects/${projectId}/data`);
      setDataState({ status: "success", data: result, error: null });
    } catch (error) {
      setDataState((current) => ({
        status: current.data ? "success" : "error",
        data: current.data,
        error: error instanceof Error ? error.message : "数据页加载失败。"
      }));
    }
  }

  async function loadChartsData(preserveCurrent = false) {
    setChartsState((current) => ({
      status: preserveCurrent && current.data ? "success" : "loading",
      data: preserveCurrent ? current.data : null,
      error: null
    }));

    try {
      const result = await fetchJson<ProjectChartsPayload>(`/api/projects/${projectId}/charts`);
      setChartsState({ status: "success", data: result, error: null });
      return result;
    } catch (error) {
      setChartsState((current) => ({
        status: current.data ? "success" : "error",
        data: current.data,
        error: error instanceof Error ? error.message : "图表页加载失败。"
      }));
      return null;
    }
  }

  async function fetchProcessingStatus() {
    const result = await fetchJson<ProjectProcessingStatus>(`/api/projects/${projectId}/processing`);
    setProcessingState(result);
    return result;
  }

  useEffect(() => {
    setProjectState({ status: "loading", data: null, error: null });
    setNavigationState({ status: "loading", data: null, error: null });
    setAnalysisState({ status: "loading", data: null, error: null });
    setChartsState({ status: "loading", data: null, error: null });
    setReportsState({ status: "loading", data: null, error: null });

    void fetchJson<ProjectDetailPayload>(`/api/projects/${projectId}`)
      .then((result) => setProjectState({ status: "success", data: result.project, error: null }))
      .catch((error: Error) => setProjectState({ status: "error", data: null, error: error.message }));

    void fetchJson<ProjectNavigationPayload>(`/api/projects/${projectId}/navigation`)
      .then((result) => setNavigationState({ status: "success", data: result, error: null }))
      .catch((error: Error) => setNavigationState({ status: "error", data: null, error: error.message }));

    void loadProjectData();

    void fetchJson<ProjectAnalysisPayload>(`/api/projects/${projectId}/analysis`)
      .then((result) => setAnalysisState({ status: "success", data: result, error: null }))
      .catch((error: Error) => setAnalysisState({ status: "error", data: null, error: error.message }));

    void loadChartsData();

    void fetchJson<ProjectReportsPayload>(`/api/projects/${projectId}/reports`)
      .then((result) => setReportsState({ status: "success", data: result, error: null }))
      .catch((error: Error) => setReportsState({ status: "error", data: null, error: error.message }));
  }, [projectId]);

  useEffect(() => {
    if (!analysisData?.filters.length) {
      return;
    }

    setAnalysisSelection((current) => {
      if (current.group !== "全部" || current.timepoint !== "全部") {
        return current;
      }

      const nextSelection = { ...current };
      for (const filter of analysisData.filters) {
        const key = filter.key as keyof AnalysisSelectionState;
        nextSelection[key] = filter.selected;
      }
      return nextSelection;
    });
  }, [analysisData]);

  useEffect(() => {
    let cancelled = false;

    async function syncProcessingState() {
      try {
        let status = await fetchJson<ProjectProcessingStatus>(`/api/projects/${projectId}/processing`);
        if (cancelled) {
          return;
        }
        setProcessingState(status);

        while (!cancelled && status.status === "running") {
          await new Promise((resolve) => window.setTimeout(resolve, 900));
          status = await fetchJson<ProjectProcessingStatus>(`/api/projects/${projectId}/processing`);
          if (cancelled) {
            return;
          }
          setProcessingState(status);
        }

        if (!cancelled && status.status === "completed") {
          await Promise.all([loadProjectData(true), loadChartsData(true)]);
        }
      } catch {
        if (!cancelled) {
          setProcessingState(null);
        }
      }
    }

    void syncProcessingState();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  function handleAnalysisSelect(key: keyof AnalysisSelectionState, value: string) {
    setAnalysisSelection((current) => ({ ...current, [key]: value }));
  }

  async function handleAnalysisSend(promptOverride?: string) {
    const promptText = (promptOverride || analysisDraft).trim();
    if (!promptText || analysisBusy) {
      return;
    }

    setAnalysisMessages((current) => [...current, { role: "user", content: promptText }]);
    setAnalysisDraft("");
    setAnalysisBusy(true);

    try {
      const response = await fetch("/api/ai/reliability", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          task: "summary",
          project: project ? `${project.code} ${project.name}` : projectId,
          scope: analysisSelection,
          observations: analysisData?.insights.map((item) => item.summary) || [],
          extraPrompt: promptText
        })
      });

      const payload = (await response.json()) as { text?: string; error?: { message?: string } };
      const content = response.ok ? payload.text || "AI 已返回，但没有文本内容。" : payload.error?.message || "AI 请求失败。";
      setAnalysisMessages((current) => [...current, { role: "assistant", content }]);
    } catch (error) {
      setAnalysisMessages((current) => [
        ...current,
        { role: "assistant", content: error instanceof Error ? error.message : "AI 请求失败。" }
      ]);
    } finally {
      setAnalysisBusy(false);
    }
  }

  async function handleDataUpload() {
    if (!selectedUploadFiles.length || uploadBusy) {
      return;
    }

    const formData = new FormData();
    formData.append("source", uploadSource);
    selectedUploadFiles.forEach((file) => formData.append("files", file));

    setUploadBusy(true);
    setUploadResult(null);

    try {
      const response = await fetch(`/api/projects/${projectId}/uploads`, {
        method: "POST",
        body: formData
      });
      const payload = (await response.json()) as { data?: ProjectUploadPayload; error?: { message?: string } };
      if (!response.ok || !payload.data) {
        throw new Error(payload.error?.message || "上传失败。");
      }

      setUploadResult(payload.data);
      setProcessingState(payload.data.job || null);
      setSelectedUploadFiles([]);
      setUploadInputKey((current) => current + 1);

      let status = payload.data.job || null;
      if (!status || status.status === "completed") {
        await Promise.all([loadProjectData(true), loadChartsData(true)]);
      } else {
        while (status.status === "running") {
          await new Promise((resolve) => window.setTimeout(resolve, 900));
          status = await fetchProcessingStatus();
        }
        if (status.status === "completed") {
          await Promise.all([loadProjectData(true), loadChartsData(true)]);
        }
      }
    } catch (error) {
      setUploadResult(null);
      setDataState((current) => ({
        ...current,
        status: current.data ? "success" : "error",
        error: error instanceof Error ? error.message : "上传失败。"
      }));
    } finally {
      setUploadBusy(false);
    }
  }

  function handleProjectQuickAction(action: string) {
    if (action.includes("上传") || action.includes("数据")) {
      window.location.hash = `#/projects/${projectId}/data`;
      return;
    }
    if (action.includes("分析") || action.includes("AI")) {
      window.location.hash = `#/projects/${projectId}/analysis`;
      return;
    }
    if (action.includes("图表")) {
      window.location.hash = `#/projects/${projectId}/charts`;
      return;
    }
    if (action.includes("报告")) {
      window.location.hash = `#/projects/${projectId}/reports`;
    }
  }

  if (projectState.status === "loading" || navigationState.status === "loading") {
    return <LoadState title="项目详情加载中" description="正在读取项目摘要和导航信息。" />;
  }

  if (projectState.status === "error" || navigationState.status === "error") {
    return <LoadState title="项目详情加载失败" description={projectState.error || navigationState.error || "当前无法读取项目详情。"} tone="error" />;
  }

  if (!project || !navigation) {
    return <LoadState title="暂无项目详情" description="当前项目还没有可展示的详情信息。" />;
  }

  return (
    <>
      <section className="hero-card">
        <p className="eyebrow">Project Detail</p>
        <div className="project-meta-strip">
          <span className="project-breadcrumb">工作台 / 项目 / {project.code}</span>
          <span className="project-phase-chip">{project.phase || "项目工作区"}</span>
        </div>
        <h3>{project.code} · {project.name}</h3>
        <p>{project.headline}</p>

        <div className="project-action-row">
          {(project.quickActions || []).map((action) => (
            <button key={action} type="button" className="project-action-chip" onClick={() => handleProjectQuickAction(action)}>
              {action}
            </button>
          ))}
        </div>

        <div className="summary-card-grid detail-summary-grid">
          <article className="panel-card">
            <p className="eyebrow">Status</p>
            <h3>{project.status}</h3>
            <p>{latestAssistantMessage ? `最近一次 AI 返回：${latestAssistantMessage}` : project.focus}</p>
          </article>
          <article className="panel-card">
            <p className="eyebrow">Owner</p>
            <h3>{project.laboratory || project.owner}</h3>
            <p>当前主线是“上传确认数据 → 数据查看与清洗 → 分析处理 → 图表与报告输出”。</p>
          </article>
          <article className="panel-card">
            <p className="eyebrow">Current Scope</p>
            <h3>{activeTab === "analysis" ? "分析主线" : panel.title}</h3>
            <p>{activeTab === "analysis" ? analysisContextLabel : panel.copy}</p>
          </article>
        </div>
      </section>

      <section className="module-board">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Project Tabs</p>
            <h3>围绕项目推进完整工作流</h3>
          </div>
          <p>推荐顺序：先上传并确认工作区文件，再进入分析页处理，最后去图表页和报告页输出。</p>
        </div>

        <div className="project-module-map">
          {navigation.modules.map((module) => (
            <a key={module.key} href={module.href} className={module.key === activeTab ? "module-map-chip is-active" : "module-map-chip"}>
              {module.label}
            </a>
          ))}
        </div>

        <ProjectSectionNav tabs={navigation.tabs} activeTab={activeTab} />

        {activeTab === "overview" ? renderOverviewTab(project, panel) : null}
        {activeTab === "data" ? renderDataTab({
          projectData,
          dataState,
          chartsState,
          chartsData,
          uploadSource,
          setUploadSource,
          uploadInputKey,
          selectedUploadFiles,
          setSelectedUploadFiles,
          handleDataUpload,
          uploadBusy,
          uploadResult,
          processingState,
          uploadNamingTips,
          archivedFiles,
          projectId,
          onProjectDataChange: (nextData) => {
            setDataState({ status: "success", data: nextData, error: null });
            void loadChartsData(true);
          },
          onChartsReload: async () => {
            await loadChartsData(true);
          }
        }) : null}
        {activeTab === "rules" ? renderRulesTab(panel, projectData) : null}
        {activeTab === "analysis" ? renderAnalysisTab({
          analysisState,
          analysisData,
          analysisSelection,
          handleAnalysisSelect,
          analysisDraft,
          setAnalysisDraft,
          analysisMessages,
          analysisBusy,
          handleAnalysisSend
        }) : null}
        {activeTab === "charts" ? renderChartsTab({
          projectId,
          chartsState,
          chartsData,
          onChartsReload: async () => {
            await loadChartsData(true);
          },
          onChartsChange: (nextChartsData) => setChartsState({ status: "success", data: nextChartsData, error: null })
        }) : null}
        {activeTab === "reports" ? renderReportsTab(reportsState, reportsData) : null}
      </section>
    </>
  );
}

function renderOverviewTab(project: ProjectDetailPayload["project"], panel: { title: string; copy: string; bullets: string[] }) {
  return (
    <div className="tab-grid">
      <article className="tab-panel-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Overview</p>
            <h3>{panel.title}</h3>
          </div>
          <p>{panel.copy}</p>
        </div>
        <div className="data-list data-inline-list">
          {panel.bullets.map((bullet) => (
            <div key={bullet} className="data-list-item">
              <strong>{bullet}</strong>
              <span>{project.summary}</span>
            </div>
          ))}
        </div>
      </article>
    </div>
  );
}

function renderDataTab({
  projectData,
  dataState,
  chartsState,
  chartsData,
  uploadSource,
  setUploadSource,
  uploadInputKey,
  selectedUploadFiles,
  setSelectedUploadFiles,
  handleDataUpload,
  uploadBusy,
  uploadResult,
  processingState,
  uploadNamingTips,
  archivedFiles,
  projectId,
  onProjectDataChange,
  onChartsReload
}: {
  projectData: ProjectDataPayload | null;
  dataState: LoadableState<ProjectDataPayload>;
  chartsState: LoadableState<ProjectChartsPayload>;
  chartsData: ProjectChartsPayload | null;
  uploadSource: UploadSource;
  setUploadSource: (value: UploadSource) => void;
  uploadInputKey: number;
  selectedUploadFiles: File[];
  setSelectedUploadFiles: (files: File[]) => void;
  handleDataUpload: () => Promise<void>;
  uploadBusy: boolean;
  uploadResult: ProjectUploadPayload | null;
  processingState: ProjectProcessingStatus | null;
  uploadNamingTips: string[];
  archivedFiles: ProjectDataFile[];
  projectId: string;
  onProjectDataChange: (nextData: ProjectDataPayload) => void;
  onChartsReload: () => Promise<void>;
}) {
  return (
    <div className="data-layout-stack">
      <section className="data-upload-board">
        <div className="data-upload-header">
          <div>
            <p className="eyebrow">Upload Center</p>
            <h3>先把来源分开，再做命名校验</h3>
          </div>
          <p>上传完成后，文件会进入当前项目工作区，刷新页面后仍然可以继续查看和回读。</p>
        </div>

        <div className="data-upload-toolbar">
          <div className="data-source-switcher">
            <button type="button" className={uploadSource === "xuzhou" ? "data-source-button is-active" : "data-source-button"} onClick={() => setUploadSource("xuzhou")}>
              徐州数据
            </button>
            <button type="button" className={uploadSource === "maanshan" ? "data-source-button is-active" : "data-source-button"} onClick={() => setUploadSource("maanshan")}>
              马鞍山数据
            </button>
          </div>

          <input
            key={uploadInputKey}
            id={`upload-picker-${projectId}`}
            className="data-file-input"
            type="file"
            multiple
            accept=".xlsx,.xls,.csv,.tsv"
            onChange={(event) => setSelectedUploadFiles(Array.from(event.target.files || []))}
          />

          <label htmlFor={`upload-picker-${projectId}`} className="data-file-picker">
            <strong>选择文件</strong>
            <span>{selectedUploadFiles.length ? `已选 ${selectedUploadFiles.length} 个文件` : "支持 .xls / .xlsx / .csv / .tsv"}</span>
          </label>

          <button type="button" className="analysis-submit-button data-upload-submit" onClick={() => void handleDataUpload()} disabled={uploadBusy || !selectedUploadFiles.length}>
            {uploadBusy ? "上传处理中..." : `上传到${uploadSource === "xuzhou" ? "徐州目录" : "马鞍山目录"}`}
          </button>
        </div>

        {selectedUploadFiles.length ? (
          <div className="data-upload-selected">
            {selectedUploadFiles.map((file) => (
              <span key={`${file.name}-${file.size}`} className="data-upload-chip">
                {file.name}
              </span>
            ))}
          </div>
        ) : null}

        <div className="data-upload-hints">
          {uploadNamingTips.map((tip) => (
            <div key={tip} className="data-upload-hint-card">
              {tip}
            </div>
          ))}
        </div>

        {processingState ? (
          <section className="tab-panel-card">
            <div className="data-filter-header data-processing-head">
              <div>
                <h4>数据处理进度</h4>
                <p>{processingState.label}</p>
              </div>
              <strong>{processingState.progress}%</strong>
            </div>
            <div className="data-progress-track" aria-hidden="true">
              <span className="data-progress-fill" style={{ width: `${processingState.progress}%` }} />
            </div>
            <p className="data-processing-detail">{processingState.detail}</p>
          </section>
        ) : null}

        {uploadResult ? (
          <section className="data-upload-result-board">
            <div className="data-upload-result-summary">
              <strong>{uploadResult.sourceLabel} 上传完成</strong>
              <span>共 {uploadResult.summary.total} 个文件，通过 {uploadResult.summary.passed} 个，需要关注 {uploadResult.summary.flagged} 个。</span>
            </div>
            <div className="data-upload-result-list">
              {uploadResult.files.map((file) => (
                <article key={file.id} className={`data-upload-result-card ${getFileToneClass(file)}`}>
                  <strong>{file.name}</strong>
                  <span>{buildFileMetaLine(file)}</span>
                  <span>{file.validationSummary || file.issue || file.parseStatus}</span>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        <section className="data-upload-result-board data-upload-archive-board">
          <div className="data-upload-result-summary">
            <strong>当前工作区文件</strong>
            <span>这里会持续显示当前项目已经归档的文件，刷新页面后也不会消失。</span>
          </div>
          {archivedFiles.length ? (
            <div className="data-upload-result-list">
              {archivedFiles.map((file) => (
                <article key={`archive-${file.id}`} className={`data-upload-result-card ${getFileToneClass(file)}`}>
                  <strong>{file.name}</strong>
                  <span>{buildFileMetaLine(file)}</span>
                  <span>上传时间：{formatDateTime(file.uploadedAt)}</span>
                  <span>{file.validationSummary || file.issue || file.parseStatus}</span>
                  <span>{formatFileSize(file.size)}</span>
                </article>
              ))}
            </div>
          ) : (
            <div className="data-upload-hint-card">当前工作区还没有归档文件，先从上面上传。</div>
          )}
        </section>
      </section>

      <CurveImportPanel
        projectId={projectId}
        chartsState={chartsState}
        chartsData={chartsData}
        onChartsReload={async () => {
          await onChartsReload();
        }}
      />

      {dataState.status === "loading" && !projectData ? renderAsyncTabState("数据页", dataState, "正在准备数据工作台。") : null}
      {dataState.status === "error" && !projectData ? renderAsyncTabState("数据页", dataState, "当前无法读取数据页。") : null}
      {projectData ? <DataWorkbenchPanel data={projectData} projectId={projectId} onDataChange={onProjectDataChange} /> : null}
    </div>
  );
}

function renderRulesTab(panel: { title: string; copy: string; bullets: string[] }, projectData: ProjectDataPayload | null) {
  return (
    <div className="tab-grid">
      <article className="tab-panel-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Rules</p>
            <h3>{panel.title}</h3>
          </div>
          <p>{panel.copy}</p>
        </div>
        <div className="data-list data-inline-list">
          {panel.bullets.map((bullet) => (
            <div key={bullet} className="data-list-item">
              <strong>{bullet}</strong>
              <span>
                {projectData ? `当前项目已接入 ${projectData.files.length} 个文件、${projectData.records.length} 条记录。` : "规则将基于当前项目实际数据继续细化。"}
              </span>
            </div>
          ))}
        </div>
      </article>
    </div>
  );
}

function renderAnalysisTab({
  analysisState,
  analysisData,
  analysisSelection,
  handleAnalysisSelect,
  analysisDraft,
  setAnalysisDraft,
  analysisMessages,
  analysisBusy,
  handleAnalysisSend
}: {
  analysisState: LoadableState<ProjectAnalysisPayload>;
  analysisData: ProjectAnalysisPayload | null;
  analysisSelection: AnalysisSelectionState;
  handleAnalysisSelect: (key: keyof AnalysisSelectionState, value: string) => void;
  analysisDraft: string;
  setAnalysisDraft: (value: string) => void;
  analysisMessages: AnalysisChatMessage[];
  analysisBusy: boolean;
  handleAnalysisSend: (promptOverride?: string) => Promise<void>;
}) {
  if (!analysisData) {
    return renderAsyncTabState("分析页", analysisState, "稍后再试，或者先确认后端已重启。");
  }

  const workflow = [
    {
      title: "先定范围",
      copy: "先把规格、时间点、对象范围和指标选清楚。"
    },
    {
      title: "再做处理",
      copy: "把当前范围送进 AI 数据处理区，生成第一版结论。"
    },
    {
      title: "最后输出",
      copy: "把处理结果继续带去图表页和报告页。"
    }
  ];

  return (
    <div className="analysis-layout-stack">
      <section className="analysis-command-board">
        <div className="analysis-command-header">
          <div>
            <p className="eyebrow">Analysis Workflow</p>
            <h3>AI 数据处理区是分析主线中枢</h3>
          </div>
          <p>左边负责定范围，中间负责 AI 处理，右边负责系统先给出的重点信号。</p>
        </div>
        <div className="analysis-command-grid">
          {workflow.map((item, index) => (
            <article key={item.title} className="analysis-command-card">
              <span className="analysis-command-index">Step {index + 1}</span>
              <strong>{item.title}</strong>
              <p>{item.copy}</p>
            </article>
          ))}
        </div>
      </section>

      <div className="analysis-core-grid">
        <AnalysisFiltersPanel data={analysisData} selection={analysisSelection} onSelect={handleAnalysisSelect} />
        <AnalysisAssistantPanel
          data={analysisData}
          selection={analysisSelection}
          draft={analysisDraft}
          messages={analysisMessages}
          busy={analysisBusy}
          onDraftChange={setAnalysisDraft}
          onSend={(prompt) => void handleAnalysisSend(prompt)}
        />
        <AnalysisCanvasPanel data={analysisData} selection={analysisSelection} />
      </div>
    </div>
  );
}

function renderChartsTab({
  projectId,
  chartsState,
  chartsData,
  onChartsReload,
  onChartsChange
}: {
  projectId: string;
  chartsState: LoadableState<ProjectChartsPayload>;
  chartsData: ProjectChartsPayload | null;
  onChartsReload: () => Promise<void>;
  onChartsChange: (nextData: ProjectChartsPayload) => void;
}) {
  return (
    <ChartsWorkbenchPanel
      projectId={projectId}
      state={chartsState}
      data={chartsData}
      onChartsReload={onChartsReload}
      onChartsChange={onChartsChange}
    />
  );
}

function renderReportsTab(state: LoadableState<ProjectReportsPayload>, data: ProjectReportsPayload | null) {
  if (!data) {
    return renderAsyncTabState("报告页", state, "先完成图表整理，这里会继续承接报告输出。");
  }

  return (
    <div className="tab-grid">
      <article className="tab-panel-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Reports</p>
            <h3>{data.previewTitle}</h3>
          </div>
          <p>{data.previewSummary}</p>
        </div>
        <div className="data-list data-inline-list">
          {data.options.map((option) => (
            <div key={option.id} className="data-list-item">
              <strong>{option.title}</strong>
              <span>{option.description}</span>
            </div>
          ))}
        </div>
      </article>
    </div>
  );
}

function renderAsyncTabState<T>(title: string, state: LoadableState<T>, emptyDescription: string) {
  if (state.status === "loading") {
    return <LoadState title={`${title}加载中`} description={`正在读取${title}所需的数据。`} />;
  }

  if (state.status === "error") {
    return <LoadState title={`${title}加载失败`} description={state.error || `${title}暂时不可用。`} tone="error" />;
  }

  return <LoadState title={`暂无${title}数据`} description={emptyDescription} />;
}

function getFileToneClass(file: ProjectDataFile) {
  if (file.validationStatus === "passed") {
    return "is-passed";
  }
  if (file.validationStatus === "error") {
    return "is-error";
  }
  return "is-warning";
}

function buildFileMetaLine(file: ProjectDataFile) {
  const parts = [
    file.source === "徐州" || file.source === "马鞍山" ? file.source : "来源待补充",
    file.group || "规格待补充",
    file.timepoint || "时间点待补充",
    file.fileType || "文件类型待补充"
  ];
  return parts.join(" / ");
}

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value || "时间未写";
  }
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function formatFileSize(size?: number) {
  if (!size || size <= 0) {
    return "大小未知";
  }
  if (size < 1024) {
    return `${size} B`;
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

