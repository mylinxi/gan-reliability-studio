import type { AppRouteContext } from "../../lib/types";

export function AssistantRail({ routeContext }: { routeContext: AppRouteContext }) {
  const projectId = routeContext.currentProjectId || "project-357";
  const analysisHash = `#/projects/${projectId}/analysis`;
  const isAnalysisTab = routeContext.currentTab === "analysis";

  function focusAssistantPanel() {
    const target = document.getElementById("analysis-assistant-panel");

    if (!(target instanceof HTMLElement)) {
      return false;
    }

    target.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => target.focus(), 120);
    return true;
  }

  function handleAssistantEntry() {
    if (isAnalysisTab && focusAssistantPanel()) {
      return;
    }

    window.location.hash = analysisHash;
    window.setTimeout(() => {
      focusAssistantPanel();
    }, 180);
  }

  return (
    <aside className="assistant-rail">
      <div className="assistant-card">
        <p className="eyebrow">Core Flow</p>
        <h3>平台使用思路</h3>
        <ol>
          <li>先在数据页确认文件、字段、清洗结果和异常提示。</li>
          <li>再到分析页限定范围，让系统先提炼关键信号。</li>
          <li>最后进入 AI 数据处理区，生成结论、图表指令和汇报素材。</li>
        </ol>
        <button type="button" className="assistant-entry-link" onClick={handleAssistantEntry}>
          {isAnalysisTab ? "定位到 AI 数据处理区" : "进入 AI 数据处理区"}
        </button>
        <p className="assistant-entry-note">
          {isAnalysisTab
            ? "当前已经在分析页，点击按钮会直接滚动到 AI 核心操作区。"
            : "点击后会进入当前项目的分析页，并自动定位到 AI 核心操作区。"}
        </p>
      </div>

      <div className="assistant-card">
        <p className="eyebrow">What AI Does</p>
        <h3>AI 处理区负责什么</h3>
        <ul>
          <li>接收你已经筛好的分析上下文，而不是从零开始猜。</li>
          <li>把观察结果整理成结论、下一步图表需求和汇报表达。</li>
          <li>把分析页输出继续回流到图表页和报告页。</li>
        </ul>
        <p className="assistant-entry-note">建议把它当成“处理和输出中枢”，而不是单纯聊天框。</p>
      </div>
    </aside>
  );
}
