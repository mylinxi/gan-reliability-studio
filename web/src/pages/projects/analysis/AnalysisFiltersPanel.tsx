import type { AnalysisSelectionState, ProjectAnalysisPayload } from "../../../lib/types";

interface AnalysisFiltersPanelProps {
  data: ProjectAnalysisPayload;
  selection: AnalysisSelectionState;
  onSelect: (key: keyof AnalysisSelectionState, value: string) => void;
}

export function AnalysisFiltersPanel({ data, selection, onSelect }: AnalysisFiltersPanelProps) {
  return (
    <article className="tab-panel-card analysis-panel analysis-panel-compact">
      <div className="analysis-panel-head">
        <span className="analysis-step-badge">Step 1</span>
        <div>
          <h4>先限定分析范围</h4>
          <p>先把组别、时间窗口、对象范围和指标选清楚，再进入 AI 处理。</p>
        </div>
      </div>

      <div className="analysis-current-scope">
        <strong>当前范围</strong>
        <span>{selection.group} / {selection.timepoint} / {selection.subset} / {selection.metric}</span>
      </div>

      <div className="analysis-filter-list">
        {data.filters.map((filter) => {
          const currentValue = selection[filter.key as keyof AnalysisSelectionState] || filter.selected;

          return (
            <div key={filter.key} className="analysis-filter-card">
              <strong>{filter.label}</strong>
              <span>当前：{currentValue}</span>
              <div className="analysis-filter-pills">
                {filter.options.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={option === currentValue ? "analysis-pill is-active" : "analysis-pill"}
                    onClick={() => onSelect(filter.key as keyof AnalysisSelectionState, option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </article>
  );
}
