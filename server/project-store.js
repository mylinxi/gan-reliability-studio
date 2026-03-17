import fs from "node:fs/promises";
import path from "node:path";
import { MOCK_PROJECTS } from "./mock-data.js";

const PROJECT_STORE_DIR = "data";
const PROJECT_STORE_FILE = "projects.json";

export async function listProjects({ projectRoot }) {
  const projects = await readProjectStore({ projectRoot });
  return [...projects].sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
}

export async function getProjectById({ projectRoot, projectId }) {
  const projects = await readProjectStore({ projectRoot });
  return projects.find((project) => project.id === projectId) || null;
}

export async function createProject({ projectRoot, input }) {
  const projects = await readProjectStore({ projectRoot });
  const code = normalizeText(input.code);
  const name = normalizeText(input.name);
  const owner = normalizeText(input.owner);
  const summary = normalizeText(input.summary);

  if (!code || !name || !owner || !summary) {
    throw new Error("项目编号、名称、负责人和摘要都需要填写。");
  }

  const idBase = `${code}-${name}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "project";
  let candidateId = `project-${idBase}`;
  let suffix = 2;
  while (projects.some((project) => project.id === candidateId)) {
    candidateId = `project-${idBase}-${suffix}`;
    suffix += 1;
  }

  const now = new Date().toISOString();
  const project = {
    id: candidateId,
    code,
    name,
    owner,
    updatedAt: now,
    summary,
    stats: {
      files: 0,
      devices: 0,
      charts: 0,
      findings: 0
    },
    tags: buildProjectTags({ code, name, owner })
  };

  projects.unshift(project);
  await writeProjectStore({ projectRoot, projects });
  return project;
}

export async function updateProjectStats({ projectRoot, projectId, statsPatch = {}, updatedAt = new Date().toISOString() }) {
  const projects = await readProjectStore({ projectRoot });
  const index = projects.findIndex((project) => project.id === projectId);
  if (index === -1) {
    return null;
  }

  const current = projects[index];
  projects[index] = {
    ...current,
    updatedAt,
    stats: {
      ...current.stats,
      ...statsPatch
    }
  };

  await writeProjectStore({ projectRoot, projects });
  return projects[index];
}

async function readProjectStore({ projectRoot }) {
  const storePath = path.join(projectRoot, PROJECT_STORE_DIR, PROJECT_STORE_FILE);

  try {
    const raw = await fs.readFile(storePath, "utf8");
    const payload = JSON.parse(raw);
    if (Array.isArray(payload?.projects)) {
      return payload.projects.map(normalizeProjectRecord);
    }
  } catch {
    // fall through to seed
  }

  const seededProjects = MOCK_PROJECTS.map(normalizeProjectRecord);
  await writeProjectStore({ projectRoot, projects: seededProjects });
  return seededProjects;
}

async function writeProjectStore({ projectRoot, projects }) {
  const storeDir = path.join(projectRoot, PROJECT_STORE_DIR);
  const storePath = path.join(storeDir, PROJECT_STORE_FILE);
  await fs.mkdir(storeDir, { recursive: true });
  await fs.writeFile(storePath, JSON.stringify({ projects }, null, 2), "utf8");
}

function normalizeProjectRecord(project) {
  return {
    id: normalizeText(project.id),
    code: normalizeText(project.code),
    name: normalizeText(project.name),
    owner: normalizeText(project.owner),
    updatedAt: normalizeText(project.updatedAt) || new Date().toISOString(),
    summary: normalizeText(project.summary),
    stats: {
      files: toSafeCount(project?.stats?.files),
      devices: toSafeCount(project?.stats?.devices),
      charts: toSafeCount(project?.stats?.charts),
      findings: toSafeCount(project?.stats?.findings)
    },
    tags: Array.isArray(project?.tags) ? project.tags.map((tag) => normalizeText(tag)).filter(Boolean) : []
  };
}

function buildProjectTags({ code, name, owner }) {
  return [code, name, owner]
    .map((value) => normalizeText(value))
    .filter(Boolean)
    .slice(0, 4);
}

function toSafeCount(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? Math.round(numeric) : 0;
}

function normalizeText(value) {
  return String(value || "").trim();
}
