import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { LoadState } from "../../components/feedback/LoadState";
import { fetchJson } from "../../lib/api";
import type { LoadableState, ProjectCreateInput, ProjectSummary } from "../../lib/types";

const DEFAULT_FORM: ProjectCreateInput = {
  code: "",
  name: "",
  owner: "",
  summary: ""
};

export function ProjectListPage() {
  const [state, setState] = useState<LoadableState<ProjectSummary[]>>({
    status: "loading",
    data: null,
    error: null
  });
  const [form, setForm] = useState<ProjectCreateInput>(DEFAULT_FORM);
  const [createBusy, setCreateBusy] = useState(false);
  const [createMessage, setCreateMessage] = useState<string | null>(null);

  async function loadProjects() {
    setState((current) => ({
      status: current.data ? "success" : "loading",
      data: current.data,
      error: null
    }));

    try {
      const result = await fetchJson<ProjectSummary[]>("/api/projects");
      setState({ status: "success", data: result, error: null });
    } catch (error) {
      setState({ status: "error", data: null, error: error instanceof Error ? error.message : "当前无法读取项目数据。" });
    }
  }

  useEffect(() => {
    void loadProjects();
  }, []);

  async function handleCreateProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (createBusy) {
      return;
    }

    setCreateBusy(true);
    setCreateMessage(null);

    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: {
          "content-type": "application/json"
        },
        body: JSON.stringify(form)
      });
      const payload = (await response.json()) as { data?: ProjectSummary; error?: { message?: string } };
      if (!response.ok || !payload.data) {
        throw new Error(payload.error?.message || "创建项目失败。");
      }

      setForm(DEFAULT_FORM);
      setCreateMessage(`已创建项目 ${payload.data.code} · ${payload.data.name}，正在进入数据页。`);
      await loadProjects();
      window.location.hash = `#/projects/${payload.data.id}/data`;
    } catch (error) {
      setCreateMessage(error instanceof Error ? error.message : "创建项目失败。");
    } finally {
      setCreateBusy(false);
    }
  }

  if (state.status === "loading" && !state.data) {
    return <LoadState title="项目列表加载中" description="正在读取项目清单与批次摘要。" />;
  }

  if (state.status === "error" && !state.data) {
    return <LoadState title="项目列表加载失败" description={state.error || "当前无法读取项目数据。"} tone="error" />;
  }

  return (
    <section className="module-board">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Projects</p>
          <h3>先建项目，再进入上传和分析主线</h3>
        </div>
        <p>项目不再是固定两项了。这里可以直接创建新的批次项目，创建后就进入数据页继续上传和处理。</p>
      </div>

      <section className="project-create-board">
        <div>
          <p className="eyebrow">Create Project</p>
          <h4>把新批次先纳入项目流</h4>
          <p>建议至少填清楚型号编号、项目名称、负责人和当前任务摘要，后面上传的数据都会挂在这个项目下面。</p>
        </div>
        <form className="project-create-form" onSubmit={handleCreateProject}>
          <label>
            <span>项目编号</span>
            <input value={form.code} onChange={(event) => setForm((current) => ({ ...current, code: event.target.value }))} placeholder="#357" />
          </label>
          <label>
            <span>项目名称</span>
            <input value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder="Z1/Z2 静态与可靠性测试" />
          </label>
          <label>
            <span>负责人</span>
            <input value={form.owner} onChange={(event) => setForm((current) => ({ ...current, owner: event.target.value }))} placeholder="GaN Reliability Lab" />
          </label>
          <label className="is-wide">
            <span>任务摘要</span>
            <textarea value={form.summary} onChange={(event) => setForm((current) => ({ ...current, summary: event.target.value }))} placeholder="围绕 0H 初始风险识别、HTRB 进程跟踪和报告输出组织。" rows={3} />
          </label>
          <div className="project-create-actions">
            <button type="submit" className="analysis-submit-button" disabled={createBusy}>
              {createBusy ? "创建中..." : "创建并进入数据页"}
            </button>
            {createMessage ? <span className="project-create-message">{createMessage}</span> : null}
          </div>
        </form>
      </section>

      {!state.data || !state.data.length ? (
        <LoadState title="暂无项目" description="当前没有可进入的项目，请先创建项目。" />
      ) : (
        <div className="module-grid">
          {state.data.map((project) => (
            <article key={project.id} className="module-panel">
              <div className="module-panel-head">
                <h4>{project.code} · {project.name}</h4>
                <span>{project.owner}</span>
              </div>
              <p>{project.summary}</p>
              <ul>
                <li>文件数：{project.stats.files}</li>
                <li>器件数：{project.stats.devices}</li>
                <li>图表数：{project.stats.charts}</li>
                <li>结论数：{project.stats.findings}</li>
              </ul>
              <a className="project-entry-link" href={`#/projects/${project.id}/data`}>
                进入数据与处理页
              </a>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
