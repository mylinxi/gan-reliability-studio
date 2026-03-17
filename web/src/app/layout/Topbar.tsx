export function Topbar() {
  return (
    <header className="workspace-topbar">
      <div>
        <p className="eyebrow">Platform Context</p>
        <h2>GaN 器件测试 AI 分析工作台</h2>
        <p className="topbar-copy">
          当前版本重点把“数据确认 → AI 处理 → 图表/报告输出”串成一条可直接演示和继续扩展的主线。
        </p>
      </div>
      <div className="status-cluster">
        <div className="status-chip">核心区域：AI 数据处理区</div>
        <div className="status-chip">当前结构：项目化工作流</div>
      </div>
    </header>
  );
}
