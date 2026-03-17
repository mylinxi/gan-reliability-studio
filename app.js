const config = window.GAN_STUDIO_CONFIG;
const metricKeys = Object.keys(config.metricMeta);
const timeIndex = new Map(config.timepoints.map((item, index) => [item.key, { ...item, index }]));
const taxonomyByKey = new Map(config.taxonomy.map((item) => [item.key, item]));
const discardedIds = new Set(config.duplicateLogs.flatMap((item) => item.discarded));
const rawRecords = config.rawRecords.map((record) => enrichRecord(record));
const cleanedRecords = rawRecords.filter((record) => !discardedIds.has(record.id)).sort(sortRecords);
const recordsByDevice = groupBy(cleanedRecords, (record) => buildDeviceKey(record));
const statsBySliceTime = buildStatsBySliceTime(cleanedRecords);
const deviceSummaries = Array.from(recordsByDevice.values())
  .map((records) => analyzeDevice(records))
  .sort(sortSummariesByRisk);
const summaryByDevice = new Map(deviceSummaries.map((item) => [item.deviceKey, item]));
const modelCards = buildModelCards(deviceSummaries);
const COPILOT_TASKS = [
  {
    key: "summary",
    title: "生成批次总结",
    copy: "把当前筛选范围压缩成适合汇报开场的结论。"
  },
  {
    key: "mechanism",
    title: "解释失效机理",
    copy: "从主通道退化、栅漏和关态漏电角度组织解释。"
  },
  {
    key: "qa",
    title: "生成答辩问答",
    copy: "围绕当前范围生成导师可能追问及参考回答。"
  },
  {
    key: "speech",
    title: "生成讲稿",
    copy: "按照当前图表顺序写出一页到两页的讲稿。"
  }
];

const state = {
  pairMetric: config.pairMetrics[0],
  trajectoryMetric: config.trajectoryMetrics[0],
  modelFilter: "all",
  chipFilter: "all",
  runtime: {
    loading: true,
    configured: false,
    provider: "anthropic",
    apiBase: "",
    baseUrl: "",
    model: "",
    selectedModel: "",
    availableModels: [],
    modelsError: "",
    supportedTasks: [],
    error: ""
  },
  chatDraft: "",
  chatBusy: false,
  chatMessages: [
    createChatMessage(
      "assistant",
      "AI 对话窗口已经接入到当前网站结构。你可以直接提问，也可以用右侧快捷任务让它围绕当前筛选范围生成总结、机理解释或答辩问答。",
      { label: "系统欢迎" }
    )
  ],
  copilotBootstrapped: false
};

if (typeof document !== "undefined") {
  renderAll();
  void initializeCopilot();
}
function renderAll() {
  normalizeChipFilter();
  const context = buildViewContext();

  renderExpertRules();
  renderWorkflow();
  renderModelFilters();
  renderChipFilters();
  renderFilterStatus(context);
  renderHeroKpis(context);
  renderFocusBrief(context);
  renderModelDeck();
  renderChipDeck(context);
  renderSummaryCards(context);
  renderTaxonomy(context);
  renderFocusCards(context);
  renderInitialRiskList(context);
  renderDeviceTable(context);
  renderMetricTabs("pair-metric-tabs", config.pairMetrics, state.pairMetric, (metricKey) => {
    state.pairMetric = metricKey;
    renderAllCharts();
  });
  renderMetricTabs("trajectory-metric-tabs", config.trajectoryMetrics, state.trajectoryMetric, (metricKey) => {
    state.trajectoryMetric = metricKey;
    renderAllCharts();
  });
  renderAllCharts();
  renderDedupTable(context);
  renderDeliverables();
  renderQA(context);
  renderRuleCards();
  renderRoadmap();
}

function renderAllCharts() {
  const context = buildViewContext();
  renderRonDistribution(context);
  renderPairChart(context, state.pairMetric);
  renderTrajectoryChart(context, state.trajectoryMetric);
  renderNarratives(context);
  renderAnalysisNotes(context);
}

function buildViewContext() {
  const visibleRawRecords = rawRecords.filter(matchRecordFilters);
  const visibleRecords = cleanedRecords.filter(matchRecordFilters);
  const summaries = deviceSummaries.filter(matchSummaryFilters).sort(sortSummariesByRisk);
  const overview = buildOverview(summaries, visibleRecords, visibleRawRecords);
  const duplicateLogs = config.duplicateLogs
    .filter((item) => matchIdentityFilters(getDeviceMeta(item.group, item.op)))
    .map((item) => ({ ...item, ...getDeviceMeta(item.group, item.op) }));
  const chipCards = buildChipCards(deviceSummaries, state.modelFilter);
  const topRisk = summaries[0] || null;
  const earlyHotspot = [...summaries]
    .filter((item) => item.earlyWindow.triggered)
    .sort((left, right) => right.earlySeverity - left.earlySeverity || sortSummariesByRisk(left, right))[0] || null;
  const stableBaseline = [...summaries]
    .filter((item) => item.statusKey === "survivor")
    .sort((left, right) => right.latestHours - left.latestHours || left.riskScore - right.riskScore)[0] || null;
  const highestRonJump = [...summaries]
    .filter((item) => item.initial && item.early)
    .sort((left, right) => calculateBadnessForMetric("ron", right.initial, right.early) - calculateBadnessForMetric("ron", left.initial, left.early))[0] || null;
  const dominantModel = [...summaries].reduce((best, item) => {
    const score = (item.statusKey === "failed" ? 2 : item.statusKey === "watch" ? 1 : 0) + item.riskScore / 100;
    best.set(item.model, (best.get(item.model) || 0) + score);
    return best;
  }, new Map());
  const dominantModelKey = Array.from(dominantModel.entries()).sort((left, right) => right[1] - left[1])[0]?.[0] || null;

  return {
    visibleRawRecords,
    visibleRecords,
    summaries,
    overview,
    duplicateLogs,
    chipCards,
    topRisk,
    earlyHotspot,
    stableBaseline,
    highestRonJump,
    dominantModel: dominantModelKey,
    scopeLabel: buildScopeLabel()
  };
}

function analyzeDevice(records) {
  const ordered = [...records].sort((left, right) => getTimeHours(left.time) - getTimeHours(right.time));
  const first = ordered[0];
  const deviceKey = buildDeviceKey(first);
  const initial = ordered.find((record) => record.time === config.rules.earlyWindow.from) || ordered[0];
  const early = ordered.find((record) => record.time === config.rules.earlyWindow.to) || null;
  const latest = ordered[ordered.length - 1];
  const stats0 = statsBySliceTime.get(buildSliceKey(first, config.rules.earlyWindow.from)) || {};
  const stats4 = statsBySliceTime.get(buildSliceKey(first, config.rules.earlyWindow.to)) || {};

  const categoryFlags = {
    ron: Boolean((initial && isRonOutlier(initial, stats0.ron)) || (early && isRonOutlier(early, stats4.ron))),
    vth: Boolean((initial && isVthShift(initial, stats0.vth)) || (early && isVthShift(early, stats4.vth))),
    gate: Boolean((initial && isGateLeak(initial)) || (early && isGateLeak(early))),
    off: Boolean((initial && isOffLeak(initial)) || (early && isOffLeak(early))),
    early: false
  };

  const earlyWindow = initial && early ? detectEarlyWindow(initial, early) : { triggered: false, notes: [], severity: 0 };
  categoryFlags.early = Boolean(earlyWindow.triggered);

  const riskScore = calculateRiskScore(categoryFlags);
  const classificationKey = getClassificationKey(categoryFlags, riskScore);
  const initialSignals = buildInitialSignals(initial, stats0);
  const tags = buildTagLabels(categoryFlags, classificationKey);
  const statusKey = riskScore >= config.rules.riskBands.critical ? "failed" : riskScore >= config.rules.riskBands.watch ? "watch" : "survivor";

  return {
    deviceKey,
    group: first.group,
    groupTitle: getGroupLabel(first.group),
    stress: getGroupStress(first.group),
    model: first.model,
    chipNo: first.chipNo,
    op: first.op,
    ordered,
    initial,
    early,
    latest,
    latestHours: getTimeHours(latest.time),
    riskScore,
    classificationKey,
    statusKey,
    statusLabel: getStatusLabel(statusKey),
    initialSignals,
    tags,
    categoryFlags,
    earlyWindow,
    earlySeverity: earlyWindow.severity || 0,
    engineeringNote: buildEngineeringNote(classificationKey, categoryFlags),
    hasInitialRisk: initialSignals.length > 0
  };
}

function buildOverview(summaries, visibleRecords, visibleRawRecords) {
  return {
    rawCount: visibleRawRecords.length,
    cleanedCount: visibleRecords.length,
    modelCount: unique(summaries.map((item) => item.model)).length,
    chipCount: unique(summaries.map((item) => item.chipNo)).length,
    deviceCount: summaries.length,
    groupCount: unique(summaries.map((item) => item.group)).length,
    failedCount: summaries.filter((item) => item.statusKey === "failed").length,
    watchCount: summaries.filter((item) => item.statusKey === "watch").length,
    survivorCount: summaries.filter((item) => item.statusKey === "survivor").length,
    initialRiskCount: summaries.filter((item) => item.hasInitialRisk).length,
    earlyRiskCount: summaries.filter((item) => item.earlyWindow.triggered).length,
    compositeCount: summaries.filter((item) => item.classificationKey === "composite").length,
    latestHours: Math.max(...summaries.map((item) => item.latestHours), 0)
  };
}

