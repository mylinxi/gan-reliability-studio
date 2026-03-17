window.GAN_STUDIO_CONFIG = {
  projectName: "GaN 功率器件可靠性分析助手",
  expertSignals: [
    "追踪主键默认采用 应力组 + 型号 + 片编号 + OP 编号。",
    "同一器件同一时间点的重复测试不做平均，而是保留更接近真实状态的一次。",
    "Ron 只作为核心指标之一，必须与 Vth、IgssF、IgssR、IDSS 联合判定。",
    "0H 初始静态阶段就要识别风险，不能把问题全部归因于后续老化。",
    "0H→4H 默认是关键窗口，图表和结论优先围绕这段时间组织。"
  ],
  workflow: [
    {
      step: "01",
      title: "原始 Excel 导入",
      copy: "识别应力组、型号、片编号、老化时间点和 OP 编号，把分散文件统一成可追踪记录。"
    },
    {
      step: "02",
      title: "重复数据治理",
      copy: "对同一器件同一时间点的复测记录进行去重，不做平均，并保留处理说明。"
    },
    {
      step: "03",
      title: "0H 初始风险筛查",
      copy: "在器件尚未进入长时老化前，先检查 Ron、Vth、Igss、IDSS 的异常征兆。"
    },
    {
      step: "04",
      title: "0H 到 4H 早期劣化",
      copy: "默认把前 4 小时作为关键窗口，重点分析参数变化量、变化倍数和先恶化变量。"
    },
    {
      step: "05",
      title: "失效类型标签化",
      copy: "把异常分为高 Ron、栅漏偏大、关态漏电偏大、阈值负偏与复合失效，而不是混成一类。"
    },
    {
      step: "06",
      title: "汇报材料输出",
      copy: "面向 Excel 汇总、Word 报告、PPT 图表、逐页讲稿与答辩问答自动组织结果。"
    }
  ],
  timepoints: [
    { key: "0H", hours: 0 },
    { key: "4H", hours: 4 },
    { key: "47H", hours: 47 },
    { key: "164H", hours: 164 },
    { key: "210H", hours: 210 }
  ],
  groupProfiles: {
    Z1: {
      title: "Z1 组",
      stress: "HTRB 400V / 150C",
      note: "更容易同时看到导通退化与栅极泄漏的协同变化。"
    },
    Z2: {
      title: "Z2 组",
      stress: "HTRB 500V / 175C",
      note: "更适合拉开关态漏电与阈值漂移的风险差异。"
    }
  },
  modelCatalog: {
    "GNX650-A": {
      title: "GNX650-A",
      subtitle: "650V 首版平台",
      note: "首版 650V 结构，用来对比初始静态离群和早期漂移。",
      tone: "model-sea"
    },
    "GNX650-B": {
      title: "GNX650-B",
      subtitle: "650V 栅优化平台",
      note: "在同类器件里更适合比较栅相关泄漏与关态漏电的协同变化。",
      tone: "model-amber"
    },
    "GNX700-R": {
      title: "GNX700-R",
      subtitle: "700V 耐压强化平台",
      note: "耐压提升版本，重点观察高压关态漏电和阈值负偏的表现。",
      tone: "model-slate"
    }
  },
  deviceMeta: {
    "Z1|OP01": { model: "GNX650-A", chipNo: "CHIP-11" },
    "Z1|OP02": { model: "GNX650-A", chipNo: "CHIP-11" },
    "Z1|OP03": { model: "GNX650-B", chipNo: "CHIP-12" },
    "Z1|OP04": { model: "GNX650-B", chipNo: "CHIP-13" },
    "Z1|OP05": { model: "GNX650-B", chipNo: "CHIP-13" },
    "Z2|OP01": { model: "GNX650-B", chipNo: "CHIP-21" },
    "Z2|OP02": { model: "GNX650-B", chipNo: "CHIP-21" },
    "Z2|OP03": { model: "GNX700-R", chipNo: "CHIP-22" },
    "Z2|OP04": { model: "GNX700-R", chipNo: "CHIP-23" },
    "Z2|OP05": { model: "GNX700-R", chipNo: "CHIP-23" }
  },
  metricMeta: {
    ron: { label: "Ron", unit: "mOhm", worse: "high", decimals: 1 },
    vth: { label: "Vth", unit: "V", worse: "low", decimals: 2 },
    igssF: { label: "IgssF @ 4V", unit: "uA", worse: "high", decimals: 2 },
    igssR: { label: "IgssR @ -1V", unit: "uA", worse: "high", decimals: 2 },
    idss300: { label: "IDSS @ 300V", unit: "uA", worse: "high", decimals: 2 },
    idss500: { label: "IDSS @ 500V", unit: "uA", worse: "high", decimals: 2 }
  },
  pairMetrics: ["ron", "igssF", "igssR", "idss300", "idss500", "vth"],
  trajectoryMetrics: ["ron", "igssF", "idss500", "vth"],
  rules: {
    riskBands: {
      critical: 80,
      watch: 50
    },
    ron: {
      outlierMargin: 18,
      iqrFactor: 1.35
    },
    vth: {
      absoluteFloor: 1.25,
      medianShift: 0.22,
      earlyDrop: 0.16
    },
    igssF: {
      attention: 3.2,
      critical: 8.0
    },
    igssR: {
      attention: 0.45,
      critical: 1.5
    },
    idss300: {
      attention: 1.8,
      critical: 4.5
    },
    idss500: {
      attention: 4.5,
      critical: 12.0
    },
    earlyWindow: {
      from: "0H",
      to: "4H",
      ronRatio: 1.18,
      gateRatio: 1.8,
      offRatio: 2.2
    },
    weights: {
      ronOutlier: 28,
      vthShift: 20,
      gateLeak: 22,
      offStateLeak: 22,
      earlyWindow: 24,
      compositeBonus: 14
    }
  },
  taxonomy: [
    {
      key: "composite",
      label: "复合失效",
      description: "Ron、Vth、栅漏与关态漏电出现多变量异常，优先解释为主通道退化与寄生泄漏增强并存。"
    },
    {
      key: "highRon",
      label: "高 Ron 型异常",
      description: "导通路径明显偏离同批主分布，通常需要优先回看初始静态与前 4 小时劣化。"
    },
    {
      key: "gateLeak",
      label: "栅漏偏大型异常",
      description: "IgssF 或 IgssR 明显偏大，提示栅相关泄漏路径增强。"
    },
    {
      key: "offLeak",
      label: "关态漏电偏大型异常",
      description: "IDSS@300V 或 500V 偏大，说明高压关态泄漏通道异常。"
    },
    {
      key: "vthShift",
      label: "阈值负偏型异常",
      description: "Vth 相对同批主群体明显偏低，或在 0H 到 4H 出现快速负向漂移。"
    },
    {
      key: "earlyWarning",
      label: "早期漂移预警",
      description: "0H 初始值不算极端，但在前 4 小时就出现快速漂移，需优先复测。"
    },
    {
      key: "stable",
      label: "稳定幸存",
      description: "0H 静态与 0H→4H 变化保持平稳，可进入长期轨迹观察。"
    }
  ],
  ruleCards: [
    {
      title: "去重策略",
      lines: [
        "同一器件同一时间点不做平均，保留最接近真实状态的一次。",
        "保留原始记录、清洗后数据和重复处理说明三套信息。",
        "选择依据优先考虑测量稳定性、与后续趋势连续性和工程合理性。"
      ]
    },
    {
      title: "初始风险判定",
      lines: [
        "Ron 采用同型号、同应力组内部的离群识别，不依赖单一死板阈值。",
        "Vth、IgssF、IgssR、IDSS@300V、IDSS@500V 同时参与联合判定。",
        "重点识别 0H 阶段已经带有失效征兆的器件。"
      ]
    },
    {
      title: "0H→4H 关键窗口",
      lines: [
        "默认追踪 0H 到 4H 的变化量和变化倍数。",
        "重点标记最先恶化的变量以及最早进入高风险状态的器件。",
        "Ron 变大与 Igss / IDSS 变大同时出现时，解释为复合退化而不是矛盾数据。"
      ]
    },
    {
      title: "输出模板",
      lines: [
        "汇总表要分出原始数据、清洗后数据和重复处理说明。",
        "图表默认按工程汇报风格设计，支持 Word 与 PPT 直接复用。",
        "报告结论需要兼顾结论、机理解释、导师提问与参考回答。"
      ]
    }
  ],
  reportOutputs: [
    {
      title: "Excel 汇总包",
      items: ["原始数据保留页", "清洗后数据页", "重复数据处理说明页", "器件状态标签页"]
    },
    {
      title: "Word 报告框架",
      items: ["初始静态风险结论", "0H→4H 劣化分析", "幸存器件长期轨迹", "失效机理解释"]
    },
    {
      title: "PPT 图表素材",
      items: ["0H Ron 分布图", "0H→4H 参数对比图", "幸存器件轨迹图", "失效与幸存分离图"]
    },
    {
      title: "答辩辅助输出",
      items: ["逐页讲稿", "导师可能追问", "参考回答", "后续实验建议"]
    }
  ],
  roadmap: [
    {
      title: "Excel 接入层",
      copy: "接入 SheetJS 或 Python 后端，把实际 .xlsx 文件直接解析成带型号和片编号的原始记录。"
    },
    {
      title: "规则版本库",
      copy: "把不同课题阶段的失效判据、图表风格和报告模板做成版本化配置，方便回溯。"
    },
    {
      title: "报告模板引擎",
      copy: "自动把图表、结论和机理解释写入 Word / PPT 模板，减少手工排版。"
    },
    {
      title: "AI 问答层",
      copy: "支持上传新测试批次后，自动生成结论、答辩问答与下一轮验证建议。"
    }
  ],
  duplicateLogs: [
    {
      group: "Z1",
      op: "OP01",
      time: "0H",
      kept: "R002",
      discarded: ["R001"],
      reason: "第二次复测的 Ron、Igss 与 4H 走势更连续，第一条记录疑似探针接触略松。"
    },
    {
      group: "Z1",
      op: "OP02",
      time: "0H",
      kept: "R008",
      discarded: ["R007"],
      reason: "保留更接近异常真实状态的高 Ron 初值，避免平均后把初始风险稀释。"
    },
    {
      group: "Z1",
      op: "OP03",
      time: "4H",
      kept: "R013",
      discarded: ["R012"],
      reason: "两次复测方向一致，但 R013 与 47H 的 IgssR 和 IDSS 退化趋势更自洽。"
    }
  ],
  rawRecords: [
    { id: "R001", group: "Z1", op: "OP01", time: "0H", ron: 63.4, vth: 1.74, igssF: 0.92, igssR: 0.08, idss300: 0.35, idss500: 0.88, source: "Z1_0H_run1.xlsx" },
    { id: "R002", group: "Z1", op: "OP01", time: "0H", ron: 62.7, vth: 1.75, igssF: 0.87, igssR: 0.07, idss300: 0.32, idss500: 0.82, source: "Z1_0H_run2.xlsx" },
    { id: "R003", group: "Z1", op: "OP01", time: "4H", ron: 64.1, vth: 1.73, igssF: 0.95, igssR: 0.08, idss300: 0.38, idss500: 0.91, source: "Z1_4H.xlsx" },
    { id: "R004", group: "Z1", op: "OP01", time: "47H", ron: 64.8, vth: 1.72, igssF: 1.02, igssR: 0.09, idss300: 0.40, idss500: 0.96, source: "Z1_47H.xlsx" },
    { id: "R005", group: "Z1", op: "OP01", time: "164H", ron: 65.6, vth: 1.71, igssF: 1.10, igssR: 0.10, idss300: 0.46, idss500: 1.08, source: "Z1_164H.xlsx" },
    { id: "R006", group: "Z1", op: "OP01", time: "210H", ron: 66.3, vth: 1.70, igssF: 1.18, igssR: 0.11, idss300: 0.50, idss500: 1.15, source: "Z1_210H.xlsx" },
    { id: "R007", group: "Z1", op: "OP02", time: "0H", ron: 100.8, vth: 1.61, igssF: 1.40, igssR: 0.14, idss300: 0.62, idss500: 1.40, source: "Z1_0H_retry1.xlsx" },
    { id: "R008", group: "Z1", op: "OP02", time: "0H", ron: 102.4, vth: 1.60, igssF: 1.35, igssR: 0.13, idss300: 0.60, idss500: 1.35, source: "Z1_0H_retry2.xlsx" },
    { id: "R009", group: "Z1", op: "OP02", time: "4H", ron: 145.6, vth: 1.52, igssF: 2.80, igssR: 0.30, idss300: 1.60, idss500: 4.80, source: "Z1_4H.xlsx" },
    { id: "R010", group: "Z1", op: "OP02", time: "47H", ron: 171.2, vth: 1.46, igssF: 5.40, igssR: 0.62, idss300: 3.80, idss500: 12.60, source: "Z1_47H.xlsx" },
    { id: "R011", group: "Z1", op: "OP03", time: "0H", ron: 66.8, vth: 1.68, igssF: 8.70, igssR: 1.82, idss300: 0.92, idss500: 2.20, source: "Z1_0H.xlsx" },
    { id: "R012", group: "Z1", op: "OP03", time: "4H", ron: 70.4, vth: 1.59, igssF: 14.80, igssR: 3.95, idss300: 1.85, idss500: 5.90, source: "Z1_4H_retry1.xlsx" },
    { id: "R013", group: "Z1", op: "OP03", time: "4H", ron: 71.2, vth: 1.58, igssF: 15.60, igssR: 4.18, idss300: 1.91, idss500: 6.30, source: "Z1_4H_retry2.xlsx" },
    { id: "R014", group: "Z1", op: "OP03", time: "47H", ron: 82.5, vth: 1.44, igssF: 22.70, igssR: 6.40, idss300: 3.20, idss500: 10.80, source: "Z1_47H.xlsx" },
    { id: "R015", group: "Z1", op: "OP04", time: "0H", ron: 68.1, vth: 1.69, igssF: 1.60, igssR: 0.17, idss300: 4.40, idss500: 14.20, source: "Z1_0H.xlsx" },
    { id: "R016", group: "Z1", op: "OP04", time: "4H", ron: 74.3, vth: 1.63, igssF: 2.70, igssR: 0.31, idss300: 8.90, idss500: 31.70, source: "Z1_4H.xlsx" },
    { id: "R017", group: "Z1", op: "OP04", time: "47H", ron: 88.9, vth: 1.55, igssF: 4.10, igssR: 0.50, idss300: 15.80, idss500: 48.30, source: "Z1_47H.xlsx" },
    { id: "R018", group: "Z1", op: "OP05", time: "0H", ron: 65.2, vth: 1.71, igssF: 1.02, igssR: 0.09, idss300: 0.36, idss500: 0.94, source: "Z1_0H.xlsx" },
    { id: "R019", group: "Z1", op: "OP05", time: "4H", ron: 65.8, vth: 1.70, igssF: 1.08, igssR: 0.09, idss300: 0.39, idss500: 1.00, source: "Z1_4H.xlsx" },
    { id: "R020", group: "Z1", op: "OP05", time: "47H", ron: 66.7, vth: 1.69, igssF: 1.14, igssR: 0.10, idss300: 0.42, idss500: 1.06, source: "Z1_47H.xlsx" },
    { id: "R021", group: "Z1", op: "OP05", time: "164H", ron: 67.5, vth: 1.68, igssF: 1.20, igssR: 0.11, idss300: 0.46, idss500: 1.15, source: "Z1_164H.xlsx" },
    { id: "R022", group: "Z1", op: "OP05", time: "210H", ron: 68.4, vth: 1.67, igssF: 1.28, igssR: 0.12, idss300: 0.50, idss500: 1.22, source: "Z1_210H.xlsx" },
    { id: "R023", group: "Z2", op: "OP01", time: "0H", ron: 61.8, vth: 1.79, igssF: 0.81, igssR: 0.06, idss300: 0.28, idss500: 0.74, source: "Z2_0H.xlsx" },
    { id: "R024", group: "Z2", op: "OP01", time: "4H", ron: 62.5, vth: 1.78, igssF: 0.86, igssR: 0.06, idss300: 0.30, idss500: 0.79, source: "Z2_4H.xlsx" },
    { id: "R025", group: "Z2", op: "OP01", time: "47H", ron: 63.7, vth: 1.76, igssF: 0.93, igssR: 0.07, idss300: 0.34, idss500: 0.84, source: "Z2_47H.xlsx" },
    { id: "R026", group: "Z2", op: "OP01", time: "164H", ron: 64.6, vth: 1.75, igssF: 1.00, igssR: 0.08, idss300: 0.38, idss500: 0.92, source: "Z2_164H.xlsx" },
    { id: "R027", group: "Z2", op: "OP01", time: "210H", ron: 65.4, vth: 1.74, igssF: 1.08, igssR: 0.09, idss300: 0.42, idss500: 1.00, source: "Z2_210H.xlsx" },
    { id: "R028", group: "Z2", op: "OP02", time: "0H", ron: 78.4, vth: 1.23, igssF: 3.90, igssR: 0.74, idss300: 2.20, idss500: 6.60, source: "Z2_0H.xlsx" },
    { id: "R029", group: "Z2", op: "OP02", time: "4H", ron: 96.2, vth: 1.04, igssF: 7.80, igssR: 1.48, idss300: 4.80, idss500: 14.90, source: "Z2_4H.xlsx" },
    { id: "R030", group: "Z2", op: "OP02", time: "47H", ron: 118.5, vth: 0.92, igssF: 12.60, igssR: 2.35, idss300: 8.90, idss500: 27.40, source: "Z2_47H.xlsx" },
    { id: "R031", group: "Z2", op: "OP03", time: "0H", ron: 69.1, vth: 1.67, igssF: 1.50, igssR: 0.15, idss300: 0.66, idss500: 1.82, source: "Z2_0H.xlsx" },
    { id: "R032", group: "Z2", op: "OP03", time: "4H", ron: 92.6, vth: 1.49, igssF: 5.20, igssR: 0.89, idss300: 2.60, idss500: 8.40, source: "Z2_4H.xlsx" },
    { id: "R033", group: "Z2", op: "OP03", time: "47H", ron: 126.8, vth: 1.31, igssF: 9.80, igssR: 1.70, idss300: 6.40, idss500: 21.30, source: "Z2_47H.xlsx" },
    { id: "R034", group: "Z2", op: "OP04", time: "0H", ron: 67.2, vth: 1.73, igssF: 1.22, igssR: 0.10, idss300: 0.48, idss500: 1.26, source: "Z2_0H.xlsx" },
    { id: "R035", group: "Z2", op: "OP04", time: "4H", ron: 69.1, vth: 1.71, igssF: 1.35, igssR: 0.11, idss300: 0.53, idss500: 1.39, source: "Z2_4H.xlsx" },
    { id: "R036", group: "Z2", op: "OP04", time: "47H", ron: 70.8, vth: 1.69, igssF: 1.47, igssR: 0.12, idss300: 0.58, idss500: 1.48, source: "Z2_47H.xlsx" },
    { id: "R037", group: "Z2", op: "OP04", time: "164H", ron: 72.4, vth: 1.67, igssF: 1.62, igssR: 0.14, idss300: 0.64, idss500: 1.62, source: "Z2_164H.xlsx" },
    { id: "R038", group: "Z2", op: "OP04", time: "210H", ron: 74.1, vth: 1.66, igssF: 1.78, igssR: 0.15, idss300: 0.69, idss500: 1.74, source: "Z2_210H.xlsx" },
    { id: "R039", group: "Z2", op: "OP05", time: "0H", ron: 64.4, vth: 1.76, igssF: 0.96, igssR: 0.07, idss300: 0.31, idss500: 0.86, source: "Z2_0H.xlsx" },
    { id: "R040", group: "Z2", op: "OP05", time: "4H", ron: 65.1, vth: 1.75, igssF: 1.01, igssR: 0.08, idss300: 0.35, idss500: 0.92, source: "Z2_4H.xlsx" },
    { id: "R041", group: "Z2", op: "OP05", time: "47H", ron: 66.2, vth: 1.74, igssF: 1.08, igssR: 0.08, idss300: 0.39, idss500: 0.99, source: "Z2_47H.xlsx" },
    { id: "R042", group: "Z2", op: "OP05", time: "164H", ron: 67.4, vth: 1.72, igssF: 1.14, igssR: 0.09, idss300: 0.43, idss500: 1.07, source: "Z2_164H.xlsx" },
    { id: "R043", group: "Z2", op: "OP05", time: "210H", ron: 68.2, vth: 1.71, igssF: 1.21, igssR: 0.10, idss300: 0.47, idss500: 1.16, source: "Z2_210H.xlsx" }
  ]
};
