import { createHttpError } from "./http.js";

export class AIClient {
  constructor(config) {
    this.config = config;
    this.modelCache = null;
    this.resolvedProtocol = config.protocol !== "auto" ? config.protocol : null;
  }

  isConfigured() {
    return Boolean(this.config.baseUrl && this.config.apiKey);
  }

  async listModels() {
    if (this.modelCache && this.modelCache.expiresAt > Date.now()) {
      return this.modelCache.payload;
    }

    const payload = await this.withProtocol(async (protocol) => {
      const response = await this.request(protocol, "/v1/models", { method: "GET" });
      const data = await readResponseAsJson(response);
      return normalizeModelListPayload(data);
    });

    this.modelCache = {
      payload,
      expiresAt: Date.now() + 60_000
    };

    return payload;
  }

  async createMessage(payload) {
    return this.withProtocol(async (protocol) => {
      if (protocol === "openai") {
        return requestOpenAiMessage(this, payload);
      }

      const response = await this.request(protocol, "/v1/messages", {
        method: "POST",
        body: buildAnthropicPayload(payload)
      });
      const data = await readResponseAsJson(response);
      return normalizeAnthropicMessage(data, payload.model);
    });
  }

  async withProtocol(executor) {
    const candidates = getProtocolCandidates(this.config, this.resolvedProtocol);
    const errors = [];

    for (let index = 0; index < candidates.length; index += 1) {
      const protocol = candidates[index];

      try {
        const result = await executor(protocol);
        this.resolvedProtocol = protocol;
        return result;
      } catch (error) {
        errors.push(error);
        if (!(this.config.protocol === "auto" && !this.resolvedProtocol && index < candidates.length - 1)) {
          throw mergeAttemptErrors(errors);
        }
      }
    }

    throw mergeAttemptErrors(errors);
  }

  async request(protocol, pathname, options) {
    if (!this.isConfigured()) {
      throw createHttpError(503, "AI 上游尚未配置，请先设置 API 地址和密钥。");
    }

    let target;

    try {
      target = buildTargetUrl(this.config.baseUrl, pathname);
    } catch (error) {
      throw createHttpError(500, "AI 上游地址格式无效。", {
        protocol,
        baseUrl: this.config.baseUrl,
        reason: error.message
      });
    }

    const headers = buildHeaders(protocol, this.config, options.headers, Boolean(options.body));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);

    try {
      const response = await fetch(target, {
        method: options.method,
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw createHttpError(502, "AI 上游请求失败。", {
          protocol,
          upstreamStatus: response.status,
          upstreamBody: errorText,
          upstreamUrl: target.toString()
        });
      }

      return response;
    } catch (error) {
      if (error.name === "AbortError") {
        throw createHttpError(504, "AI 上游请求超时。", {
          protocol,
          upstreamUrl: target.toString()
        });
      }
      if (error.statusCode) {
        throw error;
      }
      throw createHttpError(502, "无法连接到 AI 上游服务。", {
        protocol,
        upstreamUrl: target.toString(),
        reason: error.message
      });
    } finally {
      clearTimeout(timeout);
    }
  }
}

async function readResponseAsJson(response) {
  try {
    return await response.json();
  } catch {
    throw createHttpError(502, "AI 上游返回了无法解析的 JSON。");
  }
}

function extractText(payload) {
  if (!Array.isArray(payload?.content)) {
    return "";
  }

  return payload.content
    .filter((item) => item?.type === "text")
    .map((item) => item.text || "")
    .join("\n")
    .trim();
}

function ensureTrailingSlash(url) {
  return url.endsWith("/") ? url : `${url}/`;
}

function getProtocolCandidates(config, resolvedProtocol) {
  if (resolvedProtocol) {
    return [resolvedProtocol];
  }

  if (config.protocol && config.protocol !== "auto") {
    return [config.protocol];
  }

  return config.preferredProtocol === "openai"
    ? ["openai", "anthropic"]
    : ["anthropic", "openai"];
}

function buildHeaders(protocol, config, extraHeaders = {}, hasBody = false) {
  const headers = {
    accept: "application/json",
    ...(hasBody ? { "content-type": "application/json" } : {}),
    ...(extraHeaders || {})
  };

  if (protocol === "openai") {
    headers.authorization = `Bearer ${config.apiKey}`;
    return headers;
  }

  headers["anthropic-version"] = config.anthropicVersion;
  headers["x-api-key"] = config.apiKey;
  return headers;
}

function buildTargetUrl(baseUrl, pathname) {
  const normalizedPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const target = new URL(ensureTrailingSlash(baseUrl));
  const basePath = target.pathname.replace(/\/+$/, "");

  if (basePath.toLowerCase().endsWith("/v1") && normalizedPath.toLowerCase().startsWith("/v1/")) {
    target.pathname = `${basePath.slice(0, -3)}${normalizedPath}` || "/";
    return target;
  }

  target.pathname = `${basePath}${normalizedPath}` || "/";
  return target;
}

function buildAnthropicPayload(payload) {
  return removeUndefinedFields({
    model: payload.model,
    max_tokens: payload.max_tokens,
    temperature: payload.temperature,
    system: typeof payload.system === "string" && payload.system.trim() ? payload.system.trim() : undefined,
    messages: normalizeMessages(payload.messages)
  });
}

function buildOpenAiPayload(payload) {
  const messages = [];
  const system = typeof payload.system === "string" ? payload.system.trim() : "";

  if (system) {
    messages.push({
      role: "system",
      content: system
    });
  }

  messages.push(...normalizeMessages(payload.messages));

  return removeUndefinedFields({
    model: payload.model,
    max_tokens: payload.max_tokens,
    temperature: payload.temperature,
    messages
  });
}

