import type { AnalysisSelectionState, ProjectAnalysisPayload } from "../../../lib/types";

interface AnalysisCanvasPanelProps {
  data: ProjectAnalysisPayload;
  selection: AnalysisSelectionState;
}

export function AnalysisCanvasPanel({ data, selection }: AnalysisCanvasPanelProps) {
  const computedInsights = data.insights.map((insight) => ({
    ...insight,
    summary: `${insight.summary} 当前范围：${selection.group} / ${selection.timepoint} / ${selection.subset} / ${selection.metric}`
  }));

  return (
    <article className="tab-panel-card analysis-panel analysis-panel-side">
      <div className="analysis-panel-head">
        <span className="analysis-step-badge">Step 3</span>
        <div>
          <h4>系统先给出关键信号</h4>
          <p>这里承接当前范围下的异常摘要、优先观察点和可继续追问的方向。</p>
        </div>
      </div>

      <div className="analysis-canvas">
        {computedInsights.map((insight) => (
          <div key={insight.id} className="analysis-canvas-card">
            <strong>{insight.title}</strong>
            <span>{insight.summary}</span>
          </div>
        ))}
      </div>
    </article>
  );
}
