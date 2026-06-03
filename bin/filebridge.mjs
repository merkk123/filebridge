#!/usr/bin/env node

import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 37831;
const DEFAULT_MAX_BYTES = 1024 * 1024;

if (isDirectRun()) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

async function main() {
  const { command, positional, options } = parseArgs(process.argv.slice(2));

  if (!command || options.help || command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return;
  }

  if (command === "serve") {
    await serve(required(positional[0], "Missing root."), options);
    return;
  }

  if (command === "list") {
    await listRemote(positional[0] || ".", options);
    return;
  }

  if (command === "read") {
    await readRemote(required(positional[0], "Missing remote path."), options);
    return;
  }

  if (command === "pull") {
    await pullRemote(required(positional[0], "Missing remote path."), positional[1], options);
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

async function serve(rootArg, options) {
  const config = await createFilebridgeHandler(rootArg, options);
  const server = createServer(config.handler);

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.port, config.host, () => {
      server.off("error", reject);
      const address = server.address();
      const actualPort = typeof address === "object" && address ? address.port : config.port;
      console.log(`Filebridge serving ${config.rootRealPath}`);
      console.log(`URL: http://${config.host}:${actualPort}`);
      console.log(`Token: ${config.token}`);
      console.log(`Allow: ${config.allowRules.length ? config.allowRules.join(",") : "<all files under root>"}`);
      console.log("Mode: read-only");
      resolve();
    });
  });
}

async function createFilebridgeHandler(rootArg, options = {}) {
  const root = path.resolve(required(rootArg, "Missing root."));
  const rootRealPath = await realpath(root);
  const host = options.host || DEFAULT_HOST;
  const port = parseIntegerOption(options.port || DEFAULT_PORT, "port", { min: 0, max: 65535 });
  const maxBytes = parseIntegerOption(options["max-bytes"] || DEFAULT_MAX_BYTES, "max-bytes", { min: 1 });
  const token = options.token || randomBytes(24).toString("base64url");
  validateToken(token);
  const allowRules = parseAllowRules(options.allow);

  return {
    rootRealPath,
    host,
    port,
    maxBytes,
    token,
    allowRules,
    handler: createRequestHandler({ rootRealPath, host, port, maxBytes, token, allowRules }),
  };
}

function createRequestHandler({ rootRealPath, host, port, maxBytes, token, allowRules }) {
  return async (request, response) => {
    try {
      if (!authenticate(request, token)) {
        audit("deny", request, "auth");
        sendJson(response, 401, { error: "Unauthorized" });
        return;
      }

      const url = new URL(request.url || "/", `http://${host}:${port}`);

      if (request.method === "GET" && url.pathname === "/health") {
        sendJson(response, 200, { ok: true });
        return;
      }

      if (request.method === "GET" && url.pathname === "/v1/list") {
        const remotePath = url.searchParams.get("path") || ".";
        const access = await resolveInsideRoot(rootRealPath, remotePath);
        requireAllowed(access.canonicalRemotePath, allowRules);
        const targetStat = await stat(access.target);

        if (!targetStat.isDirectory()) {
          throw new ClientError(400, "Path is not a directory.");
        }

        const entries = await readdir(access.target, { withFileTypes: true });
        audit("list", request, remotePath);
        sendJson(response, 200, {
          path: normalizeRemotePath(remotePath),
          entries: await Promise.all(entries.map(async (entry) => {
            const entryPath = path.join(access.target, entry.name);
            const entryStat = await lstat(entryPath);
            return {
              name: entry.name,
              type: entry.isDirectory() ? "directory" : entry.isSymbolicLink() ? "symlink" : "file",
              size: entryStat.size,
              mtime: entryStat.mtime.toISOString(),
            };
          })),
        });
        return;
      }

      if (request.method === "GET" && url.pathname === "/v1/read") {
        const remotePath = required(url.searchParams.get("path"), "Missing path.");
        const access = await resolveInsideRoot(rootRealPath, remotePath);
        requireAllowed(access.canonicalRemotePath, allowRules);
        const targetStat = await stat(access.target);

        if (!targetStat.isFile()) {
          throw new ClientError(400, "Path is not a file.");
        }

        if (targetStat.size > maxBytes) {
          throw new ClientError(413, `File is larger than max-bytes (${maxBytes}).`);
        }

        const content = await readFile(access.target, "utf8");
        audit("read", request, remotePath);
        sendJson(response, 200, {
          path: normalizeRemotePath(remotePath),
          size: targetStat.size,
          encoding: "utf8",
          content,
        });
        return;
      }

      sendJson(response, 404, { error: "Not found" });
    } catch (error) {
      if (error instanceof ClientError) {
        sendJson(response, error.status, { error: error.message });
        return;
      }

      audit("error", request, error.message);
      sendJson(response, 500, { error: "Internal server error" });
    }
  };
}

async function listRemote(remotePath, options) {
  const body = await requestJson("/v1/list", { path: remotePath }, options);
  for (const entry of body.entries) {
    const marker = entry.type === "directory" ? "/" : "";
    console.log(`${entry.name}${marker}\t${entry.size}\t${entry.mtime}`);
  }
}

async function readRemote(remotePath, options) {
  const body = await requestJson("/v1/read", { path: remotePath }, options);
  process.stdout.write(body.content);
}