function buildOpenAiResponsesPayload(payload) {
  const messages = normalizeMessages(payload.messages);
  const system = typeof payload.system === "string" ? payload.system.trim() : "";
  const input = messages.length === 1 && messages[0].role === "user"
    ? messages[0].content
    : messages.map((message) => ({
      role: message.role,
      content: message.content
    }));

  return removeUndefinedFields({
    model: payload.model,
    max_output_tokens: payload.max_tokens,
    temperature: payload.temperature,
    instructions: system || undefined,
    input
  });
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

function normalizeModelListPayload(payload) {
  if (Array.isArray(payload)) {
    return { data: payload };
  }

  if (Array.isArray(payload?.data)) {
    return {
      ...payload,
      data: payload.data
    };
  }

  if (Array.isArray(payload?.models)) {
    return {
      ...payload,
      data: payload.models
    };
  }

  return {
    ...(payload && typeof payload === "object" ? payload : {}),
    data: []
  };
}

function normalizeAnthropicMessage(payload, fallbackModel) {
  return {
    raw: payload,
    text: extractText(payload),
    usage: payload?.usage || null,
    id: payload?.id || null,
    model: payload?.model || fallbackModel
  };
}

function normalizeOpenAiMessage(payload, fallbackModel) {
  return {
    raw: payload,
    text: extractOpenAiText(payload),
    usage: payload?.usage || null,
    id: payload?.id || null,
    model: payload?.model || fallbackModel
  };
}

function normalizeOpenAiResponsesMessage(payload, fallbackModel) {
  return {
    raw: payload,
    text: extractOpenAiResponsesText(payload),
    usage: payload?.usage || null,
    id: payload?.id || null,
    model: payload?.model || fallbackModel
  };
}

function extractOpenAiText(payload) {
  const choice = Array.isArray(payload?.choices) ? payload.choices[0] : null;
  const content = choice?.message?.content ?? choice?.text;
  return normalizeTextContent(content);
}

function extractOpenAiResponsesText(payload) {
  if (typeof payload?.output_text === "string" && payload.output_text.trim()) {
    return payload.output_text.trim();
  }

  if (!Array.isArray(payload?.output)) {
    return "";
  }

  const content = payload.output.flatMap((item) => {
    if (typeof item?.content === "string") {
      return [item.content];
    }
    if (!Array.isArray(item?.content)) {
      return [];
    }

    return item.content.map((entry) => {
      if (typeof entry === "string") {
        return entry;
      }
      if (typeof entry?.text === "string") {
        return entry.text;
      }
      if (typeof entry?.content === "string") {
        return entry.content;
      }
      if (typeof entry?.output_text === "string") {
        return entry.output_text;
      }
      return "";
    });
  });

  return normalizeTextContent(content);
}

function normalizeTextContent(content) {
  if (typeof content === "string") {
    return content.trim();
  }

  if (!Array.isArray(content)) {
    return "";
  }

  return content
    .map((item) => {
      if (typeof item === "string") {
        return item;
      }
      if (typeof item?.text === "string") {
        return item.text;
      }
      if (typeof item?.content === "string") {
        return item.content;
      }
      return "";
    })
    .filter(Boolean)
    .join("\n")
    .trim();
}

function removeUndefinedFields(payload) {
  return Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined));
}

async function requestOpenAiMessage(client, payload) {
  try {
    const response = await client.request("openai", "/v1/responses", {
      method: "POST",
      body: buildOpenAiResponsesPayload(payload)
    });
    const data = await readResponseAsJson(response);
    return normalizeOpenAiResponsesMessage(data, payload.model);
  } catch (error) {
    if (!shouldRetryLegacyOpenAi(error)) {
      throw error;
    }
  }

  const response = await client.request("openai", "/v1/chat/completions", {
    method: "POST",
    body: buildOpenAiPayload(payload)
  });
  const data = await readResponseAsJson(response);
  return normalizeOpenAiMessage(data, payload.model);
}

function shouldRetryLegacyOpenAi(error) {
  const upstreamStatus = Number(error?.details?.upstreamStatus || 0);
  if (upstreamStatus >= 500) {
    return true;
  }

  if ([404, 405, 410, 501].includes(upstreamStatus)) {
    return true;
  }

  const upstreamBody = String(error?.details?.upstreamBody || "").toLowerCase();
  return (
    upstreamStatus === 400 &&
    (
      upstreamBody.includes("responses") ||
      upstreamBody.includes("not found") ||
      upstreamBody.includes("unknown") ||
      upstreamBody.includes("unsupported")
    )
  );
}

function mergeAttemptErrors(errors) {
  if (!errors.length) {
    return createHttpError(502, "AI 上游请求失败。");
  }

  if (errors.length === 1) {
    return errors[0];
  }

  const lastError = errors[errors.length - 1];

  return createHttpError(
    Number.isInteger(lastError?.statusCode) ? lastError.statusCode : 502,
    "AI 上游请求失败，已自动尝试 Anthropic 与 OpenAI 两种协议。",
    {
      ...(lastError?.details || {}),
      attempts: errors.map((error) => ({
        protocol: error?.details?.protocol || null,
        upstreamStatus: error?.details?.upstreamStatus || null,
        upstreamUrl: error?.details?.upstreamUrl || null,
        reason: error?.details?.reason || error?.message || null,
        upstreamBody: error?.details?.upstreamBody || null
      }))
    }
  );
}
