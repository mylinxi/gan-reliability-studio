import type { AnalysisChatMessage, AnalysisSelectionState, ProjectAnalysisPayload } from "../../../lib/types";

interface AnalysisAssistantPanelProps {
  data: ProjectAnalysisPayload;
  selection: AnalysisSelectionState;
  draft: string;
  messages: AnalysisChatMessage[];
  busy: boolean;
  onDraftChange: (value: string) => void;
  onSend: (prompt?: string) => void;
}

export function AnalysisAssistantPanel({ data, selection, draft, messages, busy, onDraftChange, onSend }: AnalysisAssistantPanelProps) {
  return (
    <article className="tab-panel-card analysis-panel analysis-panel-core assistant-focus-target" id="analysis-assistant-panel" tabIndex={-1}>
      <div className="analysis-panel-head">
        <span className="analysis-step-badge is-core">Step 2</span>
        <div>
          <h4>AI 数据处理区</h4>
          <p>这是核心操作区：把你筛好的范围送进 AI，生成结论、图表需求和汇报素材。</p>
        </div>
      </div>

      <div className="analysis-core-summary">
        <div className="analysis-core-summary-card">
          <strong>输入上下文</strong>
          <span>{selection.group} / {selection.timepoint} / {selection.subset} / {selection.metric}</span>
        </div>
        <div className="analysis-core-summary-card">
          <strong>推荐动作</strong>
          <span>先点一个快捷问题，再补充你真正关心的比较关系或输出目标。</span>
        </div>
      </div>

      <div className="analysis-prompt-list analysis-prompt-grid">
        {data.prompts.map((prompt) => (
          <button key={prompt.id} type="button" className="analysis-prompt-button" onClick={() => onSend(prompt.text)}>
            {prompt.text}
          </button>
        ))}
      </div>

      {!messages.length ? (
        <div className="analysis-empty-state">
          这里不是普通聊天区，而是分析处理区。建议先用快捷问题让系统生成第一版结果，再继续追问结论、图表和汇报表达。
        </div>
      ) : null}

      <div className="analysis-chat-log">
        {messages.map((message, index) => (
          <div key={`${message.role}-${index}`} className={message.role === "assistant" ? "analysis-chat-message is-assistant" : "analysis-chat-message is-user"}>
            <strong>{message.role === "assistant" ? "AI 处理结果" : "你的指令"}</strong>
            <span>{message.content}</span>
          </div>
        ))}
      </div>

      <div className="analysis-assistant-composer">
        <textarea
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          rows={5}
          placeholder="例如：请把当前范围的主要风险整理成 3 条结论，并补一个适合汇报页标题的说法。"
        />
        <button type="button" className="analysis-submit-button" onClick={() => onSend()} disabled={busy}>
          {busy ? "AI 处理中..." : "发送到 AI 处理区"}
        </button>
      </div>
    </article>
  );
}
