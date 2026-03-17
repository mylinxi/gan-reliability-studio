import http from "node:http";
import { AIClient } from "./ai-client.js";
import { getConfig, getPublicRuntimeConfig } from "./config.js";
import {
  createHttpError,
  createRequestContext,
  logRequest,
  readJsonBody,
  readMultipartFormData,
  sendError,
  sendJson,
  sendNoContent,
  servePublicFile,
  serveWebDistFile
} from "./http.js";
import {
  buildProjectNavigation,
  getMockProjectAnalysis,
  getMockProjectDataset,
  getMockProjectReports,
  MOCK_RULE_GROUPS,
  MOCK_WORKBENCH
} from "./mock-data.js";
import { buildReliabilityPrompt, RELIABILITY_TASKS } from "./prompts.js";
import {
  buildProjectChartsPayload,
  countProjectCurveFiles,
  invalidateProjectChartCache,
  listProjectUploads,
  readProjectChartAsset,
  renderProjectChart,
  saveProjectCurveImportBatch,
  saveProjectUploadBatch
} from "./uploads.js";
import { createProject, getProjectById, listProjects, updateProjectStats } from "./project-store.js";
import { invalidateProjectDataCache, getProjectDataWithCache, getProjectProcessingStatus, startProjectProcessing } from "./processing-jobs.js";
import { updateProjectPrecleanOverride } from "./project-data.js";

export function createAppServer(config = getConfig()) {
  const aiClient = new AIClient(config.ai);

  return http.createServer(async (req, res) => {
    const context = createRequestContext(req);

    try {
      const handled = await routeRequest(req, res, context, config, aiClient);
      if (!handled) {
        throw createHttpError(404, "请求路径不存在。");
      }
      logRequest(context, res.statusCode || 200);
    } catch (error) {
      sendError(res, error, context.requestId);
      logRequest(context, Number.isInteger(error?.statusCode) ? error.statusCode : 500);
    }
  });
}