function renderExpertRules() {
  setHTML(
    "expert-rules",
    `<div class="status-list">${config.expertSignals
      .map((item) => `<span class="mini-pill">${escapeHtml(item)}</span>`)
      .join("")}</div>`
  );
}

function renderWorkflow() {
  setHTML(
    "workflow-rail",
    config.workflow
      .map(
        (item) => `
          <article class="workflow-card">
            <span class="workflow-step">${escapeHtml(item.step)}</span>
            <h3>${escapeHtml(item.title)}</h3>
            <p>${escapeHtml(item.copy)}</p>
          </article>
        `
      )
      .join("")
  );
}

function renderModelFilters() {
  const buttons = [
    `<button type="button" class="filter-pill ${state.modelFilter === "all" ? "is-active" : ""}" data-model="all">全部型号 <small>${deviceSummaries.length}</small></button>`,
    ...modelCards.map(
      (item) => `<button type="button" class="filter-pill ${state.modelFilter === item.model ? "is-active" : ""}" data-model="${escapeHtml(item.model)}">${escapeHtml(item.title)} <small>${item.deviceCount}</small></button>`
    )
  ].join("");

  const root = byId("model-filter");
  if (!root) {
    return;
  }
  root.innerHTML = buttons;
  bindButtons(root, "[data-model]", (button) => {
    state.modelFilter = button.dataset.model || "all";
    normalizeChipFilter(true);
    renderAll();
  });
}

function renderChipFilters() {
  const cards = buildChipCards(deviceSummaries, state.modelFilter);
  const root = byId("chip-filter");
  if (!root) {
    return;
  }

  if (!cards.length) {
    root.innerHTML = `<div class="empty-state"><h4>当前范围没有片编号信息</h4><p>当前型号范围内暂时没有片编号信息。</p></div>`;
    return;
  }

  root.innerHTML = [
    `<button type="button" class="filter-pill ${state.chipFilter === "all" ? "is-active" : ""}" data-chip="all">全部片编号 <small>${cards.length}</small></button>`,
    ...cards.map(
      (item) => `<button type="button" class="filter-pill ${state.chipFilter === item.chipNo ? "is-active" : ""}" data-chip="${escapeHtml(item.chipNo)}">${escapeHtml(item.chipNo)} <small>${item.deviceCount}</small></button>`
    )
  ].join("");

  bindButtons(root, "[data-chip]", (button) => {
    state.chipFilter = button.dataset.chip || "all";
    renderAll();
  });
}

function renderFilterStatus(context) {
  setHTML(
    "filter-status",
    `<strong>当前范围：</strong>${escapeHtml(context.scopeLabel)}<br>共覆盖 ${context.overview.deviceCount} 颗器件、${context.overview.modelCount} 个型号、${context.overview.chipCount} 个片编号，已保留 ${context.overview.cleanedCount} 条清洗后记录。`
  );
}

function renderHeroKpis(context) {
  const cards = [
    { label: "原始记录", value: context.overview.rawCount, sub: `清洗后 ${context.overview.cleanedCount} 条` },
    { label: "可追踪器件", value: context.overview.deviceCount, sub: `跨 ${context.overview.groupCount} 个应力组` },
    { label: "型号数", value: context.overview.modelCount, sub: `片编号 ${context.overview.chipCount} 个` },
    { label: "0H 风险", value: context.overview.initialRiskCount, sub: "初始静态已带征兆" },
    { label: "4H 预警", value: context.overview.earlyRiskCount, sub: "关键窗口快速恶化" },
    { label: "复合失效", value: context.overview.compositeCount, sub: `最长追踪 ${context.overview.latestHours}H` }
  ];

  setHTML(
    "hero-kpis",
    cards
      .map(
        (item) => `
          <article class="kpi-card">
            <span class="kpi-label">${escapeHtml(item.label)}</span>
            <span class="kpi-value">${escapeHtml(String(item.value))}</span>
            <span class="kpi-sub">${escapeHtml(item.sub)}</span>
          </article>
        `
      )
      .join("")
  );
}

function renderFocusBrief(context) {
  const cards = [
    {
      title: "筛选范围",
      body: `${context.scopeLabel}。当前最适合先看 0H 初始信号，再看 0H→4H 变化。`
    },
    {
      title: "当前主导焦点",
      body: context.dominantModel ? `${getModelTitle(context.dominantModel)} 在当前范围内承载了最高的风险密度，建议优先展开。` : "当前范围尚未形成明确的型号焦点。"
    },
    {
      title: "汇报组织建议",
      body: context.topRisk ? `先讲 ${context.topRisk.group} / ${context.topRisk.model} / ${context.topRisk.chipNo} / ${context.topRisk.op}，再切到稳定幸存器件作为对照。` : "建议先恢复到更大的筛选范围，再组织 PPT 顺序。"
    }
  ];

  setHTML(
    "focus-brief",
    cards
      .map(
        (item) => `
          <article class="focus-brief-card">
            <strong>${escapeHtml(item.title)}</strong>
            <p>${escapeHtml(item.body)}</p>
          </article>
        `
      )
      .join("")
  );
}

function renderModelDeck() {
  const root = byId("model-deck");
  if (!root) {
    return;
  }

  root.innerHTML = modelCards
    .map((item) => {
      const active = state.modelFilter === item.model;
      const muted = state.modelFilter !== "all" && !active;
      return `
        <article class="model-card ${active ? "is-active" : ""} ${muted ? "is-muted" : ""}">
          <div class="card-title-row">
            <div>
              <p class="card-subtitle">${escapeHtml(item.subtitle)}</p>
              <h4>${escapeHtml(item.title)}</h4>
            </div>
            <span class="tone-chip ${escapeHtml(item.toneClass)}">${escapeHtml(item.groupText)}</span>
          </div>
          <p class="risk-copy">${escapeHtml(item.note)}</p>
          <div class="metric-grid">
            <div class="metric-box"><span class="metric-name">器件数</span><span class="metric-value">${item.deviceCount}</span></div>
            <div class="metric-box"><span class="metric-name">片编号</span><span class="metric-value">${item.chipCount}</span></div>
            <div class="metric-box"><span class="metric-name">高风险</span><span class="metric-value">${item.failedCount}</span></div>
            <div class="metric-box"><span class="metric-name">0H 风险</span><span class="metric-value">${item.initialRiskCount}</span></div>
          </div>
          <div class="card-meta">
            <span class="small-copy">${escapeHtml(item.stressDigest)}</span>
            <button type="button" class="deck-action ${active ? "is-active" : ""}" data-model-card="${escapeHtml(item.model)}">${active ? "已聚焦" : "聚焦此型号"}</button>
          </div>
        </article>
      `;
    })
    .join("");

  bindButtons(root, "[data-model-card]", (button) => {
    state.modelFilter = button.dataset.modelCard || "all";
    normalizeChipFilter(true);
    renderAll();
  });
}

function renderChipDeck(context) {
  const root = byId("chip-deck");
  if (!root) {
    return;
  }

  if (!context.chipCards.length) {
    root.innerHTML = createEmptyState("当前范围没有片编号信息", "当前型号范围内暂时没有片编号信息。");
    return;
  }

  root.innerHTML = context.chipCards
    .map((item) => {
      const active = state.chipFilter === item.chipNo;
      const muted = state.chipFilter !== "all" && !active;
      return `
        <article class="chip-card ${active ? "is-active" : ""} ${muted ? "is-muted" : ""}">
          <div class="card-title-row">
            <div>
              <p class="card-subtitle">${escapeHtml(item.model)}</p>
              <h4>${escapeHtml(item.chipNo)}</h4>
            </div>
            <span class="status-pill ${getStatusToneClass(item.worstStatus)}">${escapeHtml(getStatusLabel(item.worstStatus))}</span>
          </div>
          <p class="risk-copy">${escapeHtml(item.note)}</p>
          <div class="card-stats">
            <span class="mini-pill">器件 ${item.deviceCount}</span>
            <span class="mini-pill">0H 风险 ${item.initialRiskCount}</span>
            <span class="mini-pill">4H 预警 ${item.earlyRiskCount}</span>
          </div>
          <div class="card-meta">
            <span class="small-copy">${escapeHtml(item.groupText)}</span>
            <button type="button" class="deck-action ${active ? "is-active" : ""}" data-chip-card="${escapeHtml(item.chipNo)}">${active ? "已聚焦" : "查看此片"}</button>
          </div>
        </article>
      `;
    })
    .join("");

  bindButtons(root, "[data-chip-card]", (button) => {
    state.chipFilter = button.dataset.chipCard || "all";
    renderAll();
  });
}function renderSummaryCards(context) {
  const cards = [
    {
      title: "器件结论分层",
      value: `${context.overview.failedCount} / ${context.overview.watchCount} / ${context.overview.survivorCount}`,
      body: "高风险 / 观察 / 稳定幸存三层分离，避免把不同状态器件混成一个群体。"
    },
    {
      title: "去重保留率",
      value: `${context.overview.cleanedCount}/${context.overview.rawCount}`,
      body: `当前范围共有 ${context.duplicateLogs.length} 处重复记录治理点。`
    },
    {
      title: "0H 先验风险",
      value: context.overview.initialRiskCount,
      body: "这部分器件在初始静态阶段就已经带有征兆，后续分析要优先回看。"
    },
    {
      title: "关键窗口恶化",
      value: context.overview.earlyRiskCount,
      body: "0H→4H 是默认重点窗口，用于识别最早进入高风险状态的器件。"
    }
  ];

  setHTML(
    "summary-cards",
    cards
      .map(
        (item) => `
          <article class="summary-card">
            <h4>${escapeHtml(item.title)}</h4>
            <strong>${escapeHtml(String(item.value))}</strong>
            <p>${escapeHtml(item.body)}</p>
          </article>
        `
      )
      .join("")
  );
}

