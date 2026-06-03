import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import {
  createFilebridgeHandler,
  listRemote,
  pullRemote,
  readRemote,
} from "../bin/filebridge.mjs";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(testDir, "..");
const cliPath = path.join(projectRoot, "bin", "filebridge.mjs");
const tempRoot = path.join(testDir, ".tmp");
const validToken = "test-token-with-enough-entropy";

after(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

test("help is available through --help", async () => {
  const result = await runCli(["--help"]);

  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Usage:/);
});

test("serve refuses a missing explicit root", async () => {
  const result = await runCli(["serve", "--port", "0", "--token", validToken], {
    timeoutMs: 750,
  });

  assert.equal(result.timedOut, false, "serve without a root kept running");
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /Missing root/i);
});

test("serve rejects weak user-provided tokens", async (t) => {
  const sandbox = await makeSandbox(t);
  const root = path.join(sandbox, "root");
  await mkdir(root);
  const result = await runCli(["serve", root, "--port", "0", "--token", "short"], {
    timeoutMs: 750,
  });

  assert.equal(result.timedOut, false, "serve with a weak token kept running");
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /token/i);
});

test("health and file endpoints require bearer token auth", async (t) => {
  const sandbox = await makeSandbox(t);
  const root = path.join(sandbox, "root");
  await mkdir(root);
  const server = await startServer(t, root);

  const missing = await getJson(server, "/health");
  assert.equal(missing.status, 401);

  const wrong = await getJson(server, "/health", "wrong-token");
  assert.equal(wrong.status, 401);

  const correct = await getJson(server, "/health", server.token);
  assert.equal(correct.status, 200);
  assert.equal(correct.body.ok, true);
});

test("path traversal outside the root is denied", async (t) => {
  const sandbox = await makeSandbox(t);
  const root = path.join(sandbox, "root");
  await mkdir(root);
  await writeFile(path.join(root, "inside.txt"), "inside", "utf8");
  await writeFile(path.join(sandbox, "outside.txt"), "outside", "utf8");
  const server = await startServer(t, root);

  const response = await getJson(server, "/v1/read", server.token, {
    path: "../outside.txt",
  });

  assert.equal(response.status, 403);
  assert.match(response.body.error, /escapes/i);

  const missingTraversal = await getJson(server, "/v1/read", server.token, {
    path: "../missing-outside.txt",
  });

  assert.equal(missingTraversal.status, 403);
  assert.match(missingTraversal.body.error, /escapes/i);
});

test("missing files return a client error instead of an internal error", async (t) => {
  const sandbox = await makeSandbox(t);
  const root = path.join(sandbox, "root");
  await mkdir(root);
  const server = await startServer(t, root);

  const response = await getJson(server, "/v1/read", server.token, {
    path: "missing.txt",
  });

  assert.equal(response.status, 404);
  assert.match(response.body.error, /not found/i);
});

test("symlink escape outside the root is denied and list does not follow it", async (t) => {
  const sandbox = await makeSandbox(t);
  const root = path.join(sandbox, "root");
  const allowed = path.join(root, "allowed");
  await mkdir(allowed, { recursive: true });
  const outsideContent = "outside-secret-target";
  const outsidePath = path.join(sandbox, "outside-secret.txt");
  await writeFile(outsidePath, outsideContent, "utf8");
  await symlink(outsidePath, path.join(allowed, "escape.txt"));
  const server = await startServer(t, root, { allow: "allowed/**" });

  const readResponse = await getJson(server, "/v1/read", server.token, {
    path: "allowed/escape.txt",
  });
  assert.equal(readResponse.status, 403);

  const listResponse = await getJson(server, "/v1/list", server.token, {
    path: "allowed",
  });
  assert.equal(listResponse.status, 200);
  const entry = listResponse.body.entries.find((item) => item.name === "escape.txt");
  assert.ok(entry);
  assert.equal(entry.type, "symlink");
  assert.notEqual(entry.size, Buffer.byteLength(outsideContent));
});

test("allow rules are enforced against the canonical in-root target", async (t) => {
  const sandbox = await makeSandbox(t);
  const root = path.join(sandbox, "root");
  const allowed = path.join(root, "allowed");
  const privateDir = path.join(root, "private");
  await mkdir(allowed, { recursive: true });
  await mkdir(privateDir, { recursive: true });
  await writeFile(path.join(privateDir, "secret.txt"), "private", "utf8");
  await symlink(path.join(privateDir, "secret.txt"), path.join(allowed, "shortcut.txt"));
  const server = await startServer(t, root, { allow: "allowed/**" });

  const response = await getJson(server, "/v1/read", server.token, {
    path: "allowed/shortcut.txt",
  });

  assert.equal(response.status, 403);
  assert.match(response.body.error, /allow/i);
});