async function routeRequest(req, res, context, config, aiClient) {
  const { pathname } = context.url;

  if (pathname.startsWith("/api/") && req.method === "OPTIONS") {
    sendNoContent(res, 204);
    return true;
  }

  if (req.method === "GET" && pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      service: config.app.name,
      time: new Date().toISOString(),
      ai: {
        configured: aiClient.isConfigured(),
        provider: config.ai.provider,
        protocol: config.ai.protocol,
        preferredProtocol: config.ai.preferredProtocol,
        model: config.ai.model
      }
    });
    return true;
  }

  if (req.method === "GET" && pathname === "/api/runtime") {
    sendJson(res, 200, {
      ok: true,
      ...getPublicRuntimeConfig(config),
      frontend: {
        hasWebDist: config.app.hasWebDist,
        appShell: config.app.hasWebDist ? "react-workbench" : "legacy-static"
      },
      supportedTasks: Object.entries(RELIABILITY_TASKS).map(([key, task]) => ({
        key,
        label: task.label
      }))
    });
    return true;
  }

  if (pathname === "/api/projects") {
    if (req.method === "GET") {
      const projects = await listProjects({ projectRoot: config.app.projectRoot });
      sendJson(res, 200, {
        ok: true,
        data: projects
      });
      return true;
    }

    if (req.method === "POST") {
      const body = await readJsonBody(req, config.app.requestBodyLimitBytes);
      const project = await createProject({
        projectRoot: config.app.projectRoot,
        input: body
      }).catch((error) => {
        throw createHttpError(400, error instanceof Error ? error.message : "创建项目失败。");
      });

      sendJson(res, 201, {
        ok: true,
        data: project
      });
      return true;
    }
  }

  const projectUploadsMatch = pathname.match(/^\/api\/projects\/([^/]+)\/uploads$/);
  if (req.method === "POST" && projectUploadsMatch) {
    const projectId = decodeURIComponent(projectUploadsMatch[1]);
    const project = await requireProject(config, projectId);
    const form = await readMultipartFormData(req, config.app.requestBodyLimitBytes * 20);
    const sourceField = form.fields.source;
    const source = Array.isArray(sourceField) ? sourceField[0] : String(sourceField || "").trim().toLowerCase();

    const result = await saveProjectUploadBatch({
      projectId,
      projectCode: project.code,
      projectRoot: config.app.projectRoot,
      source,
      files: form.files.filter((file) => file.fieldName === "files")
    });

    const allUploads = await listProjectUploads({
      projectId,
      projectCode: project.code,
      projectRoot: config.app.projectRoot
    });
    const curveFileCount = await countProjectCurveFiles({
      projectId,
      projectRoot: config.app.projectRoot
    });
    await updateProjectStats({
      projectRoot: config.app.projectRoot,
      projectId,
      statsPatch: { files: allUploads.length + curveFileCount }
    });
    await invalidateProjectChartCache({
      projectId,
      projectRoot: config.app.projectRoot
    });

    const job = startProjectProcessing({
      projectId,
      projectCode: project.code,
      projectRoot: config.app.projectRoot,
      fallbackDataset: getMockProjectDataset(projectId)
    });

    sendJson(res, 200, {
      ok: true,
      data: {
        ...result,
        job
      }
    });
    return true;
  }

  const projectCurveImportMatch = pathname.match(/^\/api\/projects\/([^/]+)\/curve-imports$/);
  if (req.method === "POST" && projectCurveImportMatch) {
    const projectId = decodeURIComponent(projectCurveImportMatch[1]);
    const project = await requireProject(config, projectId);
    const form = await readMultipartFormData(req, config.app.requestBodyLimitBytes * 20);
    const sourceField = form.fields.source;
    const curveTypeField = form.fields.curveType;
    const groupField = form.fields.group;
    const timepointField = form.fields.timepoint;
    const temperatureField = form.fields.temperature;
    const voltageField = form.fields.voltage;

    const result = await saveProjectCurveImportBatch({
      projectId,
      projectRoot: config.app.projectRoot,
      source: Array.isArray(sourceField) ? sourceField[0] : sourceField,
      curveType: Array.isArray(curveTypeField) ? curveTypeField[0] : curveTypeField,
      group: Array.isArray(groupField) ? groupField[0] : groupField,
      timepoint: Array.isArray(timepointField) ? timepointField[0] : timepointField,
      temperature: Array.isArray(temperatureField) ? temperatureField[0] : temperatureField,
      voltage: Array.isArray(voltageField) ? voltageField[0] : voltageField,
      files: form.files.filter((file) => file.fieldName === "files")
    });

    const allUploads = await listProjectUploads({
      projectId,
      projectCode: project.code,
      projectRoot: config.app.projectRoot
    });
    const curveFileCount = await countProjectCurveFiles({
      projectId,
      projectRoot: config.app.projectRoot
    });
    await updateProjectStats({
      projectRoot: config.app.projectRoot,
      projectId,
      statsPatch: {
        files: allUploads.length + curveFileCount
      }
    });
    await invalidateProjectChartCache({
      projectId,
      projectRoot: config.app.projectRoot
    });

    sendJson(res, 200, {
      ok: true,
      data: result
    });
    return true;
  }

  const projectProcessingMatch = pathname.match(/^\/api\/projects\/([^/]+)\/processing$/);
  if (req.method === "GET" && projectProcessingMatch) {
    const projectId = decodeURIComponent(projectProcessingMatch[1]);
    await requireProject(config, projectId);
    sendJson(res, 200, {
      ok: true,
      data: getProjectProcessingStatus(projectId)
    });
    return true;
  }

  const projectDataMatch = pathname.match(/^\/api\/projects\/([^/]+)\/data$/);
  if (req.method === "GET" && projectDataMatch) {
    const projectId = decodeURIComponent(projectDataMatch[1]);
    const project = await requireProject(config, projectId);
    const parsedData = await getProjectDataWithCache({
      projectId,
      projectCode: project.code,
      projectRoot: config.app.projectRoot,
      fallbackDataset: getMockProjectDataset(projectId)
    });

    sendJson(res, 200, {
      ok: true,
      data: parsedData
    });
    return true;
  }

  const projectPrecleanOverrideMatch = pathname.match(/^\/api\/projects\/([^/]+)\/preclean-overrides$/);
  if (req.method === "POST" && projectPrecleanOverrideMatch) {
    const projectId = decodeURIComponent(projectPrecleanOverrideMatch[1]);
    const project = await requireProject(config, projectId);
    const body = await readJsonBody(req, config.app.requestBodyLimitBytes);

    await updateProjectPrecleanOverride({
      projectId,
      projectRoot: config.app.projectRoot,
      recordId: body.recordId,
      metricKey: body.metricKey,
      decision: body.decision
    }).catch((error) => {
      throw createHttpError(400, error instanceof Error ? error.message : "人工复核标签保存失败。", { body });
    });

    invalidateProjectDataCache(projectId);
    await invalidateProjectChartCache({
      projectId,
      projectRoot: config.app.projectRoot
    });
    const parsedData = await getProjectDataWithCache({
      projectId,
      projectCode: project.code,
      projectRoot: config.app.projectRoot,
      fallbackDataset: getMockProjectDataset(projectId)
    });

    sendJson(res, 200, {
      ok: true,
      data: parsedData
    });
    return true;
  }

  const projectAnalysisMatch = pathname.match(/^\/api\/projects\/([^/]+)\/analysis$/);
  if (req.method === "GET" && projectAnalysisMatch) {
    const projectId = decodeURIComponent(projectAnalysisMatch[1]);
    await requireProject(config, projectId);
    sendJson(res, 200, {
      ok: true,
      data: getMockProjectAnalysis(projectId)
    });
    return true;
  }

  const projectChartsMatch = pathname.match(/^\/api\/projects\/([^/]+)\/charts$/);
  if (req.method === "GET" && projectChartsMatch) {
    const projectId = decodeURIComponent(projectChartsMatch[1]);
    const project = await requireProject(config, projectId);
    const parsedData = await getProjectDataWithCache({
      projectId,
      projectCode: project.code,
      projectRoot: config.app.projectRoot,
      fallbackDataset: getMockProjectDataset(projectId)
    });
    sendJson(res, 200, {
      ok: true,
      data: await buildProjectChartsPayload({
        projectId,
        projectRoot: config.app.projectRoot,
        projectData: parsedData
      })
    });
    return true;
  }

  const projectChartsRenderMatch = pathname.match(/^\/api\/projects\/([^/]+)\/charts\/render$/);
  if (req.method === "POST" && projectChartsRenderMatch) {
    const projectId = decodeURIComponent(projectChartsRenderMatch[1]);
    const project = await requireProject(config, projectId);
    const body = await readJsonBody(req, config.app.requestBodyLimitBytes);
    const parsedData = await getProjectDataWithCache({
      projectId,
      projectCode: project.code,
      projectRoot: config.app.projectRoot,
      fallbackDataset: getMockProjectDataset(projectId)
    });

    const renderedFigure = await renderProjectChart({
      projectId,
      projectRoot: config.app.projectRoot,
      projectData: parsedData,
      request: body
    });

    const chartsPayload = await buildProjectChartsPayload({
      projectId,
      projectRoot: config.app.projectRoot,
      projectData: parsedData
    });
    const renderedFigurePayload = chartsPayload.recentFigures.find((figure) => figure.id === renderedFigure.id) || {
      ...renderedFigure,
      pngUrl: `/api/projects/${projectId}/chart-assets/${renderedFigure.id}.png`,
      svgUrl: `/api/projects/${projectId}/chart-assets/${renderedFigure.id}.svg`
    };
    const renderResponsePayload = {
      ...chartsPayload,
      recentFigures: [renderedFigurePayload, ...chartsPayload.recentFigures.filter((figure) => figure.id !== renderedFigure.id)].slice(0, 12),
      renderedFigureId: renderedFigure.id
    };
    await updateProjectStats({
      projectRoot: config.app.projectRoot,
      projectId,
      statsPatch: {
        charts: chartsPayload.recentFigures.length
      }
    });

    sendJson(res, 200, {
      ok: true,
      data: renderResponsePayload
    });
    return true;
  }

  const projectChartAssetMatch = pathname.match(/^\/api\/projects\/([^/]+)\/chart-assets\/([^/]+)$/);
  if (req.method === "GET" && projectChartAssetMatch) {
    const projectId = decodeURIComponent(projectChartAssetMatch[1]);
    const assetId = decodeURIComponent(projectChartAssetMatch[2]);
    await requireProject(config, projectId);
    const asset = await readProjectChartAsset({
      projectId,
      projectRoot: config.app.projectRoot,
      assetId
    });

    res.writeHead(200, {
      "content-type": asset.contentType,
      "cache-control": "public, max-age=300"
    });
    res.end(asset.data);
    return true;
  }

  const projectReportsMatch = pathname.match(/^\/api\/projects\/([^/]+)\/reports$/);
  if (req.method === "GET" && projectReportsMatch) {
    const projectId = decodeURIComponent(projectReportsMatch[1]);
    await requireProject(config, projectId);
    sendJson(res, 200, {
      ok: true,
      data: getMockProjectReports(projectId)
    });
    return true;
  }

  const projectDetailMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
  if (req.method === "GET" && projectDetailMatch) {
    const projectId = decodeURIComponent(projectDetailMatch[1]);
    const project = await requireProject(config, projectId);
    sendJson(res, 200, {
      ok: true,
      data: {
        project: buildProjectDetail(project)
      }
    });
    return true;
  }

  const projectNavigationMatch = pathname.match(/^\/api\/projects\/([^/]+)\/navigation$/);
  if (req.method === "GET" && projectNavigationMatch) {
    const projectId = decodeURIComponent(projectNavigationMatch[1]);
    await requireProject(config, projectId);
    sendJson(res, 200, {
      ok: true,
      data: buildProjectNavigation(projectId)
    });
    return true;
  }

  if (req.method === "GET" && pathname === "/api/workbench") {
    const projects = await listProjects({ projectRoot: config.app.projectRoot });
    sendJson(res, 200, {
      ok: true,
      data: {
        ...MOCK_WORKBENCH,
        projects,
        ruleGroups: MOCK_RULE_GROUPS
      }
    });
    return true;
  }

  if (req.method === "GET" && pathname === "/api/rules") {
    sendJson(res, 200, {
      ok: true,
      data: MOCK_RULE_GROUPS
    });
    return true;
  }

  if (req.method === "GET" && pathname === "/api/ai/models") {
    const models = await aiClient.listModels();
    sendJson(res, 200, {
      ok: true,
      provider: config.ai.provider,
      data: models.data || []
    });
    return true;
  }

  if (req.method === "POST" && pathname === "/api/ai/test") {
    const body = await readJsonBody(req, config.app.requestBodyLimitBytes);
    const prompt = String(body.prompt || "Reply with exactly: OK");
    const result = await aiClient.createMessage({
      model: body.model || config.ai.model,
      max_tokens: normalizePositiveInteger(body.maxTokens, 48),
      temperature: normalizeTemperature(body.temperature, 0),
      messages: [{ role: "user", content: prompt }]
    });

    sendJson(res, 200, {
      ok: true,
      text: result.text,
      model: result.model,
      usage: result.usage
    });
    return true;
  }

  if (req.method === "POST" && pathname === "/api/ai/chat") {
    const body = await readJsonBody(req, config.app.requestBodyLimitBytes);
    const messages = normalizeMessages(body.messages);
    if (!messages.length) {
      throw createHttpError(400, "messages 不能为空。", { body });
    }

    const result = await aiClient.createMessage({
      model: body.model || config.ai.model,
      max_tokens: normalizePositiveInteger(body.maxTokens, 800),
      temperature: normalizeTemperature(body.temperature, 0.2),
      system: typeof body.system === "string" ? body.system : undefined,
      messages
    });

    sendJson(res, 200, {
      ok: true,
      text: result.text,
      model: result.model,
      usage: result.usage,
      id: result.id
    });
    return true;
  }

  if (req.method === "POST" && pathname === "/api/ai/reliability") {
    const body = await readJsonBody(req, config.app.requestBodyLimitBytes);
    const prompt = buildReliabilityPrompt(body);
    const result = await aiClient.createMessage({
      model: body.model || config.ai.model,
      max_tokens: normalizePositiveInteger(body.maxTokens, 1200),
      temperature: normalizeTemperature(body.temperature, 0.2),
      system: prompt.system,
      messages: [{ role: "user", content: prompt.userPrompt }]
    });

    sendJson(res, 200, {
      ok: true,
      task: prompt.taskKey,
      text: result.text,
      model: result.model,
      usage: result.usage
    });
    return true;
  }

  if (req.method === "GET") {
    if (config.app.hasWebDist) {
      const served = await serveWebDistFile(res, config.app.webDistRoot, pathname);
      if (served) {
        return true;
      }
    }

    return servePublicFile(res, config.app.projectRoot, config.app.publicFiles, pathname);
  }

  return false;
}

async function requireProject(config, projectId) {
  const project = await getProjectById({
    projectRoot: config.app.projectRoot,
    projectId
  });

  if (!project) {
    throw createHttpError(404, "项目不存在。");
  }

  return project;
}

function buildProjectDetail(project) {
  return {
    ...project,
    status: "进行中",
    focus: `当前优先关注 ${project.code} 的上传确认、分类整理和多指标联判。`,
    headline: `${project.name} 已经纳入统一项目流，后续数据上传、分析处理、图表和报告都会围绕这个项目继续推进。`,
    laboratory: project.owner,
    phase: "第二阶段：上传与分析一体化",
    quickActions: ["上传数据", "进入分析", "导出图表", "生成报告"]
  };
}

function normalizeMessages(input) {
  if (!Array.isArray(input)) {
    return [];
  }

  return input
    .map((item) => ({
      role: item?.role === "assistant" ? "assistant" : "user",
      content: typeof item?.content === "string" ? item.content.trim() : ""
    }))
    .filter((item) => item.content);
}

function normalizePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function normalizeTemperature(value, fallback) {
  const parsed = Number.parseFloat(String(value ?? ""));
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(1, Math.max(0, parsed));
}

