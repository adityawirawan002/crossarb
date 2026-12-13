#!/usr/bin/env node
/**
 * Local Node preview server wrapping dist/worker.mjs (zero dependencies).
 */
import http from "node:http";
import worker from "../dist/worker.mjs";

const port = Number(process.env.PORT || 8791);
const env = {
  PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL || `http://127.0.0.1:${port}`,
  SIGNING_SECRET: process.env.SIGNING_SECRET || "local-dev-secret-crossarb",
  SNAPSHOT_TTL_SECONDS: process.env.SNAPSHOT_TTL_SECONDS || "45"
};

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const url = `http://127.0.0.1:${port}${req.url || "/"}`;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
  }
  const request = new Request(url, {
    method: req.method || "GET",
    headers,
    body: ["GET", "HEAD"].includes(req.method || "GET") ? undefined : body
  });
  const response = await worker.fetch(request, env, {});
  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  const buf = Buffer.from(await response.arrayBuffer());
  res.end(buf);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`CrossArb preview listening on http://127.0.0.1:${port}`);
});