function renderTaxonomy(context) {
  const counts = context.summaries.reduce((map, item) => {
    map.set(item.classificationKey, (map.get(item.classificationKey) || 0) + 1);
    return map;
  }, new Map());

  const cards = config.taxonomy
    .filter((item) => counts.get(item.key) || item.key === "stable")
    .map(
      (item) => `
        <article class="taxonomy-card">
          <div class="card-topline">
            <h4>${escapeHtml(item.label)}</h4>
            <span class="count">${counts.get(item.key) || 0}</span>
          </div>
          <p>${escapeHtml(item.description)}</p>
        </article>
      `
    )
    .join("");

  setHTML(
    "taxonomy-list",
    cards || createEmptyState("当前范围没有失效标签", "请切换到包含更多器件的范围后再查看图谱。")
  );
}

function renderFocusCards(context) {
  const cards = [
    context.topRisk
      ? renderFocusCard(
          "当前最危险器件",
          context.topRisk,
          `${context.topRisk.op} 在 ${context.topRisk.model} / ${context.topRisk.chipNo} 下呈现出最高综合风险，建议作为汇报开场样本。`
        )
      : renderStaticCard("当前最危险器件", "当前范围没有明显高风险器件。"),
    context.earlyHotspot
      ? renderFocusCard(
          "最早恶化器件",
          context.earlyHotspot,
          `${context.earlyHotspot.earlyWindow.notes.join("；")}。这颗器件适合用来说明 0H→4H 为什么是关键窗口。`
        )
      : renderStaticCard("最早恶化器件", "当前范围没有完整的前 4 小时恶化样本。"),
    context.stableBaseline
      ? renderFocusCard(
          "稳定基线器件",
          context.stableBaseline,
          `${context.stableBaseline.op} 适合作为对照组，帮助解释哪些变化才算真正偏离主趋势。`
        )
      : renderStaticCard("稳定基线器件", "当前范围没有稳定幸存器件。")
  ];

  setHTML("focus-cards", cards.join(""));
}

function renderInitialRiskList(context) {
  const candidates = context.summaries.filter((item) => item.hasInitialRisk).sort(sortSummariesByRisk);
  if (!candidates.length) {
    setHTML("initial-risk-list", createEmptyState("当前范围没有早期风险样本", "可以切回全部型号，查看 0H 和前 4 小时的风险分层。"));
    return;
  }

  setHTML(
    "initial-risk-list",
    candidates
      .slice(0, 6)
      .map(
        (item) => `
          <article class="risk-item">
            <div class="risk-meta">
              <div>
                <h4>${escapeHtml(item.group)} / ${escapeHtml(item.model)} / ${escapeHtml(item.chipNo)} / ${escapeHtml(item.op)}</h4>
                <span class="cell-sub">${escapeHtml(item.statusLabel)} · 风险分 ${item.riskScore}</span>
              </div>
              <span class="status-pill ${getStatusToneClass(item.statusKey)}">${escapeHtml(taxonomyByKey.get(item.classificationKey)?.label || item.classificationKey)}</span>
            </div>
            <p class="risk-copy">${escapeHtml(item.initialSignals.join("；"))}</p>
            <div class="tag-list">${item.tags.map((tag) => `<span class="tag-pill">${escapeHtml(tag)}</span>`).join("")}</div>
          </article>
        `
      )
      .join("")
  );
}

function renderDeviceTable(context) {
  const root = byId("device-table-body");
  if (!root) {
    return;
  }

  if (!context.summaries.length) {
    root.innerHTML = createTableEmptyRow(9, "当前范围没有器件记录", "请放宽筛选条件后再查看器件追踪总览。");
    return;
  }

  root.innerHTML = context.summaries
    .map((item) => {
      const initialSignal = item.initialSignals[0] || "0H 未发现显著异常";
      const earlySignal = item.earlyWindow.notes[0] || "前 4 小时变化平稳";
      return `
        <tr>
          <td><span class="cell-title">${escapeHtml(item.groupTitle)}</span><span class="cell-sub">${escapeHtml(item.stress)}</span></td>
          <td><span class="cell-title">${escapeHtml(item.model)}</span><span class="cell-sub">${escapeHtml(getModelSubtitle(item.model))}</span></td>
          <td><span class="cell-title">${escapeHtml(item.chipNo)}</span></td>
          <td><span class="cell-title">${escapeHtml(item.op)}</span><span class="cell-sub">${escapeHtml(item.deviceKey)}</span></td>
          <td><span class="status-pill ${getStatusToneClass(item.statusKey)}">${escapeHtml(item.statusLabel)}</span><span class="cell-sub">风险分 ${item.riskScore}</span></td>
          <td>${item.tags.map((tag) => `<span class="tag-pill">${escapeHtml(tag)}</span>`).join("")}</td>
          <td>${escapeHtml(initialSignal)}</td>
          <td>${escapeHtml(earlySignal)}</td>
          <td><span class="cell-title">${escapeHtml(item.latest.time)}</span><span class="cell-sub">${escapeHtml(item.engineeringNote)}</span></td>
        </tr>
      `;
    })
    .join("");
}

function renderRonDistribution(context) {
  const records0 = context.visibleRecords
    .filter((record) => record.time === config.rules.earlyWindow.from)
    .sort((left, right) => left.ron - right.ron);

  if (!records0.length) {
    setHTML("ron-distribution", createEmptyState("当前范围没有 0H 记录", "因此无法绘制 0H Ron 分布图。"));
    return;
  }

  const maxRon = Math.max(...records0.map((record) => record.ron), 1);
  const legend = `
    <div class="bar-legend">
      <span class="legend-item"><span class="legend-dot tone-critical"></span>高风险</span>
      <span class="legend-item"><span class="legend-dot tone-watch"></span>观察</span>
      <span class="legend-item"><span class="legend-dot tone-calm"></span>稳定</span>
    </div>
  `;
  const strip = records0
    .map((record) => {
      const summary = summaryByDevice.get(buildDeviceKey(record));
      const tone = getStatusToneClass(summary?.statusKey || "survivor");
      const height = Math.max(14, Math.round((record.ron / maxRon) * 100));
      return `
        <article class="bar-card">
          <div class="bar-visual">
            <span class="bar-value">${formatValue("ron", record.ron)}</span>
            <div class="bar-fill ${tone}" style="height: ${height}%;"></div>
          </div>
          <div>
            <div class="bar-label">${escapeHtml(record.op)}</div>
            <div class="bar-caption">${escapeHtml(record.group)} · ${escapeHtml(record.model)} · ${escapeHtml(record.chipNo)}</div>
          </div>
        </article>
      `;
    })
    .join("");

  setHTML("ron-distribution", `${legend}<div class="bar-strip">${strip}</div>`);
}

function renderPairChart(context, metricKey) {
  const pairs = context.summaries
    .filter((item) => item.initial && item.early)
    .sort((left, right) => calculateBadnessForMetric(metricKey, right.initial, right.early) - calculateBadnessForMetric(metricKey, left.initial, left.early));

  if (!pairs.length) {
    setHTML("pair-chart", createEmptyState("当前范围没有 0H→4H 配对数据", "切回更大的范围后可以比较早期劣化。"));
    return;
  }

  const maxValue = Math.max(...pairs.flatMap((item) => [item.initial[metricKey], item.early[metricKey]]), 1);
  setHTML(
    "pair-chart",
    pairs
      .slice(0, 8)
      .map((item) => {
        const initialWidth = Math.max(4, (item.initial[metricKey] / maxValue) * 100);
        const earlyWidth = Math.max(4, (item.early[metricKey] / maxValue) * 100);
        const deltaTone = getDeltaTone(metricKey, item.initial[metricKey], item.early[metricKey]);
        return `
          <article class="pair-row">
            <div class="pair-meta">
              <div>
                <h4>${escapeHtml(item.op)}</h4>
                <span class="cell-sub">${escapeHtml(item.group)} · ${escapeHtml(item.model)} · ${escapeHtml(item.chipNo)}</span>
              </div>
            </div>
            <div class="pair-rail">
              <div>
                <div class="card-meta"><span class="mini-label">0H</span><span class="mini-label">${formatValue(metricKey, item.initial[metricKey])}</span></div>
                <div class="pair-bar-track"><div class="pair-bar initial" style="width: ${initialWidth}%;"></div></div>
              </div>
              <div>
                <div class="card-meta"><span class="mini-label">4H</span><span class="mini-label">${formatValue(metricKey, item.early[metricKey])}</span></div>
                <div class="pair-bar-track"><div class="pair-bar early" style="width: ${earlyWidth}%;"></div></div>
              </div>
            </div>
            <div class="pair-values">
              <span class="status-pill ${getStatusToneClass(item.statusKey)}">${escapeHtml(item.statusLabel)}</span>
              <span class="delta-badge status-pill ${deltaTone}">${escapeHtml(formatPairDelta(metricKey, item.initial[metricKey], item.early[metricKey]))}</span>
            </div>
          </article>
        `;
      })
      .join("")
  );
}

