# GaN 功率器件可靠性分析助手

这是一个前端原型 + Node 后端的一体化工程骨架，用来把你们当前已经形成的 GaN 功率器件静态与可靠性分析逻辑，落成一个可演示、可扩展、可接 AI 的网站。

## 近期维护记录

- 当前环境、中文路径处理结论、推荐启动方式，以及数据页最近修好的问题，已经整理到 `网站维护记录.md`。

## 现在已经覆盖的内容

- 原始记录与清洗后记录分层
- 重复测试记录的去重说明表
- 0H 初始风险识别
- 0H 到 4H 的早期劣化窗口分析
- 高 Ron、栅漏偏大、关态漏电偏大、阈值负偏、复合失效的标签化
- 幸存器件长期轨迹图
- Excel / Word / PPT / 答辩问答的输出结构
- 规则与页面分离，方便后续持续迭代
- Node 后端静态托管
- AI 代理层，避免在前端暴露 API Key
- 健康检查、运行时配置、模型列表和任务化可靠性分析接口

## 文件结构

- `index.html`
  页面骨架和主要板块布局。
- `styles.css`
  整个原型的视觉样式与图表布局。
- `config.js`
  专家规则、样例原始数据、去重说明、输出模板与扩展路线图。
- `app.js`
  清洗、判定、标签化、图表渲染与结论生成逻辑。
- `server/`
  Node 后端，负责静态托管、AI 转发、任务化分析接口和运行配置。
- `.env.example`
  后端环境变量模板。
- `package.json`
  Node 启动脚本与工程元信息。

## 如何运行前后端一体化版本

1. 复制环境变量模板：

```bash
copy .env.example .env.local
```

2. 把 `.env.local` 里的 `AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL` 改成你的实际配置。

3. 启动服务：

```bash
npm start
```

4. 打开浏览器访问：

```text
http://127.0.0.1:3000
```

如果你只是临时看前端，也可以直接打开 `index.html`，但那样不会经过后端，也不能安全接入 AI。

## 后端接口

### `GET /api/health`

查看服务是否启动，以及 AI 上游是否已配置。

### `GET /api/runtime`

返回前端可以安全读取的运行信息，例如当前 provider、默认模型和支持的任务类型。

### `GET /api/ai/models`

向上游列模型，用于确认中转或官方 API 是否可用。

### `POST /api/ai/test`

最小可用性测试接口。

请求示例：

```json
{
  "prompt": "Reply with exactly: OK"
}
```

### `POST /api/ai/chat`

通用聊天接口，适合后续接页面上的自由问答或配置式助手。

请求示例：

```json
{
  "system": "你是一个可靠性分析助手。",
  "messages": [
    {
      "role": "user",
      "content": "请总结这批器件的主要风险。"
    }
  ]
}
```

### `POST /api/ai/reliability`

面向你当前课题的任务化接口，支持：

- `summary`
- `mechanism`
- `qa`
- `speech`

请求示例：

```json
{
  "task": "summary",
  "scope": {
    "group": "Z1",
    "model": "GNX650-B"
  },
  "overview": {
    "deviceCount": 10,
    "initialRiskCount": 4,
    "earlyRiskCount": 5
  },
  "focusDevices": [
    {
      "op": "OP03",
      "label": "复合失效"
    }
  ],
  "observations": [
    "0H 已有栅漏偏大器件",
    "0H→4H 是主要恶化窗口"
  ]
}
```

## 这版工程的定位

这不是最终的大型数据平台，而是先把核心产品结构和安全边界搭好，确保你们真正关心的工程判断被固化下来。现在这版最适合做三件事：

1. 对齐网站信息架构和判定逻辑。
2. 通过后端安全接入中转、官方 API 或本地模型。
3. 为下一步接入实际 Excel 解析、报告模板生成和 AI 问答模块提供稳定骨架。

## 建议的下一步扩展

1. 用 SheetJS 或 Python 后端接入真实 `.xlsx` 文件解析。
2. 把规则、模板、颜色方案做成版本化配置文件。
3. 增加导出层，把图表与结论写入 Word / PPT 模板。
4. 把前端“生成结论 / 机理 / 答辩问答”按钮直接接到 `/api/ai/reliability`。
