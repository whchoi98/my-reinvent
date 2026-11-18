#!/usr/bin/env node
// Local stand-in for the CloudFront distribution: content paths come from data/public, everything
// else from the Next.js server, and every response carries the security headers of the real site
// (except Strict-Transport-Security, which only makes sense over HTTPS).
import { createReadStream, readFileSync, realpathSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTENT = path.join(ROOT, "data", "public");
const PORT = Number(process.env.PORT ?? 3210);
const UPSTREAM = Number(process.env.UPSTREAM_PORT ?? PORT + 1);
const TYPES = {
  ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".txt": "text/plain; charset=utf-8",
  ".pdf": "application/pdf", ".ics": "text/calendar",
};

// One source for the policy: the same file Terraform, this preview and verify-site.sh read.
const POLICY_FILE = path.join(ROOT, "infra", "terraform", "edge", "content-security-policy.txt");
const SECURITY = {
  "content-security-policy": readFileSync(POLICY_FILE, "utf8").split("\n").map((line) => line.trim()).filter(Boolean).join("; "),
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
};

function deny(response) {
  response.writeHead(403, { ...SECURITY, "content-type": "application/xml" });
  response.end("<Error><Code>AccessDenied</Code></Error>");
}

function serveContent(request, response, pathname) {
  let file;
  try {
    file = path.join(CONTENT, decodeURIComponent(pathname));
  } catch {
    deny(response);
    return;
  }
  let size = -1;
  try {
    const stat = statSync(file);
    if (stat.isFile()) {
      file = realpathSync(file);
      if (file.startsWith(realpathSync(CONTENT) + path.sep)) size = stat.size;
    }
  } catch {
    // missing file
  }
  if (size < 0) {
    deny(response);
    return;
  }
  response.writeHead(200, { ...SECURITY, "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "content-length": size, "cache-control": "public, max-age=300" });
  if (request.method === "HEAD") response.end();
  else createReadStream(file).pipe(response);
}

function badGateway(response) {
  if (!response.headersSent) response.writeHead(502, { ...SECURITY, "content-type": "text/plain" });
  response.end("the web server is not answering");
}

function proxy(request, response) {
  const upstream = http.request(
    { host: "127.0.0.1", port: UPSTREAM, path: request.url, method: request.method, headers: request.headers },
    (answer) => {
      response.writeHead(answer.statusCode ?? 502, { ...answer.headers, ...SECURITY });
      answer.on("error", () => response.destroy());
      answer.pipe(response);
    },
  );
  upstream.on("error", () => badGateway(response));
  request.pipe(upstream);
}

const server = http.createServer((request, response) => {
  let pathname;
  try {
    pathname = new URL(request.url ?? "/", "http://localhost").pathname;
  } catch {
    response.writeHead(400, { ...SECURITY, "content-type": "text/plain" });
    response.end("bad request");
    return;
  }
  if (/^\/(data|img|downloads)\//.test(pathname)) serveContent(request, response, pathname);
  else proxy(request, response);
});
server.on("clientError", (error, socket) => socket.end("HTTP/1.1 400 Bad Request\r\n\r\n"));
server.listen(PORT, "127.0.0.1", () => console.log(`preview: http://127.0.0.1:${PORT} (web server on ${UPSTREAM})`));
