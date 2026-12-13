#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import dns from "node:dns";
import net from "node:net";

if (typeof dns.setDefaultResultOrder === "function") {
  dns.setDefaultResultOrder("ipv4first");
}
if (typeof net.setDefaultAutoSelectFamilyAttemptTimeout === "function") {
  const current =
    typeof net.getDefaultAutoSelectFamilyAttemptTimeout === "function"
      ? net.getDefaultAutoSelectFamilyAttemptTimeout()
      : 250;
  if (current < 5000) net.setDefaultAutoSelectFamilyAttemptTimeout(5000);
}

export const VERSION = "1.0.0";
export const DEFAULT_ENDPOINT = "https://arb.monis.dpdns.org/mcp";
export const DEFAULT_TIMEOUT_MS = 20000;

function isNotificationMessage(message) {
  if (!message || typeof message !== "object" || Array.isArray(message)) return false;
  const hasId =
    Object.prototype.hasOwnProperty.call(message, "id") &&
    message.id !== undefined &&
    message.id !== null;
  if (typeof message.method === "string" && message.method.startsWith("notifications/")) return true;
  return !hasId && typeof message.method === "string";
}

function jsonRpcError(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: "2.0", id: id === undefined ? null : id, error };
}

function parseSsePayloads(rawText) {
  const payloads = [];
  const blocks = rawText.split(/\r?\n\r?\n/);
  for (const block of blocks) {
    const dataLines = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (!dataLines.length) continue;
    const joined = dataLines.join("\n").trim();
    if (!joined || joined === "[DONE]") continue;
    payloads.push(JSON.parse(joined));
  }
  return payloads;
}

export async function forwardJsonRpc(message, options = {}) {
  const endpoint = String(options.endpoint || DEFAULT_ENDPOINT).trim() || DEFAULT_ENDPOINT;
  const proKey = String(options.proKey || "").trim();
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  const maxTransientRetries = Number.isInteger(options.maxTransientRetries)
    ? options.maxTransientRetries
    : 3;
  const isBatch = Array.isArray(message);
  const singleNotification = !isBatch && isNotificationMessage(message);
  const expectsResponse = isBatch
    ? message.some((item) => !isNotificationMessage(item))
    : !singleNotification;

  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "user-agent": `crossarb-mcp/${VERSION}`
  };
  if (proKey) {
    headers.authorization = `Bearer ${proKey}`;
  }
  if (options.protocolVersion) {
    headers["mcp-protocol-version"] = String(options.protocolVersion);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(message),
      signal: controller.signal
    });
  } catch (err) {
    clearTimeout(timer);
    if (maxTransientRetries > 0 && err?.name !== "AbortError") {
      const attempt = Number.isInteger(options._retryAttempt) ? options._retryAttempt : 0;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      return forwardJsonRpc(message, {
        ...options,
        maxTransientRetries: maxTransientRetries - 1,
        _retryAttempt: attempt + 1
      });
    }
    if (!expectsResponse) return [];
    const reason =
      err && err.name === "AbortError"
        ? `Upstream MCP timeout after ${timeoutMs}ms`
        : String(err?.message || err);
    return [jsonRpcError(isBatch ? null : message?.id, -32000, `Upstream request failed: ${reason}`)];
  }

  let text;
  try {
    text = await response.text();
  } catch (err) {
    clearTimeout(timer);
    if (!expectsResponse) return [];
    return [
      jsonRpcError(
        isBatch ? null : message?.id,
        -32000,
        `Failed reading upstream response: ${String(err?.message || err)}`
      )
    ];
  }
  clearTimeout(timer);

  if (response.status === 202 || response.status === 204 || !text.trim()) {
    return [];
  }

  const contentType = (response.headers && response.headers.get("content-type")) || "";
  if (contentType.includes("text/event-stream")) {
    try {
      const events = parseSsePayloads(text);
      return expectsResponse ? events : [];
    } catch (err) {
      if (!expectsResponse) return [];
      return [
        jsonRpcError(
          isBatch ? null : message?.id,
          -32000,
          `Invalid SSE payload from upstream: ${String(err?.message || err)}`
        )
      ];
    }
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    if (!expectsResponse) return [];
    const snippet = text.trim().slice(0, 200);
    return [
      jsonRpcError(
        isBatch ? null : message?.id,
        -32000,
        `Upstream HTTP ${response.status} non-JSON response`,
        { status: response.status, body: snippet }
      )
    ];
  }

  if (!expectsResponse) return [];

  if (
    maxTransientRetries > 0 &&
    parsed &&
    !Array.isArray(parsed) &&
    parsed.error?.code === -32603 &&
    /temporarily unavailable/i.test(String(parsed.error?.message || ""))
  ) {
    const attempt = Number.isInteger(options._retryAttempt) ? options._retryAttempt : 0;
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    return forwardJsonRpc(message, {
      ...options,
      maxTransientRetries: maxTransientRetries - 1,
      _retryAttempt: attempt + 1
    });
  }

  if (!response.ok && (!parsed || typeof parsed !== "object" || (!parsed.error && !Array.isArray(parsed)))) {
    return [
      jsonRpcError(isBatch ? null : message?.id, -32000, `Upstream HTTP ${response.status}`, {
        status: response.status,
        body: parsed
      })
    ];
  }

  return [parsed];
}

