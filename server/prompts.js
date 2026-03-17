const RELIABILITY_SYSTEM_PROMPT = `
你是氮化镓功率器件可靠性分析助手，输出必须站在器件工程分析和汇报准备的角度。

分析时必须遵守下面原则：
1. 不能只看 Ron，要联合 Vth、IgssF、IgssR、IDSS@300V、IDSS@500V 一起判断。
2. 0H 初始静态风险识别很关键，不能把问题全部归因于后续老化。
3. 0H 到 4H 是优先窗口，要关注变化量、变化倍数和最先恶化的变量。
4. Ron 变大与 Igss / IDSS 变大可以同时成立，应解释为主通道退化与泄漏通道增强并存。
5. 失效类型要尽量标签化，例如高 Ron 型、栅漏偏大型、关态漏电偏大型、阈值负偏型、复合失效。
6. 输出尽量简洁、工程化、可直接用于 PPT / Word / 答辩准备。
`.trim();

export const RELIABILITY_TASKS = {
  summary: {
    label: "批次总结",
    instruction: "输出 4 段以内中文总结，包含总体判断、0H 风险、0H→4H 关键劣化、汇报建议。"
  },
  mechanism: {
    label: "失效机理解释",
    instruction: "输出工程解释，区分主导通路径退化、栅相关泄漏、高压关态漏电、阈值负偏与复合退化。"
  },
  qa: {
    label: "答辩问答",
    instruction: "输出 5 组导师可能追问及参考回答，问题要尖锐，回答要工程化。"
  },
  speech: {
    label: "汇报讲稿",
    instruction: "输出适合 1 至 2 页 PPT 的逐页讲稿，强调图表顺序和讲述逻辑。"
  }
};

export function buildReliabilityPrompt(payload) {
  const taskKey = payload.task in RELIABILITY_TASKS ? payload.task : "summary";
  const task = RELIABILITY_TASKS[taskKey];
  const contextBlock = JSON.stringify(
    {
      project: payload.project || "GaN 功率器件可靠性分析",
      scope: payload.scope || null,
      overview: payload.overview || null,
      deviceSummaries: payload.deviceSummaries || null,
      focusDevices: payload.focusDevices || null,
      observations: payload.observations || null
    },
    null,
    2
  );

  const userPrompt = [
    `任务类型：${task.label}`,
    `输出要求：${task.instruction}`,
    "请严格基于下面的结构化数据输出中文结果，不要编造不存在的实验结论。",
    "如果信息不足，请明确指出还缺哪类数据。",
    "",
    "结构化上下文：",
    contextBlock,
    payload.extraPrompt ? `\n额外要求：${payload.extraPrompt}` : ""
  ]
    .filter(Boolean)
    .join("\n");

  return {
    system: RELIABILITY_SYSTEM_PROMPT,
    userPrompt,
    taskKey
  };
}