function renderTrajectoryChart(context, metricKey) {
  const survivors = context.summaries
    .filter((item) => item.statusKey === "survivor" && item.ordered.length > 2)
    .sort((left, right) => right.latestHours - left.latestHours || sortSummariesByRisk(left, right));

  if (!survivors.length) {
    setHTML("trajectory-chart", createEmptyState("当前范围没有稳定幸存器件", "因此不展示长期轨迹图。"));
    return;
  }

  const values = survivors.flatMap((item) => item.ordered.map((record) => record[metricKey]));
  const range = {
    min: Math.min(...values),
    max: Math.max(...values)
  };

  const legend = `
    <div class="trajectory-legend">
      <span class="legend-item"><span class="legend-dot" style="background: ${"#0f8a83"};"></span>中间节点</span>
      <span class="legend-item"><span class="legend-dot" style="background: ${"#cb6a3d"};"></span>最新时间点</span>
    </div>
  `;

  setHTML(
    "trajectory-chart",
    `${legend}${survivors
      .slice(0, 6)
      .map(
        (item) => `
          <article class="trajectory-row">
            <div class="trajectory-meta">
              <div>
                <h4>${escapeHtml(item.op)} · ${escapeHtml(item.chipNo)}</h4>
                <span class="cell-sub">${escapeHtml(item.group)} · ${escapeHtml(item.model)} · 最新 ${escapeHtml(item.latest.time)}</span>
              </div>
              <span class="status-pill ${getStatusToneClass(item.statusKey)}">${escapeHtml(item.statusLabel)}</span>
            </div>
            <div class="spark-wrap">
              ${buildSparkline(item.ordered, metricKey, range)}
            </div>
          </article>
        `
      )
      .join("")}`
  );
}

function renderNarratives(context) {
  const cards = [
    {
      title: "最大 Ron 跃迁",
      body: context.highestRonJump
        ? `${context.highestRonJump.group} / ${context.highestRonJump.model} / ${context.highestRonJump.chipNo} / ${context.highestRonJump.op} 在 0H→4H 的 Ron 变化最剧烈，适合用来说明前 4 小时的窗口价值。`
        : "当前范围没有完整的 0H→4H 配对样本。"
    },
    {
      title: "高风险解释",
      body: context.topRisk
        ? `${context.topRisk.op} 的主导判断是“${taxonomyByKey.get(context.topRisk.classificationKey)?.label || context.topRisk.classificationKey}”，工程解释为 ${context.topRisk.engineeringNote}。`
        : "当前范围没有结论输出，请切换型号或片编号后再查看工程解释。"
    },
    {
      title: "对照基线",
      body: context.stableBaseline
        ? `${context.stableBaseline.group} / ${context.stableBaseline.model} / ${context.stableBaseline.chipNo} / ${context.stableBaseline.op} 可以作为稳定样本，帮助解释哪些变化才算真正偏离。`
        : "建议先扩展筛选范围，再组织汇报顺序。"
    }
  ];

  setHTML(
    "narrative-output",
    cards
      .map(
        (item) => `
          <article class="narrative-card">
            <h4>${escapeHtml(item.title)}</h4>
            <p class="focus-body">${escapeHtml(item.body)}</p>
          </article>
        `
      )
      .join("")
  );
}

function renderAnalysisNotes(context) {
  const notes = [
    {
      title: "当前分析范围",
      body: `${context.scopeLabel}。当前范围共有 ${context.overview.deviceCount} 颗器件，建议先讲 0H 初始风险，再转入 0H→4H。`
    },
    {
      title: "型号焦点",
      body: context.dominantModel ? `${getModelTitle(context.dominantModel)} 是当前范围内的风险重心，适合先展开其片编号差异。` : "当前范围尚未形成明确的型号焦点。"
    },
    {
      title: "复合退化解释",
      body: "Ron 变大、Igss 变大、IDSS 变大并不矛盾，应解释为主导通路径退化与寄生泄漏通道增强并存。"
    },
    {
      title: "去重备注",
      body: context.duplicateLogs.length ? `当前范围包含 ${context.duplicateLogs.length} 处重复测试治理点，汇报时应保留去重依据。` : "当前范围没有备注，请切换到更大的范围后再查看备注。"
    }
  ];

  setHTML(
    "analysis-notes",
    notes
      .map(
        (item) => `
          <article class="note-card">
            <strong>${escapeHtml(item.title)}</strong>
            <p class="focus-body">${escapeHtml(item.body)}</p>
          </article>
        `
      )
      .join("")
  );
}

function renderDedupTable(context) {
  const root = byId("dedup-table-body");
  if (!root) {
    return;
  }

  if (!context.duplicateLogs.length) {
    root.innerHTML = createTableEmptyRow(5, "当前筛选范围没有重复记录", "说明当前范围暂时没有需要展示的去重说明。", true);
    return;
  }

  root.innerHTML = context.duplicateLogs
    .map(
      (item) => `
        <tr>
          <td><span class="cell-title">${escapeHtml(item.group)} / ${escapeHtml(item.model)} / ${escapeHtml(item.chipNo)} / ${escapeHtml(item.op)}</span></td>
          <td>${escapeHtml(item.time)}</td>
          <td>${escapeHtml(item.kept)}</td>
          <td>${escapeHtml(item.discarded.join(", "))}</td>
          <td>${escapeHtml(item.reason)}</td>
        </tr>
      `
    )
    .join("");
}

function renderDeliverables() {
  setHTML(
    "deliverables",
    config.reportOutputs
      .map(
        (item) => `
          <article class="deliverable-card">
            <h4>${escapeHtml(item.title)}</h4>
            <ul>
              ${item.items.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}
            </ul>
          </article>
        `
      )
      .join("")
  );
}

function renderQA(context) {
  const qa = [
    {
      question: "为什么不能只看 Ron 判断失效？",
      answer: "因为这批器件同时存在主通道退化和泄漏通道增强，Ron 只是核心指标之一，必须联合 Vth、IgssF、IgssR、IDSS 一起判。"
    },
    {
      question: "为什么 0H 和 4H 要单独拿出来讲？",
      answer: context.earlyHotspot ? `${context.earlyHotspot.op} 说明很多异常在 0H 已有征兆，且 0H→4H 就会快速恶化，所以这段窗口最能体现早期退化。` : "因为很多器件不是老化后才出问题，而是在初始静态和前 4 小时就已经能看出风险趋势。"
    },
    {
      question: "当前范围最值得导师追问的点是什么？",
      answer: context.topRisk ? `${context.topRisk.model} / ${context.topRisk.chipNo} 下的 ${context.topRisk.op} 值得重点追问，它把高 Ron、泄漏和早期漂移的工程解释集中体现出来。` : "当前范围没有明显高风险器件，更适合作为稳定基线或方法展示。"
    }
  ];

  setHTML(
    "qa-board",
    qa
      .map(
        (item) => `
          <article class="qa-card">
            <h4>${escapeHtml(item.question)}</h4>
            <p>${escapeHtml(item.answer)}</p>
          </article>
        `
      )
      .join("")
  );
}

function renderRuleCards() {
  setHTML(
    "rule-cards",
    config.ruleCards
      .map(
        (item) => `
          <article class="rule-card">
            <h4>${escapeHtml(item.title)}</h4>
            <ul>
              ${item.lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}
            </ul>
          </article>
        `
      )
      .join("")
  );
}

function renderRoadmap() {
  setHTML(
    "roadmap-list",
    config.roadmap
      .map(
        (item) => `
          <article class="roadmap-card">
            <h4>${escapeHtml(item.title)}</h4>
            <p>${escapeHtml(item.copy)}</p>
          </article>
        `
      )
      .join("")
  );
}