test("allow rules permit matching paths and reject misses", async (t) => {
  const sandbox = await makeSandbox(t);
  const root = path.join(sandbox, "root");
  const docs = path.join(root, "docs");
  await mkdir(docs, { recursive: true });
  await writeFile(path.join(docs, "spec.md"), "spec", "utf8");
  await writeFile(path.join(root, "notes.txt"), "notes", "utf8");
  const server = await startServer(t, root, { allow: "*.md,docs/**" });

  const allowed = await getJson(server, "/v1/read", server.token, {
    path: "docs/spec.md",
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.content, "spec");

  const denied = await getJson(server, "/v1/read", server.token, {
    path: "notes.txt",
  });
  assert.equal(denied.status, 403);
});

test("max file size is enforced and invalid max-bytes is rejected", async (t) => {
  const sandbox = await makeSandbox(t);
  const root = path.join(sandbox, "root");
  await mkdir(root);
  await writeFile(path.join(root, "large.txt"), "0123456789", "utf8");
  const server = await startServer(t, root, { maxBytes: 5 });

  const tooLarge = await getJson(server, "/v1/read", server.token, {
    path: "large.txt",
  });
  assert.equal(tooLarge.status, 413);

  const invalid = await runCli(
    ["serve", root, "--port", "0", "--token", validToken, "--max-bytes", "nope"],
    { timeoutMs: 750 },
  );
  assert.equal(invalid.timedOut, false, "serve with invalid max-bytes kept running");
  assert.notEqual(invalid.code, 0);
  assert.match(invalid.stderr, /max-bytes/i);
});

test("list, read, and pull client commands work against the server", async (t) => {
  const sandbox = await makeSandbox(t);
  const root = path.join(sandbox, "root");
  const docs = path.join(root, "docs");
  await mkdir(docs, { recursive: true });
  await writeFile(path.join(docs, "spec.md"), "hello from filebridge", "utf8");
  const server = await startServer(t, root, { allow: "docs/**" });

  await withMockFetch(t, server, async () => {
    const list = await captureConsoleLog(async () => {
      await listRemote("docs", { url: server.url, token: server.token });
    });
    assert.match(list, /spec\.md/);

    const read = await captureStdout(async () => {
      await readRemote("docs/spec.md", { url: server.url, token: server.token });
    });
    assert.equal(read, "hello from filebridge");

    const pulledPath = path.join(sandbox, "pulled", "spec.md");
    await captureConsoleLog(async () => {
      await pullRemote("docs/spec.md", pulledPath, { url: server.url, token: server.token });
    });
    assert.equal(await readFile(pulledPath, "utf8"), "hello from filebridge");
  });
});

async function makeSandbox(t) {
  await mkdir(tempRoot, { recursive: true });
  const sandbox = await mkdtemp(path.join(tempRoot, "case-"));
  t.after(async () => {
    await rm(sandbox, { recursive: true, force: true });
  });
  return sandbox;
}

async function startServer(t, root, options = {}) {
  const token = options.token || validToken;
  const server = await createFilebridgeHandler(
    root,
    {
      host: "127.0.0.1",
      port: 37831,
      token,
      allow: options.allow,
      "max-bytes": options.maxBytes,
    },
  );
  return { ...server, url: "http://filebridge.test", token };
}

async function getJson(server, endpoint, token, params = {}) {
  const url = new URL(endpoint, server.url);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  return callHandler(server.handler, `${url.pathname}${url.search}`, headers);
}

function callHandler(handler, url, headers = {}) {
  return new Promise((resolve, reject) => {
    const request = {
      method: "GET",
      url,
      headers,
      socket: {
        remoteAddress: "test",
      },
    };
    const response = {
      status: 200,
      body: "",
      writeHead(status) {
        this.status = status;
      },
      end(chunk = "") {
        this.body += chunk;
        resolve({
          status: this.status,
          body: JSON.parse(this.body),
        });
      },
    };

    Promise.resolve(handler(request, response)).catch(reject);
  });
}

async function withMockFetch(t, server, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const auth = init.headers?.Authorization || init.headers?.authorization || "";
    const result = await callHandler(server.handler, `${url.pathname}${url.search}`, {
      authorization: auth,
    });
    return new Response(JSON.stringify(result.body), {
      status: result.status,
      headers: {
        "Content-Type": "application/json",
      },
    });
  };

  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  await fn();
}

async function captureConsoleLog(fn) {
  const originalLog = console.log;
  const lines = [];
  console.log = (...args) => {
    lines.push(args.join(" "));
  };

  try {
    await fn();
    return lines.join("\n");
  } finally {
    console.log = originalLog;
  }
}

async function captureStdout(fn) {
  const originalWrite = process.stdout.write;
  let output = "";
  process.stdout.write = (chunk, ...args) => {
    output += String(chunk);
    const callback = args.find((arg) => typeof arg === "function");
    if (callback) {
      callback();
    }
    return true;
  };

  try {
    await fn();
    return output;
  } finally {
    process.stdout.write = originalWrite;
  }
}

function runCli(args, options = {}) {
  const timeoutMs = options.timeoutMs || 2000;
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      cwd: projectRoot,
      env: { ...process.env, ...options.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });

    const timeout = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      child.kill("SIGTERM");
      resolve({ code: null, stdout, stderr, timedOut: true });
    }, timeoutMs);

    child.on("exit", (code) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      resolve({ code, stdout, stderr, timedOut: false });
    });
  });
}
