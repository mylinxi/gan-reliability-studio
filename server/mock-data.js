export const MOCK_PROJECTS = [
  {
    id: "project-357",
    code: "#357",
    name: "Z1/Z2 静态与可靠性测试",
    owner: "GaN Reliability Lab",
    updatedAt: "2026-03-13T02:00:00.000Z",
    summary: "围绕 0H 初始风险识别、0H→4H 早期劣化、多变量联判和汇报材料输出组织。",
    stats: {
      files: 18,
      devices: 62,
      charts: 14,
      findings: 7
    },
    tags: ["HTRB", "0H→4H", "幸存器件", "失效联判"]
  },
  {
    id: "project-z1-survivor",
    code: "专项",
    name: "Z1 幸存器件长期轨迹分析",
    owner: "GaN Reliability Lab",
    updatedAt: "2026-03-12T08:20:00.000Z",
    summary: "聚焦幸存器件模式、多时间点轨迹和长期稳定基线提取。",
    stats: {
      files: 9,
      devices: 21,
      charts: 8,
      findings: 4
    },
    tags: ["Survivor", "Trajectory", "Long-term"]
  }
];

export const MOCK_RULE_GROUPS = [
  {
    key: "data",
    title: "数据规则",
    items: ["重复测试不做平均", "字段映射统一到标准 schema", "时间点自动识别并允许修正"]
  },
  {
    key: "judgement",
    title: "判定规则",
    items: ["失效不能只看 Ron", "联合看 Vth、IgssF、IgssR、IDSS", "0H 与 0→4H 为优先窗口"]
  },
  {
    key: "charts",
    title: "图表规则",
    items: ["统一颜色、标题、副标题与注释", "条件不一致点单独标识", "中位值显示默认可开关"]
  },
  {
    key: "outputs",
    title: "输出规则",
    items: ["支持报告摘要", "支持 PPT 讲稿", "支持答辩问答"]
  }
];

export const MOCK_WORKBENCH = {
  quickActions: ["新建项目", "上传数据", "进入 AI 分析", "导出报告"],
  stages: ["项目进入", "数据导入", "数据确认", "AI 分析", "图表输出", "报告输出"],
  projectTabs: ["概览", "数据", "规则", "分析", "图表", "报告"]
};

export const MOCK_PROJECT_DATASETS = {
  "project-357": {
    files: [
      {
        id: "file-001",
        name: "Z1_batch357_static_0h.xlsx",
        uploadedAt: "2026-03-12 20:10",
        fileType: "Excel",
        group: "Z1",
        timepoint: "0H",
        parseStatus: "已解析",
        issue: "无"
      },
      {
        id: "file-002",
        name: "Z1_batch357_early_4h.xlsx",
        uploadedAt: "2026-03-12 21:20",
        fileType: "Excel",
        group: "Z1",
        timepoint: "4H",
        parseStatus: "已解析",
        issue: "发现重复测试"
      },
      {
        id: "file-003",
        name: "Z2_batch357_leakage_47h.xlsx",
        uploadedAt: "2026-03-13 08:35",
        fileType: "Excel",
        group: "Z2",
        timepoint: "47H",
        parseStatus: "部分异常",
        issue: "部分字段缺失"
      }
    ],
    records: [
      {
        id: "rec-001",
        group: "Z1",
        timepoint: "0H",
        op: "OP01",
        ron: "42.6",
        vth: "2.11",
        igssF: "0.32",
        igssR: "0.05",
        idss500: "1.26",
        note: "基线样本"
      },
      {
        id: "rec-002",
        group: "Z1",
        timepoint: "4H",
        op: "OP01",
        ron: "48.2",
        vth: "1.96",
        igssF: "0.84",
        igssR: "0.12",
        idss500: "2.11",
        note: "早期窗口有漂移"
      },
      {
        id: "rec-003",
        group: "Z2",
        timepoint: "47H",
        op: "OP04",
        ron: "51.7",
        vth: "1.83",
        igssF: "1.26",
        igssR: "0.28",
        idss500: "5.90",
        note: "高压漏电偏大"
      }
    ],
    cleaning: [
      {
        id: "clean-001",
        title: "重复测试保留说明",
        detail: "Z1 / OP01 / 4H 存在两条复测记录，保留与后续轨迹连续性更好的记录。",
        severity: "warning"
      },
      {
        id: "clean-002",
        title: "字段缺失提示",
        detail: "Z2 / 47H 文件中部分 IDSS@300V 记录为空，已标记为待复核。",
        severity: "info"
      },
      {
        id: "clean-003",
        title: "条件不一致提醒",
        detail: "47H 与 164H 的部分高压条件不一致，轨迹比较时需要单独标识。",
        severity: "danger"
      }
    ]
  }
};

