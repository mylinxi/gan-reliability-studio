import { useEffect, useState } from "react";
import { LoadState } from "../../components/feedback/LoadState";
import { fetchJson } from "../../lib/api";
import type { LoadableState, WorkbenchPayload } from "../../lib/types";

export function WorkbenchPage() {
  const [state, setState] = useState<LoadableState<WorkbenchPayload>>({
    status: "loading",
    data: null,
    error: null
  });

  useEffect(() => {
    setState({ status: "loading", data: null, error: null });
    void fetchJson<WorkbenchPayload>("/api/workbench")
      .then((result) => {
        setState({ status: "success", data: result, error: null });
      })
      .catch((error: Error) => {
        setState({ status: "error", data: null, error: error.message });
      });
  }, []);

  const data = state.data;

  if (state.status === "loading") {
    return <LoadState title="工作台加载中" description="正在读取最近项目、流程阶段和系统摘要。" />;
  }

  if (state.status === "error") {
    return <LoadState title="工作台加载失败" description={state.error || "当前无法读取工作台数据。"} tone="error" />;
  }

  if (!data) {
    return <LoadState title="暂无工作台数据" description="当前没有可展示的工作台摘要，请先创建项目或刷新页面。" />;
  }

  return (
    <>
      <section className="hero-card">
        <p className="eyebrow">Workbench</p>
        <h3>从这里进入整个平台</h3>
        <p>推荐的使用顺序是：先确认数据，再进入分析页做 AI 数据处理，最后输出图表和报告。</p>

        <div className="pipeline-grid">
          {data.stages.map((step, index) => (
            <div key={step} className="pipeline-card">
              <span className="pipeline-step">0{index + 1}</span>
              <strong>{step}</strong>
            </div>
          ))}
        </div>
      </section>

      <section className="summary-card-grid">
        <article className="panel-card">
          <p className="eyebrow">Recent Projects</p>
          <h3>最近项目</h3>
          <ul>
            {data.projects.slice(0, 3).map((project) => (
              <li key={project.id}>{project.code} · {project.name}</li>
            ))}
          </ul>
        </article>

        <article className="panel-card">
          <p className="eyebrow">Quick Actions</p>
          <h3>建议先做的动作</h3>
          <ul>
            {data.quickActions.map((action) => (
              <li key={action}>{action}</li>
            ))}
          </ul>
        </article>

        <article className="panel-card">
          <p className="eyebrow">Platform Focus</p>
          <h3>本次重点</h3>
          <ul>
            <li>把 AI 数据处理区放到更清晰的核心位置。</li>
            <li>让分析页先给出范围和信号，再进入 AI 处理。</li>
            <li>让图表页和报告页承接分析结论。</li>
          </ul>
        </article>
      </section>
    </>
  );
}
