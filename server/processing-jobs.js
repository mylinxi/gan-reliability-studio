import { getMockProjectDataset } from "./mock-data.js";
import { buildProjectDataPayload } from "./project-data.js";

const jobStore = new Map();
const dataCache = new Map();
const runningTasks = new Map();

export function invalidateProjectDataCache(projectId) {
  dataCache.delete(projectId);
}

export function getProjectProcessingStatus(projectId) {
  const current = jobStore.get(projectId);
  if (!current) {
    return createIdleStatus(projectId);
  }
  return cloneStatus(current);
}

export function startProjectProcessing({ projectId, projectCode, projectRoot, fallbackDataset = getMockProjectDataset(projectId) }) {
  const active = jobStore.get(projectId);
  if (active?.status === "running") {
    return cloneStatus(active);
  }

  const job = {
    id: `job-${projectId}-${Date.now().toString(36)}`,
    projectId,
    status: "running",
    progress: 6,
    label: "已接收上传文件",
    detail: "原始文件已经归档，开始检查命名并准备提取测试字段。",
    updatedAt: new Date().toISOString()
  };

  jobStore.set(projectId, job);
  const task = runProcessingPipeline({ projectId, projectCode, projectRoot, fallbackDataset }).finally(() => {
    runningTasks.delete(projectId);
  });
  runningTasks.set(projectId, task);
  return cloneStatus(job);
}

export async function getProjectDataWithCache({ projectId, projectCode, projectRoot, fallbackDataset = getMockProjectDataset(projectId) }) {
  const cached = dataCache.get(projectId);
  if (cached) {
    return cached;
  }

  const existingTask = runningTasks.get(projectId);
  if (existingTask) {
    await existingTask.catch(() => {});
    const completed = dataCache.get(projectId);
    if (completed) {
      return completed;
    }
  }

  const payload = await buildProjectDataPayload({ projectId, projectCode, projectRoot, fallbackDataset });
  dataCache.set(projectId, payload);
  return payload;
}

async function runProcessingPipeline({ projectId, projectCode, projectRoot, fallbackDataset }) {
  try {
    updateJob(projectId, {
      progress: 18,
      label: "命名与来源检查",
      detail: "正在核对徐州 / 马鞍山来源和文件命名规则。"
    });
    await wait(220);

    updateJob(projectId, {
      progress: 46,
      label: "提取测试字段",
      detail: "开始读取文件并抽取 OP、RON、VTH、IGSSF、IGSSR、IDSS500 等字段。"
    });
    const payload = await buildProjectDataPayload({ projectId, projectCode, projectRoot, fallbackDataset });
    dataCache.set(projectId, payload);
    await wait(280);

    updateJob(projectId, {
      progress: 74,
      label: "整理分类视图",
      detail: "正在生成按规格、时间点和指标的分类视图，准备前端展示。"
    });
    await wait(220);

    updateJob(projectId, {
      progress: 100,
      status: "completed",
      label: "处理完成",
      detail: `已整理 ${payload.files.length} 个文件、${payload.records.length} 条结构化记录。`
    });
  } catch (error) {
    updateJob(projectId, {
      status: "error",
      progress: 100,
      label: "处理失败",
      detail: error instanceof Error ? error.message : "数据处理失败。"
    });
  }
}

function updateJob(projectId, patch) {
  const current = jobStore.get(projectId) || createIdleStatus(projectId);
  jobStore.set(projectId, {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString()
  });
}

function createIdleStatus(projectId) {
  return {
    id: `job-${projectId}-idle`,
    projectId,
    status: "idle",
    progress: 0,
    label: "等待处理",
    detail: "上传文件后，这里会展示数据提取与分类整理的进度。",
    updatedAt: new Date().toISOString()
  };
}

function cloneStatus(status) {
  return {
    ...status
  };
}

function wait(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