export const MOCK_PROJECT_ANALYSIS = {
  "project-357": {
    filters: [
      { key: "group", label: "组别", options: ["Z1", "Z2", "全部"], selected: "全部" },
      { key: "timepoint", label: "时间点", options: ["0H→4H", "47H", "164H"], selected: "0H→4H" },
      { key: "subset", label: "对象", options: ["全量器件", "幸存器件", "失效器件", "共有 OP"], selected: "全量器件" },
      { key: "metric", label: "变量", options: ["Ron", "Vth", "IgssF", "IgssR", "IDSS@500V"], selected: "IDSS@500V" }
    ],
    insights: [
      {
        id: "insight-001",
        title: "0H→4H 早期窗口异常最明显",
        summary: "Z1 组在 0H 到 4H 阶段的漏电抬升最明显，适合优先进入配对分析。"
      },
      {
        id: "insight-002",
        title: "高压漏电存在分组差异",
        summary: "Z2 组在长时间点的高压漏电更突出，建议和幸存器件轨迹联看。"
      }
    ],
    prompts: [
      { id: "prompt-001", text: "帮我画 Z1 和 Z2 在 0H 到 4H 的 IDSS@500V 对比图" },
      { id: "prompt-002", text: "只保留幸存器件，不要中位数" },
      { id: "prompt-003", text: "找出正向和反向栅极电流都偏大的器件" }
    ]
  }
};

export const MOCK_PROJECT_CHARTS = {
  "project-357": {
    groups: [
      {
        key: "distribution",
        title: "静态分布类",
        templates: ["0H Ron 分布图", "0H Vth 分布图", "0H 高压漏电分布图"]
      },
      {
        key: "pair",
        title: "0H→4H 配对类",
        templates: ["Ron 变化图", "IgssF 变化图", "IDSS@500V 变化图"]
      },
      {
        key: "trajectory",
        title: "幸存器件轨迹类",
        templates: ["Ron 轨迹", "Vth 轨迹", "多变量总览轨迹"]
      }
    ],
    recentCharts: ["Z1 组 0H→4H IDSS@500V 对比图", "幸存器件多变量轨迹概览"]
  }
};

export const MOCK_PROJECT_REPORTS = {
  "project-357": {
    options: [
      { id: "summary", title: "一页结论摘要", description: "适合组会或阶段汇报的快速结论页。" },
      { id: "ppt-speech", title: "PPT 讲稿", description: "围绕图表页顺序自动生成逐页讲稿。" },
      { id: "qa-pack", title: "答辩问答稿", description: "生成导师可能追问与参考回答。" }
    ],
    previewTitle: "#357 批次阶段汇报草案",
    previewSummary: "当前摘要会围绕 0H 风险、0H→4H 早期劣化、高压漏电差异与后续验证建议展开。"
  }
};

export function getMockProjectById(projectId) {
  return MOCK_PROJECTS.find((project) => project.id === projectId) || null;
}

export function buildProjectNavigation(projectId) {
  const tabs = [
    { key: "overview", label: "概览", href: `#/projects/${projectId}/overview` },
    { key: "data", label: "数据", href: `#/projects/${projectId}/data` },
    { key: "rules", label: "规则", href: `#/projects/${projectId}/rules` },
    { key: "analysis", label: "分析", href: `#/projects/${projectId}/analysis` },
    { key: "charts", label: "图表", href: `#/projects/${projectId}/charts` },
    { key: "reports", label: "报告", href: `#/projects/${projectId}/reports` }
  ];

  const modules = [
    { key: "workbench", label: "工作台", href: "#/" },
    { key: "projects", label: "项目", href: "#/projects" },
    { key: "data", label: "数据", href: `#/projects/${projectId}/data` },
    { key: "rules", label: "规则", href: `#/projects/${projectId}/rules` },
    { key: "analysis", label: "分析", href: `#/projects/${projectId}/analysis` },
    { key: "charts", label: "图表", href: `#/projects/${projectId}/charts` },
    { key: "reports", label: "报告", href: `#/projects/${projectId}/reports` }
  ];

  return {
    projectId,
    tabs,
    modules
  };
}

export function getMockProjectDataset(projectId) {
  return MOCK_PROJECT_DATASETS[projectId] || {
    files: [],
    records: [],
    cleaning: []
  };
}

export function getMockProjectAnalysis(projectId) {
  return MOCK_PROJECT_ANALYSIS[projectId] || {
    filters: [],
    insights: [],
    prompts: []
  };
}

export function getMockProjectCharts(projectId) {
  return MOCK_PROJECT_CHARTS[projectId] || {
    groups: [],
    recentCharts: []
  };
}

export function getMockProjectReports(projectId) {
  return MOCK_PROJECT_REPORTS[projectId] || {
    options: [],
    previewTitle: "",
    previewSummary: ""
  };
}
