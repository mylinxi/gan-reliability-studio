# GaN 功率器件可靠性分析助手

面向 GaN 功率器件静态与可靠性测试场景的 Web 工作台。

这个项目把实验室里常见的分析流程串成了一条可落地的链路: 从原始测试文件上传、数据预清洗、重复记录处理、风险标签识别，到图表生成、AI 总结和汇报内容组织，尽量在一个站点里完成。它既可以作为当前课题的演示站，也可以继续扩展成更完整的内部分析平台。

## 项目定位

- 用于承接 GaN 功率器件静态与可靠性分析的前后端一体化网站
- 用于沉淀 0H 初筛、0H→4H 早期劣化识别、多指标联判等规则
- 用于安全接入 AI，而不是把 API Key 暴露在浏览器里
- 用于后续扩展报告导出、真实 Excel 解析、实验室项目流管理

## 目前已经具备的能力

- 项目工作台: 支持项目列表、项目详情、导航结构和状态概览
- 数据导入: 支持上传测试文件和曲线文件，按项目维度归档
- 数据预清洗: 支持重复记录识别、字段条件分叉提醒、人工复核覆盖
- 分析视图: 支持按规格、时间点、器件和指标查看结构化结果
- 图表工作台: 支持曲线叠加、单器件图、整体趋势图、分布图、幸存器件轨迹图
- AI 助手接口: 支持总结、机理说明、答辩问答、汇报草稿等任务化调用
- 安全边界: AI Key 只放在服务端环境变量里，前端只读取安全运行时信息

## 适合的使用场景

- 课题组内部整理 HTRB 或静态测试数据
- 快速识别 0H 异常器件与 0H→4H 早期失效窗口
- 为周报、答辩、汇报材料准备图表和结论草稿
- 给后续“真实数据平台”先搭一个可运行、可演示、可迭代的骨架

## 系统结构

```mermaid
flowchart LR
  A["原始测试文件 / 曲线文件"] --> B["Node 后端"]
  B --> C["项目归档与数据预清洗"]
  C --> D["项目工作台与分析页面"]
  C --> E["图表生成"]
  C --> F["AI 任务接口"]
  F --> G["模型中转 / 官方 API / 本地模型"]
```

项目当前采用“静态页面 + Node 服务 + React 工作台”混合结构:

- 根目录静态页: 保留了较早期的原型页面与规则展示逻辑
- `server/`: Node 原生 HTTP 服务，负责静态托管、AI 转发、上传处理和项目接口
- `web/`: React + Vite 工作台前端，面向更完整的项目流和分析操作
- `web/dist/`: 已构建产物，服务端会优先托管它

如果 `web/dist/` 存在，启动后会优先展示 React 工作台；否则回退到根目录静态原型页面。

## 技术栈

- 前端: HTML / CSS / 原生 JavaScript, React 18, Vite, TypeScript
- 后端: Node.js 20+, 原生 HTTP 服务, 自定义环境变量加载
- 图表生成: Python 脚本渲染, 可选依赖 `matplotlib` / `pandas` / `numpy`
- AI 接入: 服务端代理模式, 兼容 Anthropic 风格与 OpenAI 风格上游

## 项目目录

```text
.
|-- app.js                        根目录静态原型逻辑
|-- config.js                     根目录规则与样例配置
|-- index.html                    根目录静态原型入口
|-- styles.css                    根目录静态原型样式
|-- server/                       Node 后端
|   |-- app.js                    路由与接口入口
|   |-- ai-client.js              AI 上游请求封装
|   |-- project-data.js           结构化解析与预清洗逻辑
|   |-- uploads.js                上传归档与图表生成逻辑
|   `-- ...
|-- web/                          React 工作台
|   |-- src/
|   |   |-- pages/                页面与业务面板
|   |   |-- lib/                  API 和类型定义
|   |   `-- ...
|   `-- dist/                     已构建前端产物
|-- scripts/                      构建、冒烟检查和 Python 图表脚本
|-- .env.example                  环境变量模板
`-- README.md
```

## 快速开始

### 1. 环境要求

- Node.js 20 或更高版本
- Windows PowerShell 或任意可运行 Node 的终端
- 可选: Python 3，用于图表渲染相关功能

### 2. 克隆仓库

```bash
git clone https://github.com/mylinxi/gan-reliability-studio.git
cd gan-reliability-studio
```

### 3. 配置环境变量

```bash
copy .env.example .env.local
```

然后按你的实际情况修改 `.env.local`，至少需要配置:

- `AI_BASE_URL`
- `AI_API_KEY`
- `AI_MODEL`

### 4. 启动服务

```bash
npm start
```

启动后访问:

```text
http://127.0.0.1:3000
```

### 5. 如果你要重建 React 工作台

仓库里已经提交了 `web/dist/`，所以只想直接运行时不需要额外构建前端。只有在你修改了 `web/src/` 后，才需要重新构建:

```bash
cd web
npm install
npm run build
```

### 6. 如果你要启用 Python 图表渲染