export function startStdioBridge(options = {}) {
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;
  const endpoint = String(options.endpoint || DEFAULT_ENDPOINT).trim() || DEFAULT_ENDPOINT;
  const proKey = String(options.proKey || "").trim();
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS;

  let buffer = "";
  let protocolVersion = null;
  let ended = false;
  let inFlight = 0;
  let queue = Promise.resolve();
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = resolve;
  });

  function maybeFinish() {
    if (ended && inFlight === 0) resolveDone();
  }

  function emit(payload) {
    if (payload === null || payload === undefined) return;
    output.write(`${JSON.stringify(payload)}\n`);
  }

  function handleLine(rawLine) {
    const line = rawLine.replace(/\r$/, "").trim();
    if (!line) return;

    let message;
    try {
      message = JSON.parse(line);
    } catch {
      emit(jsonRpcError(null, -32700, "Parse error"));
      return;
    }

    if (message && !Array.isArray(message) && message.method === "initialize" && message.params?.protocolVersion) {
      protocolVersion = String(message.params.protocolVersion);
    }

    inFlight += 1;
    queue = queue
      .then(() => forwardJsonRpc(message, { endpoint, proKey, fetchImpl, timeoutMs, protocolVersion }))
      .then((responses) => {
        for (const item of responses) {
          if (item && !Array.isArray(item) && item.result?.protocolVersion) {
            protocolVersion = String(item.result.protocolVersion);
          }
          emit(item);
        }
      })
      .catch((err) => {
        if (message && !Array.isArray(message) && !isNotificationMessage(message)) {
          emit(jsonRpcError(message.id, -32603, `Internal bridge error: ${String(err?.message || err)}`));
        }
      })
      .finally(() => {
        inFlight -= 1;
        maybeFinish();
      });
  }

  input.setEncoding("utf8");
  input.on("data", (chunk) => {
    buffer += chunk;
    let nlIndex;
    while ((nlIndex = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nlIndex);
      buffer = buffer.slice(nlIndex + 1);
      handleLine(line);
    }
  });

  input.on("end", () => {
    if (buffer.trim()) {
      handleLine(buffer);
      buffer = "";
    }
    ended = true;
    maybeFinish();
  });

  input.on("error", () => {
    ended = true;
    maybeFinish();
  });

  input.resume();
  return { done };
}