function renderCopilot(context) {
  const messagesRoot = byId("copilot-messages");
  const runtimeRoot = byId("copilot-runtime");
  const tasksRoot = byId("copilot-task-buttons");
  const scopeRoot = byId("copilot-context");
  const input = byId("copilot-input");
  const form = byId("copilot-form");
  const resetButton = byId("copilot-reset");

  if (!messagesRoot || !runtimeRoot || !tasksRoot || !scopeRoot || !input || !form || !resetButton) {
    return;
  }

  messagesRoot.innerHTML = [
    ...state.chatMessages.map((message) => renderChatMessage(message)),
    ...(state.chatBusy ? [renderThinkingMessage()] : [])
  ].join("");
  runtimeRoot.innerHTML = buildCopilotRuntimeMarkup();
  tasksRoot.innerHTML = COPILOT_TASKS.map((task) => renderTaskButton(task)).join("");
  scopeRoot.innerHTML = buildCopilotScopeMarkup(context);
  input.value = state.chatDraft;
  input.disabled = state.chatBusy;

  bindButtons(runtimeRoot, "[data-model-choice]", (button) => {
    state.runtime.selectedModel = button.dataset.modelChoice || state.runtime.model || "";
    renderCopilot(buildViewContext());
  });

  bindButtons(tasksRoot, "[data-copilot-task]", async (button) => {
    await handleCopilotTask(button.dataset.copilotTask, buildViewContext());
  });

  resetButton.disabled = state.chatBusy;
  resetButton.onclick = () => {
    resetCopilotConversation();
    renderCopilot(buildViewContext());
  };

  input.oninput = (event) => {
    state.chatDraft = event.target.value;
  };

  form.onsubmit = async (event) => {
    event.preventDefault();
    await handleCopilotSubmit(buildViewContext());
  };

  messagesRoot.scrollTop = messagesRoot.scrollHeight;
}

async function initializeCopilot() {
  if (state.copilotBootstrapped) {
    return;
  }
  state.copilotBootstrapped = true;

  try {
    const runtime = await discoverRuntime();
    const defaultModel = runtime.payload.ai?.model || "";

    state.runtime = {
      loading: false,
      configured: Boolean(runtime.payload.ai?.configured),
      provider: runtime.payload.ai?.provider || "anthropic",
      apiBase: runtime.apiBase,
      baseUrl: runtime.payload.ai?.baseUrl || "",
      model: defaultModel,
      selectedModel: defaultModel,
      availableModels: [],
      modelsError: "",
      supportedTasks: Array.isArray(runtime.payload.supportedTasks) ? runtime.payload.supportedTasks : [],
      error: runtime.payload.ai?.configured
        ? ""
        : "已经连到本地后端，但当前 AI 上游不可用，常见原因是中转返回 503 或账号池为空。"
    };

    await loadCopilotModels(runtime.apiBase);

    if (isLocalFileMode() || runtime.apiBase !== getWindowLocationOrigin()) {
      state.chatMessages = [
        ...state.chatMessages,
        createChatMessage(
          "status",
          `我已经自动连接到本地后端 ${runtime.apiBase}。如果你是直接双击打开页面，也可以继续正常使用聊天窗口。`,
          { label: "连接提示" }
        )
      ];
    }

    if (!runtime.payload.ai?.configured) {
      state.chatMessages = [
        ...state.chatMessages,
        createChatMessage(
          "status",
          state.runtime.error,
          { label: "上游状态" }
        )
      ];
    }
  } catch (error) {
    const message = error?.message || "没有检测到可用的后端运行时。";
    state.runtime = {
      loading: false,
      configured: false,
      provider: "anthropic",
      apiBase: "",
      baseUrl: "",
      model: "",
      selectedModel: "",
      availableModels: [],
      modelsError: "",
      supportedTasks: [],
      error: message
    };
    state.chatMessages = [
      ...state.chatMessages,
      createChatMessage("status", message, { label: "连接提示" })
    ];
  }

  renderCopilot(buildViewContext());
}

async function loadCopilotModels(apiBase) {
  try {
    const response = await fetch(buildApiUrl(apiBase, "/api/ai/models"));
    const payload = await response.json().catch(() => null);

    if (!response.ok || !payload) {
      throw new Error(readApiError(payload) || `模型列表接口返回 ${response.status}`);
    }

    const availableModels = Array.isArray(payload.data)
      ? payload.data.map((item) => item.id).filter(Boolean)
      : [];

    state.runtime.availableModels = availableModels;
    state.runtime.modelsError = "";

    if (!state.runtime.selectedModel) {
      state.runtime.selectedModel = availableModels[0] || state.runtime.model || "";
    } else if (availableModels.length && !availableModels.includes(state.runtime.selectedModel)) {
      state.runtime.selectedModel = state.runtime.model || availableModels[0] || "";
    }
  } catch (error) {
    state.runtime.availableModels = state.runtime.model ? [state.runtime.model] : [];
    state.runtime.modelsError = error?.message || "模型列表加载失败。";
  }
}

async function handleCopilotSubmit(context) {
  const draft = state.chatDraft.trim();
  if (!draft || state.chatBusy) {
    return;
  }

  if (!state.runtime.apiBase) {
    state.chatMessages = [
      ...state.chatMessages,
      createChatMessage("error", state.runtime.error || buildRuntimeMissingMessage(), { label: "连接错误" })
    ];
    state.chatDraft = "";
    renderCopilot(context);
    return;
  }

  if (!state.runtime.configured) {
    state.chatMessages = [
      ...state.chatMessages,
      createChatMessage("error", state.runtime.error || "后端已连接，但当前 AI 上游不可用。", { label: "连接错误" })
    ];
    state.chatDraft = "";
    renderCopilot(context);
    return;
  }

  state.chatBusy = true;
  state.chatMessages = [...state.chatMessages, createChatMessage("user", draft, { label: "当前问题" })];
  state.chatDraft = "";
  renderCopilot(context);

  try {
    const { response, payload } = await callApi("/api/ai/chat", {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        model: getSelectedModel(),
        system: buildCopilotSystemPrompt(context),
        messages: buildConversationForApi(),
        maxTokens: 900,
        temperature: 0.2
      })
    });

    if (!response.ok) {
      throw new Error(readApiError(payload));
    }

    state.chatMessages = [
      ...state.chatMessages,
      createChatMessage("assistant", payload.text || "接口已返回，但没有返回可显示文本。", {
        label: payload.model || getSelectedModel() || "AI 回答"
      })
    ];
  } catch (error) {
    state.chatMessages = [
      ...state.chatMessages,
      createChatMessage("error", error.message || "AI 请求失败，请稍后再试。", { label: "请求失败" })
    ];
  } finally {
    state.chatBusy = false;
    renderCopilot(buildViewContext());
  }
}

async function handleCopilotTask(taskKey, context) {
  if (state.chatBusy) {
    return;
  }

  const task = COPILOT_TASKS.find((item) => item.key === taskKey);
  if (!task) {
    return;
  }

  if (!state.runtime.apiBase) {
    state.chatMessages = [
      ...state.chatMessages,
      createChatMessage("error", state.runtime.error || buildRuntimeMissingMessage(), { label: task.title })
    ];
    renderCopilot(context);
    return;
  }

  if (!state.runtime.configured) {
    state.chatMessages = [
      ...state.chatMessages,
      createChatMessage("error", state.runtime.error || "后端已连接，但当前 AI 上游不可用。", { label: task.title })
    ];
    renderCopilot(context);
    return;
  }

  state.chatBusy = true;
  state.chatMessages = [...state.chatMessages, createChatMessage("user", task.title, { label: "快捷任务" })];
  renderCopilot(context);

  try {
    const { response, payload } = await callApi("/api/ai/reliability", {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify(buildReliabilityRequestPayload(taskKey, context))
    });

    if (!response.ok) {
      throw new Error(readApiError(payload));
    }

    state.chatMessages = [
      ...state.chatMessages,
      createChatMessage("assistant", payload.text || "接口已返回，但没有返回可显示文本。", {
        label: payload.model || getSelectedModel() || task.title
      })
    ];
  } catch (error) {
    state.chatMessages = [
      ...state.chatMessages,
      createChatMessage("error", error.message || "快捷任务调用失败。", { label: task.title })
    ];
  } finally {
    state.chatBusy = false;
    renderCopilot(buildViewContext());
  }
}

function buildCopilotRuntimeMarkup() {
  const connected = Boolean(state.runtime.apiBase);
  const configured = Boolean(state.runtime.configured);
  const selectedModel = getSelectedModel();
  const statusLine = state.runtime.loading
    ? "正在检测后端运行时..."
    : configured
      ? "后端和 AI 代理已经连通。你可以切换模型后再发问。"
      : connected
        ? state.runtime.error || "后端可访问，但当前 AI 上游不可用。"
        : state.runtime.error || buildRuntimeMissingMessage();
  const toneClass = state.runtime.loading
    ? "tone-watch"
    : configured
      ? "tone-calm"
      : "tone-critical";

  return `
    <article class="runtime-card">
      <strong>当前状态</strong>
      <div class="tag-list">
        <span class="status-pill ${toneClass}">${escapeHtml(state.runtime.loading ? "检测中" : configured ? "已连接" : connected ? "上游异常" : "未连接")}</span>
        <span class="mini-pill">${escapeHtml(state.runtime.provider || "anthropic")}</span>
      </div>
      <p>${escapeHtml(statusLine)}</p>
      <p>页面 API：${escapeHtml(state.runtime.apiBase || "未发现可用后端")}</p>
      <p>上游地址：${escapeHtml(state.runtime.baseUrl || "等待后端返回运行时配置")}</p>
      <p>默认模型：${escapeHtml(state.runtime.model || "未设置")}</p>
      <p>当前已选：${escapeHtml(selectedModel || "未选择")}</p>
      <div class="model-choice-wrap">
        <span class="model-choice-title">可切换模型</span>
        <div class="model-choice-list">
          ${renderModelChoiceButtons()}
        </div>
      </div>
      ${state.runtime.modelsError ? `<p class="model-choice-error">${escapeHtml(state.runtime.modelsError)}</p>` : ""}
    </article>
  `;
}

