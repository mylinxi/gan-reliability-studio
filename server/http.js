import fs from "node:fs/promises";
import path from "node:path";

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8"
};

const API_CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400"
};

export async function readJsonBody(req, limitBytes) {
  const chunks = [];
  let totalLength = 0;

  for await (const chunk of req) {
    totalLength += chunk.length;
    if (totalLength > limitBytes) {
      throw createHttpError(413, "请求体过大。");
    }
    chunks.push(chunk);
  }

  if (!chunks.length) {
    return {};
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    return {};
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw createHttpError(400, "请求体不是合法 JSON。");
  }
}

export async function readMultipartFormData(req, limitBytes) {
  const contentType = String(req.headers["content-type"] || "");
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!match) {
    throw createHttpError(400, "缺少 multipart boundary。");
  }

  const boundary = match[1] || match[2];
  const chunks = [];
  let totalLength = 0;

  for await (const chunk of req) {
    totalLength += chunk.length;
    if (totalLength > limitBytes) {
      throw createHttpError(413, "上传文件过大。");
    }
    chunks.push(chunk);
  }

  const body = Buffer.concat(chunks);
  const boundaryBuffer = Buffer.from(`--${boundary}`);
  const headerSeparator = Buffer.from("\r\n\r\n");
  const fields = {};
  const files = [];

  let cursor = body.indexOf(boundaryBuffer);
  while (cursor !== -1) {
    cursor += boundaryBuffer.length;

    if (body.slice(cursor, cursor + 2).toString() === "--") {
      break;
    }

    if (body.slice(cursor, cursor + 2).toString() === "\r\n") {
      cursor += 2;
    }

    const nextBoundary = body.indexOf(boundaryBuffer, cursor);
    if (nextBoundary === -1) {
      break;
    }

    let part = body.slice(cursor, nextBoundary);
    if (part.slice(-2).toString() === "\r\n") {
      part = part.slice(0, -2);
    }

    const headerEnd = part.indexOf(headerSeparator);
    if (headerEnd === -1) {
      cursor = nextBoundary;
      continue;
    }

    const rawHeaders = part.slice(0, headerEnd).toString("utf8");
    const content = part.slice(headerEnd + headerSeparator.length);
    const disposition = rawHeaders.match(/content-disposition:\s*form-data;\s*name="([^"]+)"(?:;\s*filename="([^"]*)")?/i);

    if (!disposition) {
      cursor = nextBoundary;
      continue;
    }

    const fieldName = disposition[1];
    const filename = disposition[2];
    const contentTypeMatch = rawHeaders.match(/content-type:\s*([^\r\n]+)/i);
    const partContentType = contentTypeMatch ? contentTypeMatch[1].trim() : "application/octet-stream";

    if (typeof filename === "string") {
      files.push({
        fieldName,
        filename,
        contentType: partContentType,
        data: content
      });
    } else {
      const value = content.toString("utf8");
      if (fieldName in fields) {
        const current = fields[fieldName];
        fields[fieldName] = Array.isArray(current) ? [...current, value] : [current, value];
      } else {
        fields[fieldName] = value;
      }
    }

    cursor = nextBoundary;
  }

  return { fields, files };
}

export function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    ...API_CORS_HEADERS,
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  res.end(body);
}

export function sendNoContent(res, statusCode = 204) {
  res.writeHead(statusCode, API_CORS_HEADERS);
  res.end();
}

export async function servePublicFile(res, projectRoot, publicFiles, requestedPath) {
  const normalized = requestedPath === "/" ? "/index.html" : requestedPath;
  const relativePath = normalized.replace(/^\/+/, "");

  if (!publicFiles.has(relativePath)) {
    return false;
  }

  const fullPath = path.join(projectRoot, relativePath);
  const extension = path.extname(relativePath).toLowerCase();
  const contentType = MIME_TYPES[extension] || "application/octet-stream";
  const data = await fs.readFile(fullPath);

  res.writeHead(200, {
    "content-type": contentType,
    "cache-control": extension === ".html" ? "no-store" : "public, max-age=300"
  });
  res.end(data);
  return true;
}

export async function serveWebDistFile(res, webDistRoot, requestedPath) {
  if (!webDistRoot) {
    return false;
  }

  const normalizedPath = requestedPath === "/" ? "/index.html" : requestedPath;
  const relativePath = normalizedPath.replace(/^\/+/, "");
  const safePath = path.normalize(relativePath).replace(/^([.][.][\\/])+/, "");
  const candidatePath = path.join(webDistRoot, safePath);

  try {
    const stats = await fs.stat(candidatePath);
    if (stats.isFile()) {
      const extension = path.extname(candidatePath).toLowerCase();
      const contentType = MIME_TYPES[extension] || "application/octet-stream";
      const data = await fs.readFile(candidatePath);
      res.writeHead(200, {
        "content-type": contentType,
        "cache-control": extension === ".html" ? "no-store" : "public, max-age=300"
      });
      res.end(data);
      return true;
    }
  } catch {
    // ignore and fall back to SPA entry
  }

  try {
    const indexPath = path.join(webDistRoot, "index.html");
    const data = await fs.readFile(indexPath);
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store"
    });
    res.end(data);
    return true;
  } catch {
    return false;
  }
}

export function createHttpError(statusCode, message, details) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.details = details;
  return error;
}

export function sendError(res, error, requestId) {
  const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
  const payload = {
    ok: false,
    error: {
      message: error?.message || "服务器内部错误。",
      requestId
    }
  };

  if (error?.details) {
    payload.error.details = error.details;
  }

  sendJson(res, statusCode, payload);
}

export function createRequestContext(req) {
  const requestId = `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const startAt = Date.now();
  const url = new URL(req.url || "/", "http://127.0.0.1");

  return {
    requestId,
    startAt,
    method: req.method || "GET",
    url
  };
}

export function logRequest(context, statusCode) {
  const durationMs = Date.now() - context.startAt;
  console.log(`[${new Date().toISOString()}] ${context.requestId} ${context.method} ${context.url.pathname} ${statusCode} ${durationMs}ms`);
}