```bash
pip install -r python-requirements-charts.txt
```

## 环境变量说明

| 变量名 | 作用 | 示例 |
| --- | --- | --- |
| `PORT` | 后端监听端口 | `3000` |
| `HOST` | 后端监听地址 | `127.0.0.1` |
| `AI_PROVIDER` | AI 提供方标识 | `anthropic` / `openai` |
| `AI_PROTOCOL` | 上游协议风格 | `auto` / `anthropic` / `openai` |
| `AI_BASE_URL` | AI 上游根地址 | `http://127.0.0.1:8080` |
| `AI_API_KEY` | AI Key, 仅服务端使用 | `replace-me` |
| `AI_MODEL` | 默认模型名 | `claude-haiku-4-5-20251001` |
| `AI_TIMEOUT_MS` | AI 请求超时 | `45000` |

说明:

- 项目会先读取 `.env`，再读取 `.env.local`
- 已存在的系统环境变量不会被本地文件覆盖
- `AI_BASE_URL` 建议写到主机根地址，不要手动重复追加 `/v1`
- `.env.local` 不应提交到 Git 仓库

## 开发命令

### 根目录

```bash
npm start
npm run check
npm run preclean:extremes
npm run charts:smoke
```

### `web/` 子项目

```bash
cd web
npm install
npm run dev
npm run build
npm run preview
```

## 接口概览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 查看服务状态与 AI 是否已配置 |
| `GET` | `/api/runtime` | 获取前端可安全读取的运行时配置 |
| `GET` | `/api/projects` | 获取项目列表 |
| `POST` | `/api/projects` | 创建项目 |
| `POST` | `/api/projects/:id/uploads` | 上传原始测试文件 |
| `POST` | `/api/projects/:id/curve-imports` | 上传曲线文件 |
| `GET` | `/api/projects/:id/data` | 获取结构化数据与预清洗结果 |
| `GET` | `/api/projects/:id/charts` | 获取图表工作台数据 |
| `POST` | `/api/projects/:id/charts/render` | 渲染图表 |
| `GET` | `/api/ai/models` | 列出可用模型 |
| `POST` | `/api/ai/test` | 最小 AI 连通性测试 |
| `POST` | `/api/ai/chat` | 通用聊天接口 |
| `POST` | `/api/ai/reliability` | 面向可靠性分析的任务化接口 |

## 项目里的几个关键设计点

### 1. AI 不直接暴露给前端

浏览器不会直接持有 API Key。前端只调自己的后端接口，再由后端转发到 AI 上游，这样更适合真实部署。

### 2. 预清洗逻辑和页面解耦

重复记录、字段冲突、异常值与人工覆盖逻辑集中在服务端数据层，避免把判断规则散落在页面组件里。

### 3. 兼顾原型演示和后续演进

仓库里同时保留了根目录静态原型和 `web/` React 工作台。这样既能继续展示早期方案，也能逐步把交互迁移到更完整的工作台架构上。

### 4. 运行方式偏“开箱即演示”

仓库提交了 `web/dist/`，这让新同学拿到代码后，即使不先进入 `web/` 安装依赖，也能先把站点跑起来。

## 安全与数据说明

- 不要把 `.env.local`、`.env`、上传文件和运行输出提交到 Git
- 仓库的 `.gitignore` 已经默认忽略 `data/`、`output/`、`uploads/`、日志和本地环境文件
- 项目里的 AI 调用是代理式设计，但你仍然需要自行保管好上游 API Key
- 如果直接双击打开 `index.html`，AI 功能看起来会像“失效”，因为这时没有后端参与

## 当前状态

目前它更接近一个“能跑、能演示、能继续长大”的工程骨架，而不是最终版的数据平台。它已经足够承接:

- 网站信息架构的持续迭代
- 数据上传与可靠性分析流程验证
- AI 助手接入与任务化实验
- 图表和报告能力的后续扩展

## 后续可扩展方向

- 接入真实 Excel 解析，而不只依赖当前文本表格解析路径
- 增加报告导出层，生成 Word / PPT / 汇报摘要
- 持续增强曲线图模板、筛选条件和批量图表输出
- 把实验规则、阈值、模板和提示词配置化、版本化
- 加入权限、项目协作和持久化存储

## 相关说明文档

- `网站维护记录.md`: 近期维护结论、启动建议和一些环境注意事项
- `网站开发需求整理.md`: 当前需求背景与功能方向整理
- `gan_ai_workbench_rebuild_plan.md`: 工作台重构相关计划记录

## 适合怎么继续使用这个仓库

如果你是第一次接手这个项目，推荐按这个顺序看:

1. 先读本 README，理解整体定位和运行方式
2. 再看 `server/app.js` 和 `server/project-data.js`，理解后端主流程
3. 然后看 `web/src/pages/`，理解 React 工作台的页面结构
4. 最后结合 `网站维护记录.md` 看当前环境注意事项

---

如果你正在把这个项目继续做成实验室内部工具，这个仓库已经足够作为第一版产品骨架继续推进。