function renderModelChoiceButtons() {
  const models = state.runtime.availableModels.length
    ? state.runtime.availableModels
    : state.runtime.model
      ? [state.runtime.model]
      : [];

  if (!models.length) {
    return `<span class="mini-pill">暂无可选模型</span>`;
  }

  return models
    .map((modelId) => {
      const active = modelId === getSelectedModel();
      return `<button type="button" class="model-choice-button ${active ? "is-active" : ""}" data-model-choice="${escapeHtml(modelId)}" ${state.chatBusy ? "disabled" : ""}>${escapeHtml(modelId)}</button>`;
    })
    .join("");
}

function buildCopilotScopeMarkup(context) {
  const highlights = [
    `当前范围：${context.scopeLabel}`,
    `可追踪器件：${context.overview.deviceCount}`,
    `0H 风险：${context.overview.initialRiskCount}`,
    `4H 预警：${context.overview.earlyRiskCount}`,
    context.topRisk ? `最高风险：${context.topRisk.group} / ${context.topRisk.model} / ${context.topRisk.chipNo} / ${context.topRisk.op}` : "当前范围没有明确的最高风险器件。"
  ];

  return `
    <article class="scope-card">
      <strong>AI 会默认围绕这些上下文回答</strong>
      <ul>
        ${highlights.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
      </ul>
    </article>
  `;
}

function renderTaskButton(task) {
  return `
    <button type="button" class="task-button" data-copilot-task="${escapeHtml(task.key)}" ${state.chatBusy ? "disabled" : ""}>
      <strong>${escapeHtml(task.title)}</strong>
      <span>${escapeHtml(task.copy)}</span>
    </button>
  `;
}

function renderChatMessage(message) {
  return `
    <article class="chat-message is-${escapeHtml(message.role)}">
      <div class="chat-meta">
        <span class="mini-pill">${escapeHtml(message.label)}</span>
        <span>${escapeHtml(message.createdAt)}</span>
      </div>
      <div class="chat-bubble">${formatChatContent(message.content)}</div>
    </article>
  `;
}

function renderThinkingMessage() {
  return `
    <article class="chat-message is-status">
      <div class="chat-meta">
        <span class="mini-pill">AI 正在整理</span>
      </div>
      <div class="chat-bubble">
        <div class="chat-placeholder">
          <span class="chat-placeholder-dot"></span>
          <span class="chat-placeholder-dot"></span>
          <span class="chat-placeholder-dot"></span>
        </div>
      </div>
    </article>
  `;
}

function resetCopilotConversation() {
  state.chatDraft = "";
  state.chatMessages = [
    createChatMessage(
      "assistant",
      "对话已经清空。你可以继续围绕当前筛选范围提问，或者直接点击右侧快捷任务。",
      { label: "系统提示" }
    )
  ];
}

function buildReliabilityRequestPayload(taskKey, context) {
  return {
    task: taskKey,
    model: getSelectedModel(),
    scope: {
      label: context.scopeLabel,
      modelFilter: state.modelFilter,
      chipFilter: state.chipFilter
    },
    overview: context.overview,
    focusDevices: context.summaries.slice(0, 5).map((item) => ({
      group: item.group,
      model: item.model,
      chipNo: item.chipNo,
      op: item.op,
      status: item.statusLabel,
      tags: item.tags,
      initialSignals: item.initialSignals,
      earlyWindow: item.earlyWindow.notes,
      note: item.engineeringNote
    })),
    observations: buildCopilotObservations(context),
    extraPrompt: "输出要适合工程汇报，不要写成泛泛而谈的聊天口吻。"
  };
}

function buildCopilotObservations(context) {
  const notes = [
    `当前筛选范围包含 ${context.overview.deviceCount} 颗器件。`,
    `0H 初始风险器件数为 ${context.overview.initialRiskCount}。`,
    `0H→4H 早期恶化器件数为 ${context.overview.earlyRiskCount}。`
  ];

  if (context.topRisk) {
    notes.push(`当前最高风险器件为 ${context.topRisk.group} / ${context.topRisk.model} / ${context.topRisk.chipNo} / ${context.topRisk.op}。`);
  }
  if (context.earlyHotspot) {
    notes.push(`前 4 小时最早恶化样本是 ${context.earlyHotspot.group} / ${context.earlyHotspot.op}。`);
  }
  if (context.stableBaseline) {
    notes.push(`稳定基线器件是 ${context.stableBaseline.group} / ${context.stableBaseline.op}。`);
  }

  return notes;
}

function buildCopilotSystemPrompt(context) {
  const focus = context.topRisk
    ? `${context.topRisk.group} / ${context.topRisk.model} / ${context.topRisk.chipNo} / ${context.topRisk.op}`
    : "当前范围暂无明确高风险器件";

  return [
    "你是 GaN 功率器件可靠性分析助手。",
    "回答时必须结合当前筛选范围，不要脱离页面上下文空谈。",
    "不能只看 Ron，要联合 Vth、IgssF、IgssR、IDSS@300V、IDSS@500V 一起判断。",
    `当前筛选范围：${context.scopeLabel}`,
    `当前可追踪器件：${context.overview.deviceCount}`,
    `0H 初始风险器件：${context.overview.initialRiskCount}`,
    `0H→4H 预警器件：${context.overview.earlyRiskCount}`,
    `当前最高风险器件：${focus}`
  ].join("\n");
}

function buildConversationForApi() {
  return state.chatMessages
    .filter((message) => message.role === "user" || message.role === "assistant")
    .slice(-12)
    .map((message) => ({
      role: message.role,
      content: message.content
    }));
}

