export const topModules = [
  {
    key: "workbench",
    label: "工作台",
    href: "#/",
    badge: "入口",
    note: "负责承接最近项目、当前阶段、快捷动作和平台使用思路。",
    featured: true,
    items: ["最近项目", "当前阶段", "快捷动作", "流程提示"]
  },
  {
    key: "projects",
    label: "项目",
    href: "#/projects",
    badge: "主线",
    note: "所有数据、规则、分析、图表和报告都从项目上下文进入。",
    featured: false,
    items: ["项目列表", "项目概览", "统一入口"]
  },
  {
    key: "data",
    label: "数据",
    href: "#/projects/project-357/data",
    badge: "可信",
    note: "先确认原始文件、结构化记录和清洗结果，保证后续分析有依据。",
    featured: false,
    items: ["原始文件", "结构化数据", "清洗结果", "异常提示"]
  },
  {
    key: "rules",
    label: "规则",
    href: "#/projects/project-357/rules",
    badge: "治理",
    note: "把工程经验沉淀成规则层，便于统一判定口径和后续复用。",
    featured: false,
    items: ["数据规则", "判定规则", "图表规则", "输出规则"]
  },
  {
    key: "analysis",
    label: "分析",
    href: "#/projects/project-357/analysis",
    badge: "核心",
    note: "把范围筛选、系统提炼和 AI 数据处理放在同一页完成。",
    featured: true,
    items: ["范围限定", "信号提炼", "AI 处理", "任务输出"]
  },
  {
    key: "charts",
    label: "图表",
    href: "#/projects/project-357/charts",
    badge: "模板",
    note: "统一管理分布图、配对图、轨迹图和导出入口。",
    featured: false,
    items: ["模板库", "最近图表", "导出"]
  },
  {
    key: "reports",
    label: "报告",
    href: "#/projects/project-357/reports",
    badge: "输出",
    note: "把图表、结论、讲稿和答辩问答组织成可复用材料。",
    featured: false,
    items: ["摘要", "报告", "讲稿", "问答"]
  }
] as const;

export const projectTabs = [
  { key: "overview", label: "概览", description: "查看项目状态、重点结论和下一步动作。" },
  { key: "data", label: "数据", description: "确认文件、字段映射、清洗结果和异常提示。" },
  { key: "rules", label: "规则", description: "查看当前项目沿用的判定和输出规则。" },
  { key: "analysis", label: "分析", description: "限定分析范围并进入 AI 数据处理区。" },
  { key: "charts", label: "图表", description: "统一管理图表模板、最近结果和导出。" },
  { key: "reports", label: "报告", description: "输出摘要、PPT 讲稿和答辩问答。" }
] as const;

export function buildModuleLinks(projectId: string | null) {
  const activeProjectId = projectId || "project-357";

  return topModules.map((module) => {
    if (module.key === "workbench") {
      return { ...module, href: "#/" };
    }

    if (module.key === "projects") {
      return { ...module, href: "#/projects" };
    }

    return {
      ...module,
      href: `#/projects/${activeProjectId}/${module.key}`
    };
  });
}