export function parseCliArgs(argv = [], env = process.env) {
  const opts = {
    help: false,
    version: false,
    stdio: false,
    spreads: false,
    json: false,
    proKey: String(env?.CROSSARB_PRO_KEY || "").trim(),
    proKeyExplicit: false,
    endpoint: String(env?.CROSSARB_MCP_URL || DEFAULT_ENDPOINT).trim() || DEFAULT_ENDPOINT,
    limit: undefined,
    tab: undefined,
    query: undefined,
    category: undefined
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--version" || arg === "-v") {
      opts.version = true;
    } else if (arg === "--stdio") {
      opts.stdio = true;
    } else if (arg === "--spreads") {
      opts.spreads = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--pro-key" || arg.startsWith("--pro-key=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      if (!val) throw new Error("--pro-key requires a CrossArb Pro key value (arb_...)");
      opts.proKey = val.trim();
      opts.proKeyExplicit = true;
    } else if (arg === "--endpoint" || arg.startsWith("--endpoint=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      if (!val) throw new Error("--endpoint requires a URL");
      opts.endpoint = val.trim();
    } else if (arg === "--limit" || arg.startsWith("--limit=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      const num = Number.parseInt(val, 10);
      if (!Number.isFinite(num) || num < 1) throw new Error("--limit must be a positive integer");
      opts.limit = num;
    } else if (arg === "--tab" || arg.startsWith("--tab=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      if (!["all", "arb", "divergence"].includes(val)) {
        throw new Error("--tab must be 'all', 'arb', or 'divergence'");
      }
      opts.tab = val;
    } else if (arg === "--search" || arg.startsWith("--search=") || arg === "--query" || arg.startsWith("--query=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      if (!val) throw new Error("--search requires a query string");
      opts.query = val;
      opts.spreads = true;
    } else if (arg === "--category" || arg.startsWith("--category=")) {
      const val = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[++i];
      if (!val) throw new Error("--category requires a category name");
      opts.category = val;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

export function formatHelp() {
  return [
    `crossarb-mcp v${VERSION} — MCP stdio bridge & CLI for CrossArb (Polymarket vs Kalshi Arb Scanner)`,
    "",
    "Usage:",
    "  crossarb-mcp                         Start MCP stdio server (Claude Desktop, Cursor, Windsurf, Codex)",
    "  crossarb-mcp --spreads [options]     Fetch live matched Polymarket vs Kalshi spreads & arbs",
    "  crossarb-mcp --search <query>        Search matched markets across Polymarket & Kalshi",
    "",
    "Options:",
    "  --spreads                Fetch live cross-venue opportunities and print them",
    "  --search <query>         Keyword search across matched markets (e.g. Fed, Rubio, NBA)",
    "  --tab <all|arb|divergence> Filter view (default: all)",
    "  --pro-key <key>          CrossArb Pro key arb_... (or set CROSSARB_PRO_KEY env var)",
    "  --category <name>        Pro filter: macro, politics, sports, crypto",
    "  --limit <n>              Max rows (free: 1-10, pro: 1-100)",
    "  --json                   Output raw JSON payload in CLI mode",
    "  --stdio                  Force MCP stdio bridge mode",
    `  --endpoint <url>         Override MCP endpoint (default: ${DEFAULT_ENDPOINT})`,
    "  -v, --version            Print version",
    "  -h, --help               Show this help message",
    "",
    "Docs & Pro passes ($7/7d, $19/30d USDC): https://arb.monis.dpdns.org"
  ].join("\n");
}

export function formatSpreadsText(payload) {
  const lines = [];
  const tier = payload?.tier || "free";
  const stats = payload?.stats || {};
  const opps = Array.isArray(payload?.opportunities) ? payload.opportunities : [];
  lines.push(
    `CrossArb (${String(tier).toUpperCase()}) — ${opps.length} shown | ${stats.matchedPairs ?? 0} matched | ${stats.netArbs ?? 0} net arbs | ${stats.pureArbs ?? 0} pure arbs | ${stats.divergences ?? 0} divergences`
  );
  if (!opps.length) {
    lines.push("No matching cross-venue spreads right now.");
    return lines.join("\n");
  }
  for (const [idx, o] of opps.entries()) {
    lines.push(
      `${idx + 1}. [${o.opportunityType} · ${o.matchConfidence}%] ${o.title}`
    );
    lines.push(
      `   ${o.directionLabel} | cost=$${Number(o.bestCost).toFixed(3)} (fee $${Number(o.estimatedFee).toFixed(2)}) | gross=${Number(o.grossEdgePct).toFixed(2)}% net=${Number(o.netEdgePct).toFixed(2)}% midSpread=${Number(o.midSpreadPct).toFixed(2)}%`
    );
  }
  return lines.join("\n");
}

export async function fetchSpreadsCli(opts, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const usePro = Boolean(opts.proKey);
  let toolName = "get_cross_venue_arbs";
  const args = {};
  if (usePro) {
    toolName = "get_pro_cross_venue_arbs";
    if (opts.limit !== undefined) args.limit = opts.limit;
    if (opts.tab) args.type = opts.tab;
    if (opts.query) args.query = opts.query;
    if (opts.category) args.category = opts.category;
  } else if (opts.query) {
    toolName = "search_matched_markets";
    args.query = opts.query;
    if (opts.limit !== undefined) args.limit = opts.limit;
  } else {
    if (opts.limit !== undefined) args.limit = opts.limit;
    if (opts.tab) args.tab = opts.tab;
  }

  const [rpcResponse] = await forwardJsonRpc(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: toolName, arguments: args }
    },
    { endpoint: opts.endpoint, proKey: opts.proKey, fetchImpl, timeoutMs }
  );

  if (!rpcResponse) throw new Error("Empty response from CrossArb MCP server");
  if (rpcResponse.error) throw new Error(rpcResponse.error.message || `MCP error ${rpcResponse.error.code}`);
  const result = rpcResponse.result || {};
  let payload = result.structuredContent;
  if (!payload && Array.isArray(result.content) && result.content[0]?.text) {
    try {
      payload = JSON.parse(result.content[0].text);
    } catch {
      payload = { text: result.content[0].text };
    }
  }
  if (result.isError) {
    throw new Error(String(payload?.error || result.content?.[0]?.text || "CrossArb tool call failed"));
  }
  return payload;
}

export async function runCli(argv = process.argv.slice(2), io = {}) {
  const input = io.input || process.stdin;
  const output = io.output || process.stdout;
  const errorOutput = io.errorOutput || process.stderr;
  const env = io.env || process.env;
  const fetchImpl = io.fetchImpl || globalThis.fetch;

  let opts;
  try {
    opts = parseCliArgs(argv, env);
  } catch (err) {
    errorOutput.write(`Error: ${err.message}\nRun "crossarb-mcp --help" for usage.\n`);
    return 2;
  }

  if (opts.help) {
    output.write(`${formatHelp()}\n`);
    return 0;
  }
  if (opts.version) {
    output.write(`${VERSION}\n`);
    return 0;
  }

  const runSpreadsMode = opts.spreads || (!opts.stdio && opts.proKeyExplicit && Boolean(input.isTTY));
  if (runSpreadsMode) {
    try {
      const payload = await fetchSpreadsCli(opts, { fetchImpl });
      if (opts.json) output.write(`${JSON.stringify(payload, null, 2)}\n`);
      else output.write(`${formatSpreadsText(payload)}\n`);
      return 0;
    } catch (err) {
      errorOutput.write(`Error: ${err.message}\n`);
      return 1;
    }
  }

  const bridge = startStdioBridge({
    input,
    output,
    endpoint: opts.endpoint,
    proKey: opts.proKey,
    fetchImpl
  });
  await bridge.done;
  return 0;
}

const __isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
  }
})();
if (__isMain) {
  const code = await runCli(process.argv.slice(2));
  if (code !== 0) process.exitCode = code;
}