function createChatMessage(role, content, options = {}) {
  const roleLabels = {
    user: "你的问题",
    assistant: "AI 回答",
    status: "系统提示",
    error: "请求失败"
  };

  return {
    id: `chat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    role,
    content,
    label: options.label || roleLabels[role] || "消息",
    createdAt: new Date().toLocaleTimeString("zh-CN", {
      hour: "2-digit",
      minute: "2-digit"
    })
  };
}

function formatChatContent(content) {
  return String(content)
    .split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

function readApiError(payload) {
  if (!payload?.error) {
    return "AI 请求失败，请稍后再试。";
  }

  const upstreamBody = payload.error.details?.upstreamBody;
  if (typeof upstreamBody === "string" && upstreamBody.trim()) {
    try {
      const parsed = JSON.parse(upstreamBody);
      const nestedMessage = parsed?.error?.message;
      if (nestedMessage) {
        return `AI 上游错误：${nestedMessage}`;
      }
    } catch {
      return `AI 上游错误：${upstreamBody}`;
    }
  }

  return payload.error.message || "AI 请求失败，请稍后再试。";
}

async function discoverRuntime() {
  const candidates = getApiBaseCandidates();
  let lastMessage = buildRuntimeMissingMessage();

  for (const apiBase of candidates) {
    try {
      const response = await fetch(buildApiUrl(apiBase, "/api/runtime"));
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload) {
        lastMessage = readApiError(payload) || `运行时接口返回 ${response.status}`;
        continue;
      }
      return { apiBase, payload };
    } catch (error) {
      lastMessage = error?.message || lastMessage;
    }
  }

  throw new Error(buildRuntimeMissingMessage(lastMessage));
}

async function callApi(path, options) {
  if (!state.runtime.apiBase) {
    throw new Error(buildRuntimeMissingMessage());
  }

  const response = await fetch(buildApiUrl(state.runtime.apiBase, path), options);
  const payload = await response.json().catch(() => null);
  return { response, payload };
}

function getApiBaseCandidates() {
  const candidates = [];
  const currentOrigin = getWindowLocationOrigin();

  if (currentOrigin) {
    candidates.push(currentOrigin);
  }

  candidates.push("http://127.0.0.1:3000");
  return unique(candidates);
}

function buildApiUrl(apiBase, path) {
  return `${apiBase.replace(/\/+$/, "")}${path}`;
}

function getWindowLocationOrigin() {
  if (typeof window === "undefined" || !window.location) {
    return "";
  }
  if (window.location.protocol === "file:") {
    return "";
  }
  return window.location.origin || "";
}

function isLocalFileMode() {
  return typeof window !== "undefined" && window.location?.protocol === "file:";
}

function buildRuntimeMissingMessage(lastReason) {
  const prefix = isLocalFileMode()
    ? "你现在可能是直接打开了 index.html。"
    : "当前页面没有检测到可用的后端运行时。";

  const suffix = lastReason ? ` 最近一次探测结果：${lastReason}` : "";
  return `${prefix} 请先双击 启动网站.bat，或者运行 npm.cmd start 后访问 http://127.0.0.1:3000。${suffix}`;
}

function getSelectedModel() {
  return state.runtime.selectedModel || state.runtime.model || "";
}
function renderMetricTabs(containerId, metrics, activeMetric, onSelect) {
  const root = byId(containerId);
  if (!root) {
    return;
  }

  root.innerHTML = metrics
    .map((metricKey) => {
      const meta = config.metricMeta[metricKey];
      return `<button type="button" class="metric-tab ${activeMetric === metricKey ? "is-active" : ""}" data-metric="${escapeHtml(metricKey)}">${escapeHtml(meta.label)}</button>`;
    })
    .join("");

  bindButtons(root, "[data-metric]", (button) => onSelect(button.dataset.metric));
}

function buildStatsBySliceTime(records) {
  const map = new Map();
  const slices = groupBy(records, (record) => buildSliceKey(record));

  slices.forEach((sliceRecords, key) => {
    const stats = {};
    metricKeys.forEach((metricKey) => {
      const values = sliceRecords.map((record) => record[metricKey]).filter((value) => Number.isFinite(value)).sort((left, right) => left - right);
      stats[metricKey] = {
        values,
        median: quantile(values, 0.5),
        q1: quantile(values, 0.25),
        q3: quantile(values, 0.75),
        iqr: quantile(values, 0.75) - quantile(values, 0.25)
      };
    });
    map.set(key, stats);
  });

  return map;
}

function buildModelCards(summaries) {
  return Array.from(groupBy(summaries, (item) => item.model).entries())
    .map(([model, items]) => {
      const catalog = config.modelCatalog[model] || { title: model, subtitle: "未命名平台", note: "", tone: "model-slate" };
      return {
        model,
        title: catalog.title,
        subtitle: catalog.subtitle,
        note: catalog.note,
        toneClass: getModelToneClass(model),
        groupText: unique(items.map((item) => item.group)).join(" · "),
        stressDigest: unique(items.map((item) => item.stress)).join(" / "),
        deviceCount: items.length,
        chipCount: unique(items.map((item) => item.chipNo)).length,
        failedCount: items.filter((item) => item.statusKey === "failed").length,
        watchCount: items.filter((item) => item.statusKey === "watch").length,
        survivorCount: items.filter((item) => item.statusKey === "survivor").length,
        initialRiskCount: items.filter((item) => item.hasInitialRisk).length,
        earlyRiskCount: items.filter((item) => item.earlyWindow.triggered).length,
        riskDensity:
          items.filter((item) => item.statusKey === "failed").length * 2 +
          items.filter((item) => item.statusKey === "watch").length +
          items.filter((item) => item.earlyWindow.triggered).length * 0.4
      };
    })
    .sort((left, right) => right.riskDensity - left.riskDensity || left.model.localeCompare(right.model));
}

function buildChipCards(summaries, modelFilter) {
  const filtered = summaries.filter((item) => modelFilter === "all" || item.model === modelFilter);
  return Array.from(groupBy(filtered, (item) => `${item.model}|${item.chipNo}`).entries())
    .map(([, items]) => {
      const worst = items[0];
      const worstStatus = items.some((item) => item.statusKey === "failed") ? "failed" : items.some((item) => item.statusKey === "watch") ? "watch" : "survivor";
      return {
        model: worst.model,
        chipNo: worst.chipNo,
        groupText: unique(items.map((item) => item.group)).join(" · "),
        deviceCount: items.length,
        initialRiskCount: items.filter((item) => item.hasInitialRisk).length,
        earlyRiskCount: items.filter((item) => item.earlyWindow.triggered).length,
        worstStatus,
        note: items.some((item) => item.classificationKey === "composite")
          ? "这个片编号下已出现复合退化样本，适合优先展开。"
          : worstStatus === "survivor"
            ? "这个片编号当前更接近稳定基线。"
            : "这个片编号在当前范围内已有明确风险信号。"
      };
    })
    .sort((left, right) => severityRank(right.worstStatus) - severityRank(left.worstStatus) || left.chipNo.localeCompare(right.chipNo));
}

function calculateRiskScore(flags) {
  let score = 0;
  const weights = config.rules.weights;
  const abnormalCount = [flags.ron, flags.vth, flags.gate, flags.off].filter(Boolean).length;

  if (flags.ron) score += weights.ronOutlier;
  if (flags.vth) score += weights.vthShift;
  if (flags.gate) score += weights.gateLeak;
  if (flags.off) score += weights.offStateLeak;
  if (flags.early) score += weights.earlyWindow;
  if (abnormalCount >= 2) score += weights.compositeBonus;

  return Math.min(100, score);
}

function buildInitialSignals(initial, stats) {
  if (!initial) {
    return [];
  }

  const signals = [];
  if (isRonOutlier(initial, stats.ron)) {
    signals.push("Ron 在 0H 已偏离同型号主分布");
  }
  if (isVthShift(initial, stats.vth)) {
    signals.push("Vth 在 0H 已出现明显负偏");
  }
  if (initial.igssF >= config.rules.igssF.attention || initial.igssR >= config.rules.igssR.attention) {
    signals.push("0H 栅极漏电已偏大");
  }
  if (initial.idss300 >= config.rules.idss300.attention || initial.idss500 >= config.rules.idss500.attention) {
    signals.push("0H 高压关态漏电已偏大");
  }
  return signals;
}

function buildTagLabels(flags, classificationKey) {
  const labels = [];
  if (classificationKey === "composite") labels.push(taxonomyByKey.get("composite").label);
  if (flags.ron) labels.push(taxonomyByKey.get("highRon").label);
  if (flags.gate) labels.push(taxonomyByKey.get("gateLeak").label);
  if (flags.off) labels.push(taxonomyByKey.get("offLeak").label);
  if (flags.vth) labels.push(taxonomyByKey.get("vthShift").label);
  if (flags.early && classificationKey !== "stable") labels.push(taxonomyByKey.get("earlyWarning").label);
  if (!labels.length) labels.push(taxonomyByKey.get("stable").label);
  return unique(labels);
}

function buildEngineeringNote(classificationKey, flags) {
  if (classificationKey === "composite") {
    return "主导通路径退化与寄生泄漏增强并存";
  }
  if (flags.ron) {
    return "主导通路径退化更突出";
  }
  if (flags.gate) {
    return "栅相关泄漏增强更突出";
  }
  if (flags.off) {
    return "高压关态漏电增强更突出";
  }
  if (flags.vth) {
    return "阈值负偏需要优先关注";
  }
  return "初始静态与早期窗口保持稳定";
}

function getClassificationKey(flags, riskScore) {
  const abnormalCount = [flags.ron, flags.vth, flags.gate, flags.off].filter(Boolean).length;
  if (abnormalCount >= 2) return "composite";
  if (flags.ron) return "highRon";
  if (flags.gate) return "gateLeak";
  if (flags.off) return "offLeak";
  if (flags.vth) return "vthShift";
  if (flags.early || riskScore >= config.rules.riskBands.watch) return "earlyWarning";
  return "stable";
}

function isRonOutlier(record, stats) {
  if (!record || !stats || !Number.isFinite(stats.median)) {
    return false;
  }
  const threshold = Math.max(stats.median + config.rules.ron.outlierMargin, stats.q3 + stats.iqr * config.rules.ron.iqrFactor);
  return record.ron >= threshold;
}

function isVthShift(record, stats) {
  if (!record) {
    return false;
  }
  if (record.vth <= config.rules.vth.absoluteFloor) {
    return true;
  }
  return stats && Number.isFinite(stats.median) ? stats.median - record.vth >= config.rules.vth.medianShift : false;
}

function isGateLeak(record) {
  return record ? record.igssF >= config.rules.igssF.attention || record.igssR >= config.rules.igssR.attention : false;
}

function isOffLeak(record) {
  return record ? record.idss300 >= config.rules.idss300.attention || record.idss500 >= config.rules.idss500.attention : false;
}

function detectEarlyWindow(initial, early) {
  const notes = [];
  let severity = 0;
  const safeBase = 0.01;
  const ronRatio = early.ron / Math.max(initial.ron, safeBase);
  const igssFRatio = early.igssF / Math.max(initial.igssF, safeBase);
  const igssRRatio = early.igssR / Math.max(initial.igssR, safeBase);
  const idss500Ratio = early.idss500 / Math.max(initial.idss500, safeBase);
  const vthDrop = initial.vth - early.vth;

  if (ronRatio >= config.rules.earlyWindow.ronRatio) {
    notes.push(`Ron 在 4H 相比 0H 放大到 ${ronRatio.toFixed(2)}x`);
    severity += (ronRatio - 1) * 40;
  }
  if (Math.max(igssFRatio, igssRRatio) >= config.rules.earlyWindow.gateRatio) {
    notes.push("栅极漏电在前 4 小时快速放大");
    severity += (Math.max(igssFRatio, igssRRatio) - 1) * 18;
  }
  if (idss500Ratio >= config.rules.earlyWindow.offRatio) {
    notes.push("500V 关态漏电在前 4 小时快速恶化");
    severity += (idss500Ratio - 1) * 16;
  }
  if (vthDrop >= config.rules.vth.earlyDrop) {
    notes.push(`Vth 在前 4 小时负向漂移 ${vthDrop.toFixed(2)}V`);
    severity += vthDrop * 40;
  }

  return {
    triggered: notes.length > 0,
    notes,
    severity: Math.round(severity)
  };
}

function calculateBadnessForMetric(metricKey, fromRecord, toRecord) {
  if (!fromRecord || !toRecord) {
    return 0;
  }
  const meta = config.metricMeta[metricKey];
  const fromValue = fromRecord[metricKey];
  const toValue = toRecord[metricKey];
  const denominator = Math.max(Math.abs(fromValue), 0.01);
  if (meta.worse === "low") {
    return Math.max(0, (fromValue - toValue) / denominator);
  }
  return Math.max(0, (toValue - fromValue) / denominator);
}

function formatPairDelta(metricKey, fromValue, toValue) {
  if (!Number.isFinite(fromValue) || !Number.isFinite(toValue)) {
    return "无配对数据";
  }
  if (config.metricMeta[metricKey].worse === "low") {
    const delta = toValue - fromValue;
    return `${delta >= 0 ? "+" : ""}${delta.toFixed(config.metricMeta[metricKey].decimals)} ${config.metricMeta[metricKey].unit}`;
  }
  const ratio = ((toValue - fromValue) / Math.max(Math.abs(fromValue), 0.01)) * 100;
  return `${ratio >= 0 ? "+" : ""}${ratio.toFixed(1)}%`;
}

function getDeltaTone(metricKey, fromValue, toValue) {
  const meta = config.metricMeta[metricKey];
  if (meta.worse === "low") {
    return toValue < fromValue ? "tone-critical" : "tone-calm";
  }
  return toValue > fromValue ? "tone-critical" : "tone-calm";
}

function buildSparkline(records, metricKey, range) {
  const points = records
    .map((record) => {
      const index = timeIndex.get(record.time)?.index || 0;
      const left = config.timepoints.length > 1 ? (index / (config.timepoints.length - 1)) * 100 : 0;
      const ratio = range.max === range.min ? 0.5 : (record[metricKey] - range.min) / (range.max - range.min);
      const top = 86 - ratio * 66;
      return { record, left, top };
    })
    .sort((left, right) => getTimeHours(left.record.time) - getTimeHours(right.record.time));

  const segments = points
    .slice(1)
    .map((point, index) => {
      const previous = points[index];
      const dx = point.left - previous.left;
      const dy = point.top - previous.top;
      const width = Math.sqrt(dx * dx + dy * dy);
      const angle = Math.atan2(dy, dx) * (180 / Math.PI);
      return `<span class="spark-segment" style="left:${previous.left}%; top:${previous.top}%; width:${width}%; transform: rotate(${angle}deg);"></span>`;
    })
    .join("");

  const dots = points
    .map(
      (point, index) => `<span class="spark-point ${index === points.length - 1 ? "is-last" : ""}" title="${escapeHtml(point.record.time)} ${formatValue(metricKey, point.record[metricKey])}" style="left:${point.left}%; top:${point.top}%;"></span>`
    )
    .join("");

  const scale = `
    <div class="spark-scale"><span>${formatValue(metricKey, range.min)}</span><span>${formatValue(metricKey, range.max)}</span></div>
    <div class="sparkline">${segments}${dots}</div>
    <div class="spark-times">${config.timepoints.map((item) => `<span>${escapeHtml(item.key)}</span>`).join("")}</div>
  `;

  return scale;
}

function getDeviceMeta(group, op) {
  return config.deviceMeta[`${group}|${op}`] || { model: "未命名型号", chipNo: "未命名片编号" };
}

function enrichRecord(record) {
  const meta = getDeviceMeta(record.group, record.op);
  return {
    ...record,
    model: meta.model,
    chipNo: meta.chipNo
  };
}

function buildDeviceKey(record) {
  return [record.group, record.model, record.chipNo, record.op].join("|");
}

function buildSliceKey(record, time) {
  return [record.group, record.model, time || record.time].join("|");
}

function normalizeChipFilter(reset) {
  const chips = unique(
    deviceSummaries
      .filter((item) => state.modelFilter === "all" || item.model === state.modelFilter)
      .map((item) => item.chipNo)
  );
  if (reset || !chips.includes(state.chipFilter)) {
    state.chipFilter = "all";
  }
}

function matchIdentityFilters(item) {
  const modelMatch = state.modelFilter === "all" || item.model === state.modelFilter;
  const chipMatch = state.chipFilter === "all" || item.chipNo === state.chipFilter;
  return modelMatch && chipMatch;
}

function matchRecordFilters(record) {
  return matchIdentityFilters(record);
}

function matchSummaryFilters(summary) {
  return matchIdentityFilters(summary);
}

function buildScopeLabel() {
  const modelText = state.modelFilter === "all" ? "全部型号" : getModelTitle(state.modelFilter);
  const chipText = state.chipFilter === "all" ? "全部片编号" : state.chipFilter;
  return `${modelText} / ${chipText}`;
}

function sortRecords(left, right) {
  return (
    left.group.localeCompare(right.group) ||
    left.model.localeCompare(right.model) ||
    left.chipNo.localeCompare(right.chipNo) ||
    left.op.localeCompare(right.op) ||
    getTimeHours(left.time) - getTimeHours(right.time)
  );
}

function sortSummariesByRisk(left, right) {
  return (
    right.riskScore - left.riskScore ||
    severityRank(right.statusKey) - severityRank(left.statusKey) ||
    left.group.localeCompare(right.group) ||
    left.model.localeCompare(right.model) ||
    left.chipNo.localeCompare(right.chipNo) ||
    left.op.localeCompare(right.op)
  );
}

function severityRank(statusKey) {
  if (statusKey === "failed") return 3;
  if (statusKey === "watch") return 2;
  return 1;
}

function getTimeHours(timeKey) {
  return timeIndex.get(timeKey)?.hours || 0;
}

function getGroupLabel(groupKey) {
  return config.groupProfiles[groupKey]?.title || groupKey;
}

function getGroupStress(groupKey) {
  return config.groupProfiles[groupKey]?.stress || "未定义应力条件";
}

function getModelTitle(modelKey) {
  return config.modelCatalog[modelKey]?.title || modelKey;
}

function getModelSubtitle(modelKey) {
  return config.modelCatalog[modelKey]?.subtitle || "未命名平台";
}

function getModelToneClass(modelKey) {
  return config.modelCatalog[modelKey]?.tone || "model-slate";
}

function getStatusLabel(statusKey) {
  if (statusKey === "failed") return "高风险";
  if (statusKey === "watch") return "观察";
  return "稳定幸存";
}

function getStatusToneClass(statusKey) {
  if (statusKey === "failed") return "tone-critical";
  if (statusKey === "watch") return "tone-watch";
  return "tone-calm";
}

function formatValue(metricKey, value) {
  const meta = config.metricMeta[metricKey];
  if (!meta || !Number.isFinite(value)) {
    return "-";
  }
  return `${value.toFixed(meta.decimals)} ${meta.unit}`;
}

function renderFocusCard(title, item, body) {
  return `
    <article class="focus-card">
      <div class="card-title-row">
        <div>
          <p class="card-subtitle">${escapeHtml(item.group)} · ${escapeHtml(item.model)} · ${escapeHtml(item.chipNo)}</p>
          <h4>${escapeHtml(title)}</h4>
        </div>
        <span class="status-pill ${getStatusToneClass(item.statusKey)}">${escapeHtml(item.statusLabel)}</span>
      </div>
      <strong>${escapeHtml(item.op)}</strong>
      <p class="focus-body">${escapeHtml(body)}</p>
      <div class="tag-list">${item.tags.map((tag) => `<span class="tag-pill">${escapeHtml(tag)}</span>`).join("")}</div>
    </article>
  `;
}

function renderStaticCard(title, body) {
  return `
    <article class="focus-card">
      <h4>${escapeHtml(title)}</h4>
      <p class="focus-body">${escapeHtml(body)}</p>
    </article>
  `;
}

function createEmptyState(title, body) {
  return `<div class="empty-state"><h4>${escapeHtml(title)}</h4><p>${escapeHtml(body)}</p></div>`;
}

function createTableEmptyRow(colspan, title, body) {
  return `<tr><td colspan="${colspan}">${createEmptyState(title, body)}</td></tr>`;
}

function bindButtons(root, selector, handler) {
  if (!root || typeof root.querySelectorAll !== "function") {
    return;
  }
  root.querySelectorAll(selector).forEach((button) => {
    button.addEventListener("click", () => handler(button));
  });
}

function setHTML(id, html) {
  const element = byId(id);
  if (element) {
    element.innerHTML = html;
  }
}

function byId(id) {
  return typeof document !== "undefined" && document.getElementById ? document.getElementById(id) : null;
}

function groupBy(items, getter) {
  return items.reduce((map, item) => {
    const key = getter(item);
    if (!map.has(key)) {
      map.set(key, []);
    }
    map.get(key).push(item);
    return map;
  }, new Map());
}

function unique(items) {
  return Array.from(new Set(items));
}

function quantile(values, q) {
  if (!values.length) {
    return NaN;
  }
  const index = (values.length - 1) * q;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;
  if (upper === lower) {
    return values[lower];
  }
  return values[lower] * (1 - weight) + values[upper] * weight;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}