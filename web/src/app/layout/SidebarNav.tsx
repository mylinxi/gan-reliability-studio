import type { AppRouteContext } from "../../lib/types";
import { buildModuleLinks } from "../../mock/workbench-data";

export function SidebarNav({ routeContext }: { routeContext: AppRouteContext }) {
  const modules = buildModuleLinks(routeContext.currentProjectId);

  return (
    <aside className="sidebar">
      <div className="brand-block">
        <p className="brand-kicker">GaN AI Workbench</p>
        <h1>GaN 器件测试 AI 分析工作台</h1>
        <p className="brand-copy">
          围绕数据导入、规则治理、智能分析、图表输出和汇报生成，建立一条清晰、可复用的工程工作流。
        </p>
      </div>

      <nav className="module-nav" aria-label="一级模块导航">
        {modules.map((module) => (
          <a
            key={module.key}
            href={module.href}
            className={
              routeContext.currentTab === module.key ||
              (module.key === "workbench" && !routeContext.currentProjectId && routeContext.currentTab === "workbench") ||
              (module.key === "projects" && routeContext.currentTab === "projects")
                ? "module-link is-featured is-active"
                : module.featured
                  ? "module-link is-featured"
                  : "module-link"
            }
          >
            <span className="module-label">{module.label}</span>
            <span className="module-note">{module.note}</span>
          </a>
        ))}
      </nav>
    </aside>
  );
}
