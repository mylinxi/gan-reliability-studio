import type { ErrorEnvelope, JsonEnvelope } from "./types";

function readEnvelopeError(payload: unknown, fallback: string) {
  if (typeof payload === "object" && payload !== null && "error" in payload) {
    return String((payload as ErrorEnvelope).error?.message || fallback);
  }

  return fallback;
}

function assertJsonEnvelope<T>(payload: unknown, path: string): asserts payload is JsonEnvelope<T> {
  if (!payload || typeof payload !== "object" || !("ok" in payload) || !("data" in payload)) {
    throw new Error(`接口 ${path} 返回的数据结构不符合预期。`);
  }
}

function readUnexpectedResponseError(path: string, contentType: string, rawText: string) {
  const normalizedType = contentType || "unknown content-type";
  const preview = rawText.trim().slice(0, 80).replace(/\s+/g, " ");

  if (normalizedType.includes("text/html") || preview.startsWith("<!doctype html") || preview.startsWith("<html")) {
    return `接口 ${path} 返回了 HTML 页面而不是 JSON。通常是后端没有重启，或当前浏览器连到的是旧版 Node 服务。`;
  }

  return `接口 ${path} 返回了非 JSON 内容（${normalizedType}），当前前后端版本可能没有对齐。`;
}

export async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    const response = await fetch(path, {
      ...init,
      headers: {
        accept: "application/json",
        ...(init.headers || {})
      }
    });

    const contentType = response.headers.get("content-type") || "";
    const rawText = await response.text();
    let payload: unknown = null;

    try {
      payload = rawText ? JSON.parse(rawText) : null;
    } catch {
      payload = null;
    }

    if (!contentType.includes("application/json")) {
      throw new Error(readUnexpectedResponseError(path, contentType, rawText));
    }

    if (!response.ok) {
      const message = readEnvelopeError(payload, `Request failed: ${response.status}`);
      throw new Error(message);
    }

    assertJsonEnvelope<T>(payload, path);
    return payload.data;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : "请求失败，请稍后重试。");
  }
}

export async function fetchJson<T>(path: string): Promise<T> {
  return requestJson<T>(path);
}
