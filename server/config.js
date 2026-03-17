import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const webDistRoot = path.join(projectRoot, "web", "dist");
const DEFAULT_ANTHROPIC_VERSION = "2023-06-01";

const PUBLIC_FILES = new Set([
  "index.html",
  "app.js",
  "config.js",
  "styles.css"
]);

let cachedConfig = null;

export function getConfig() {
  if (cachedConfig) {
    return cachedConfig;
  }

  loadEnvFile(path.join(projectRoot, ".env"));
  loadEnvFile(path.join(projectRoot, ".env.local"));

  const provider = (process.env.AI_PROVIDER || "anthropic").trim().toLowerCase();
  const baseUrl = normalizeBaseUrl(
    readFirstDefinedEnv(["AI_BASE_URL", "ANTHROPIC_BASE_URL", "OPENAI_BASE_URL"])
  );
  const apiKey = readFirstDefinedEnv([
    "AI_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_API_KEY",
    "OPENAI_API_KEY",
    "OPENAI_AUTH_TOKEN"
  ]);
  const model = readFirstDefinedEnv(
    ["AI_MODEL", "ANTHROPIC_MODEL", "OPENAI_MODEL"],
    "claude-haiku-4-5-20251001"
  );
  const protocol = resolveAiProtocol(readFirstDefinedEnv(["AI_PROTOCOL", "AI_API_STYLE"], "auto"));
  const preferredProtocol = protocol === "auto" ? inferPreferredAiProtocol({ provider, model }) : protocol;
  const anthropicVersion = readFirstDefinedEnv(["ANTHROPIC_VERSION"], DEFAULT_ANTHROPIC_VERSION);

  cachedConfig = {
    app: {
      name: "GaN 功率器件可靠性分析助手",
      host: (process.env.HOST || "127.0.0.1").trim(),
      port: parseInteger(process.env.PORT, 3000),
      requestBodyLimitBytes: parseInteger(process.env.REQUEST_BODY_LIMIT_BYTES, 1_000_000),
      projectRoot,
      publicFiles: PUBLIC_FILES,
      webDistRoot,
      hasWebDist: fs.existsSync(webDistRoot)
    },
    ai: {
      provider,
      protocol,
      preferredProtocol,
      baseUrl,
      apiKey,
      model,
      timeoutMs: parseInteger(process.env.AI_TIMEOUT_MS, 45_000),
      anthropicVersion
    }
  };

  return cachedConfig;
}

export function getPublicRuntimeConfig(config = getConfig()) {
  return {
    service: config.app.name,
    host: config.app.host,
    port: config.app.port,
    ai: {
      provider: config.ai.provider,
      protocol: config.ai.protocol,
      preferredProtocol: config.ai.preferredProtocol,
      configured: Boolean(config.ai.baseUrl && config.ai.apiKey),
      baseUrl: config.ai.baseUrl,
      model: config.ai.model
    }
  };
}

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const separatorIndex = line.indexOf("=");
    if (separatorIndex <= 0) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    let value = line.slice(separatorIndex + 1).trim();

    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function parseInteger(input, fallback) {
  const parsed = Number.parseInt(String(input ?? ""), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function readFirstDefinedEnv(keys, fallback = "") {
  for (const key of keys) {
    const value = process.env[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }

  return fallback;
}

function normalizeBaseUrl(input) {
  const value = String(input ?? "").trim();
  if (!value) {
    return "";
  }

  return value.replace(/\/+$/, "").replace(/\/v1$/i, "");
}

function resolveAiProtocol(input) {
  const value = String(input ?? "").trim().toLowerCase();
  if (value === "anthropic" || value === "claude") {
    return "anthropic";
  }
  if (value === "openai") {
    return "openai";
  }
  return "auto";
}

function inferPreferredAiProtocol({ provider, model }) {
  const hint = `${provider} ${model}`.toLowerCase();

  if (
    hint.includes("openai") ||
    hint.includes("gpt") ||
    hint.includes("o1") ||
    hint.includes("o3") ||
    hint.includes("deepseek") ||
    hint.includes("qwen") ||
    hint.includes("glm") ||
    hint.includes("moonshot") ||
    hint.includes("doubao")
  ) {
    return "openai";
  }

  if (hint.includes("anthropic") || hint.includes("claude")) {
    return "anthropic";
  }

  return provider === "openai" ? "openai" : "anthropic";
}
