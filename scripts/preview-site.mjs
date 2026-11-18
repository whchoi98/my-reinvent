#!/usr/bin/env node
// Local stand-in for the CloudFront distribution: content paths come from data/public, everything
// else from the Next.js server, and every response carries the security headers of the real site.
import { createReadStream, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTENT = path.join(ROOT, "data", "public");
const PORT = Number(process.env.PORT ?? 3210);
const UPSTREAM = Number(process.env.UPSTREAM_PORT ?? PORT + 1);
const TYPES = { ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".html": "text/html; charset=utf-8" };

// Keep in step with local.content_security_policy in infra/terraform/edge/main.tf.
const SECURITY = {
  "content-security-policy": [
    "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
    "font-src 'self'", "connect-src 'self'", "frame-src https://www.youtube-nocookie.com", "frame-ancestors 'none'",
    "base-uri 'self'", "form-action 'self'", "object-src 'none'",
  ].join("; "),
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
};

function serveContent(request, response, pathname) {
  const file = path.join(CONTENT, decodeURIComponent(pathname));
  let size = -1;
  if (file.startsWith(CONTENT + path.sep)) {
    try {
      const stat = statSync(file);
      if (stat.isFile()) size = stat.size;
    } catch {
      // missing file
    }
  }
  if (size < 0) {
    response.writeHead(403, { ...SECURITY, "content-type": "application/xml" });
    response.end("<Error><Code>AccessDenied</Code></Error>");
    return;
  }
  response.writeHead(200, { ...SECURITY, "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "content-length": size, "cache-control": "public, max-age=300" });
  if (request.method === "HEAD") response.end();
  else createReadStream(file).pipe(response);
}

function proxy(request, response) {
  const upstream = http.request(
    { host: "127.0.0.1", port: UPSTREAM, path: request.url, method: request.method, headers: request.headers },
    (answer) => {
      response.writeHead(answer.statusCode ?? 502, { ...answer.headers, ...SECURITY });
      answer.pipe(response);
    },
  );
  upstream.on("error", () => {
    response.writeHead(502, { "content-type": "text/plain" });
    response.end("the web server is not answering");
  });
  request.pipe(upstream);
}

http.createServer((request, response) => {
  const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
  if (/^\/(data|img|downloads)\//.test(pathname)) serveContent(request, response, pathname);
  else proxy(request, response);
}).listen(PORT, "127.0.0.1", () => console.log(`preview: http://127.0.0.1:${PORT} (web server on ${UPSTREAM})`));