async function pullRemote(remotePath, localPath, options) {
  const body = await requestJson("/v1/read", { path: remotePath }, options);
  const outputPath = path.resolve(localPath || path.basename(remotePath));
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, body.content, "utf8");
  console.log(`Wrote ${outputPath}`);
}

async function requestJson(endpoint, params, options) {
  const baseUrl = options.url || process.env.FILEBRIDGE_URL;
  const token = options.token || process.env.FILEBRIDGE_TOKEN;

  if (!baseUrl) {
    throw new Error("Missing --url or FILEBRIDGE_URL.");
  }

  if (!token) {
    throw new Error("Missing --token or FILEBRIDGE_TOKEN.");
  }

  const url = new URL(endpoint, baseUrl);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const body = await response.json();

  if (!response.ok) {
    throw new Error(body.error || `Request failed with ${response.status}.`);
  }

  return body;
}

async function resolveInsideRoot(rootRealPath, remotePath) {
  const normalized = normalizeRemotePath(remotePath);
  if (normalized === ".." || normalized.startsWith("../")) {
    throw new ClientError(403, "Path escapes the shared root.");
  }

  const absolute = path.resolve(rootRealPath, normalized);
  let targetRealPath;
  try {
    targetRealPath = await realpath(absolute);
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new ClientError(404, "Path not found.");
    }
    throw error;
  }
  const relative = path.relative(rootRealPath, targetRealPath);

  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new ClientError(403, "Path escapes the shared root.");
  }

  return {
    target: targetRealPath,
    requestedRemotePath: normalized,
    canonicalRemotePath: relative ? relative.split(path.sep).join("/") : ".",
  };
}

function requireAllowed(remotePath, allowRules) {
  if (allowRules.length === 0) {
    return;
  }

  const normalized = normalizeRemotePath(remotePath);
  if (!allowRules.some((rule) => matchesRule(normalized, rule))) {
    throw new ClientError(403, "Path is not allowed by --allow.");
  }
}

function matchesRule(remotePath, rule) {
  const normalizedRule = normalizeRemotePath(rule);

  if (normalizedRule === remotePath) {
    return true;
  }

  if (normalizedRule.endsWith("/**")) {
    const prefix = normalizedRule.slice(0, -3);
    return remotePath === prefix || remotePath.startsWith(`${prefix}/`);
  }

  if (normalizedRule.startsWith("*.")) {
    return remotePath.endsWith(normalizedRule.slice(1));
  }

  return false;
}

function normalizeRemotePath(remotePath) {
  const normalized = path.posix.normalize(String(remotePath).replaceAll("\\", "/"));

  if (normalized === ".") {
    return ".";
  }

  return normalized.replace(/^\/+/, "");
}

function authenticate(request, token) {
  const header = request.headers.authorization || "";
  const provided = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  const expected = Buffer.from(token);
  const actual = Buffer.from(provided);

  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function sendJson(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

function audit(action, request, detail) {
  const now = new Date().toISOString();
  const address = request.socket.remoteAddress || "unknown";
  console.error(JSON.stringify({ time: now, action, address, detail }));
}

function parseAllowRules(value) {
  if (!value) {
    return [];
  }

  return String(value)
    .split(",")
    .map((rule) => rule.trim())
    .filter(Boolean);
}

function parseIntegerOption(value, name, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const number = Number(value);

  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`--${name} must be an integer from ${min} to ${max}.`);
  }

  return number;
}

function validateToken(token) {
  if (typeof token !== "string" || Buffer.byteLength(token) < 16) {
    throw new Error("--token must be at least 16 bytes.");
  }
}

function isDirectRun() {
  return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
}

export {
  createFilebridgeHandler,
  listRemote,
  normalizeRemotePath,
  parseArgs,
  pullRemote,
  readRemote,
  requestJson,
  resolveInsideRoot,
  serve,
};

function parseArgs(args) {
  const [command, ...rest] = args;
  const positional = [];
  const options = {};

  for (let index = 0; index < rest.length; index += 1) {
    const value = rest[index];

    if (!value.startsWith("--")) {
      positional.push(value);
      continue;
    }

    const option = value.slice(2);
    const [rawKey, inlineValue] = option.split("=", 2);

    if (inlineValue !== undefined) {
      options[rawKey] = inlineValue;
      continue;
    }

    const next = rest[index + 1];
    if (!next || next.startsWith("--")) {
      options[rawKey] = true;
      continue;
    }

    options[rawKey] = next;
    index += 1;
  }

  return { command, positional, options };
}

function required(value, message) {
  if (!value) {
    throw new Error(message);
  }

  return value;
}

function printHelp() {
  console.log(`Filebridge

Usage:
  filebridge serve <root> [--host 127.0.0.1] [--port 37831] [--token <token>]
  filebridge list [path] --url <server> --token <token>
  filebridge read <path> --url <server> --token <token>
  filebridge pull <path> [local-path] --url <server> --token <token>

Environment:
  FILEBRIDGE_URL
  FILEBRIDGE_TOKEN

Serve options:
  --allow <rules>       Comma-separated rules such as "*.md,docs/**".
  --max-bytes <bytes>   Maximum readable file size. Default: ${DEFAULT_MAX_BYTES}.
`);
}

class ClientError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
