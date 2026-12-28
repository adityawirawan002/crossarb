/**
 * CrossArb — Polymarket vs Kalshi (+ Limitless Base) Cross-Platform Arbitrage & Spread Scanner
 * Zero-runtime-dependency Cloudflare Worker.
 *
 * Data: 100% public read-only Polymarket Gamma, Kalshi Trade API v2, and Limitless Exchange APIs.
 * Billing: self-verifying on-chain USDC passes (Base + Solana: $7/7d, $19/30d).
 * Auth: stateless HMAC-SHA256 bearer keys (arb_...).
 *
 * This file is inlined by scripts/build.mjs. The only build marker is the
 * PAGE_HTML assignment below.
 */

const VERSION = "1.0.0";
const SERVICE = "crossarb";
const BASE_URL = "https://arb.monis.dpdns.org";
const USER_AGENT = `CrossArb/1.0 (+${BASE_URL})`;

const POLY_MARKETS_URL = "https://gamma-api.polymarket.com/markets";
const POLY_SEARCH_URL = "https://gamma-api.polymarket.com/public-search";
const KALSHI_BASE_URL = "https://api.elections.kalshi.com/trade-api/v2";
const LIMITLESS_ACTIVE_URL = "https://api.limitless.exchange/markets/active";

const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const PAY_BASE = "0x9FEBfE0faE405d8A150E4734bf65B02565B28D3C";
const USDC_SOL = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const PAY_SOL = "AWLoj1kvKdq5BGWVa4BVhUyyp7RUpwYDBS6sfUdHa8DA";

const X402_FACILITATOR_URL = "https://facilitator.payai.network";
const X402_FALLBACK_FEE_PAYER = "CjNFTjvBhbJJd2B5ePPMHRLx1ELZpa8dwQgGL727eKww";
const X402_BASE_NETWORK_V2 = "eip155:8453";
const X402_BASE_NETWORK_V1 = "base";
const X402_SOL_NETWORK_V2 = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const X402_SOL_NETWORK_V1 = "solana";
const X402_BASE_ASSET_EXTRA = Object.freeze({ name: "USD Coin", version: "2" });
const X402_MAX_TIMEOUT_SECONDS = 120;
const X402_FEE_PAYER_TTL_MS = 5 * 60 * 1000;
const X402_PRICE_ATOMIC = "10000";
const X402_PRICE_USD = 0.01;
const X402_RESOURCE_PATH = "/api/x402/arbs";
const X402_REPLAY_TTL_SECONDS = 7 * 24 * 60 * 60;
const X402_PRODUCT_DESCRIPTION =
  "CrossArb Pro cross-venue arbitrage dataset: up to 100 matched Polymarket × Kalshi × Limitless pairs with exact Dutch-book cost, Kalshi taker fee math, APR and divergences.";

const BASE_RPCS = [
  "https://base.publicnode.com",
  "https://mainnet.base.org",
  "https://base.llamarpc.com"
];
const SOL_RPCS = [
  "https://api.mainnet-beta.solana.com",
  "https://solana-rpc.publicnode.com",
  "https://solana.api.pocket.network"
];

const TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const USDC_DECIMALS = 6;
const MIN_PASS_RAW = 7_000_000n; // 7 USDC
const PRO_RAW = 19_000_000n; // 19 USDC
const PASS_DAYS = 7;
const PRO_DAYS = 30;
const TX_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
const KEY_PREFIX = "arb_";
const CHECKOUT_TTL_SECONDS = 1800; // 30 minutes
const BASE_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BASE_TX_RE = /^0x[0-9a-fA-F]{64}$/;
const SOLANA_TX_RE = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;

const PLANS = [
  {
    id: "pass7",
    name: "7-Day Pass",
    priceUsd: 7,
    days: PASS_DAYS,
    raw: "7000000",
    blurb: "Full 100-pair feed, CSV export, Pro MCP & push alerts for 7 days."
  },
  {
    id: "pro30",
    name: "Pro 30",
    priceUsd: 19,
    days: PRO_DAYS,
    raw: "19000000",
    blurb: "30 days of unlimited cross-venue arbs, divergences & Discord/TG alerts."
  }
];

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
  "access-control-allow-headers": "content-type,authorization,mcp-protocol-version,PAYMENT-SIGNATURE,X-PAYMENT",
  "access-control-expose-headers": "PAYMENT-REQUIRED,PAYMENT-RESPONSE,X-PAYMENT-RESPONSE",
  "access-control-max-age": "86400"
};

const HTML_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "public, max-age=60",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "content-security-policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com; img-src 'self' data:; connect-src 'self' https://cloudflareinsights.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
};

const OG_SVG_HEADERS = {
  "content-type": "image/svg+xml; charset=utf-8",
  "cache-control": "public, max-age=300",
  "content-security-policy": "default-src 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "cross-origin-opener-policy": "same-origin"
};

const RSS_FEED_HEADERS = {
  "content-type": "application/rss+xml; charset=utf-8",
  "cache-control": "public, max-age=120, s-maxage=120",
  "access-control-allow-origin": "*",
  "x-content-type-options": "nosniff"
};

const JSON_FEED_HEADERS = {
  "content-type": "application/feed+json; charset=utf-8",
  "cache-control": "public, max-age=120, s-maxage=120",
  "access-control-allow-origin": "*",
  "x-content-type-options": "nosniff"
};

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function toNum(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function parseList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseDateTs(value) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return null;
    return value > 1e12 ? Math.floor(value / 1000) : Math.floor(value);
  }
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function formatUsd(n) {
  const num = Number(n || 0);
  if (num >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `$${(num / 1_000).toFixed(1)}K`;
  return `$${num.toFixed(0)}`;
}

function formatUsdcRaw(raw) {
  return (Number(raw) / 10 ** USDC_DECIMALS).toFixed(2);
}

function formatExactUsdc(micros) {
  const n = BigInt(micros);
  const sign = n < 0n ? "-" : "";
  const abs = n < 0n ? -n : n;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, "0");
  return `${sign}${whole}.${frac}`;
}

function randomHex(byteLen) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomMicroSuffix() {
  const buf = new Uint32Array(1);
  const range = 9999;
  const maxUnbiased = Math.floor(0x100000000 / range) * range;
  let v;
  do {
    crypto.getRandomValues(buf);
    v = buf[0];
  } while (v >= maxUnbiased);
  return (v % range) + 1;
}

function b64urlEncode(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < arr.length; i += 1) binary += String.fromCharCode(arr[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64urlDecode(text) {
  const pad = text.length % 4 ? "=".repeat(4 - (text.length % 4)) : "";
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function timingSafeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hmacSha256(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return new Uint8Array(signature);
}

async function hmacVerify(secret, message, signatureBytes) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  return await crypto.subtle.verify(
    "HMAC",
    key,
    signatureBytes,
    new TextEncoder().encode(message)
  );
}

function getCheckoutSecret(env) {
  return String(env?.PRO_HMAC_SECRET || env?.SIGNING_SECRET || "").trim();
}

function getSigningSecret(env) {
  return String(env?.SIGNING_SECRET || env?.PRO_HMAC_SECRET || "").trim();
}

async function sha256Hex(message) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(message)));
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/* ------------------------------------------------------------------ */
/* Storage abstraction (CROSSARB_KV with in-memory Map fallback)       */
/* ------------------------------------------------------------------ */

const memoryStore = new Map();
const SNAPSHOT_CACHE_KEY = "snapshot:latest:v1";
const SNAPSHOT_KV_TTL_SECONDS = 900;
const SNAPSHOT_STALE_MAX_MS = 15 * 60 * 1000;
const SNAPSHOT_KV_WRITE_MIN_MS = 60 * 1000;
let snapshotCache = { at: 0, data: null, promise: null, lastKvWriteAt: 0 };
const x402ReplayStore = new Map();
let x402FeePayerCache = { value: null, expiresAt: 0 };

export function __resetMemoryStore() {
  memoryStore.clear();
  x402ReplayStore.clear();
}

export function resetX402FeePayerCache() {
  x402FeePayerCache = { value: null, expiresAt: 0 };
}

export function __resetSnapshotCache() {
  snapshotCache = { at: 0, data: null, promise: null, lastKvWriteAt: 0 };
}

function isKvBound(env) {
  const kv = env?.CROSSARB_KV;
  return Boolean(kv && typeof kv.get === "function" && typeof kv.put === "function");
}

function storageMode(env) {
  return isKvBound(env) ? "kv" : "memory";
}

function memGet(key) {
  const entry = memoryStore.get(key);
  if (!entry) return null;
  if (entry.exp !== null && Date.now() >= entry.exp) {
    memoryStore.delete(key);
    return null;
  }
  return entry.value;
}

function memPut(key, value, expirationTtl) {
  const exp =
    Number.isFinite(expirationTtl) && expirationTtl > 0
      ? Date.now() + expirationTtl * 1000
      : null;
  memoryStore.set(key, { value: String(value), exp });
}

async function kvGet(env, key) {
  if (isKvBound(env)) {
    return await env.CROSSARB_KV.get(key);
  }
  return memGet(key);
}

async function kvPut(env, key, value, options = {}) {
  const serialized = typeof value === "string" ? value : JSON.stringify(value);
  const ttl =
    Number.isFinite(options.expirationTtl) && options.expirationTtl > 0
      ? Math.max(60, Math.floor(options.expirationTtl))
      : undefined;
  if (isKvBound(env)) {
    await env.CROSSARB_KV.put(key, serialized, ttl ? { expirationTtl: ttl } : undefined);
    return;
  }
  memPut(key, serialized, ttl);
}

async function kvDelete(env, key) {
  if (isKvBound(env)) {
    if (typeof env.CROSSARB_KV.delete === "function") {
      await env.CROSSARB_KV.delete(key);
    }
    return;
  }
  memoryStore.delete(key);
}

async function kvListKeys(env, prefix) {
  if (isKvBound(env)) {
    if (typeof env.CROSSARB_KV.list !== "function") return [];
    const names = [];
    let cursor;
    for (let page = 0; page < 20; page += 1) {
      const res = await env.CROSSARB_KV.list(cursor ? { prefix, cursor } : { prefix });
      const keys = Array.isArray(res?.keys) ? res.keys : [];
      for (const item of keys) {
        if (item?.name) names.push(item.name);
      }
      if (res?.list_complete || !res?.cursor) break;
      cursor = res.cursor;
    }
    return names;
  }
  const nowMs = Date.now();
  const names = [];
  for (const [k, entry] of memoryStore.entries()) {
    if (entry.exp !== null && nowMs >= entry.exp) {
      memoryStore.delete(k);
      continue;
    }
    if (k.startsWith(prefix)) names.push(k);
  }
  return names;
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...CORS,
      ...extraHeaders
    }
  });
}

function textResponse(body, contentType, status = 200, extraHeaders = {}) {
  return new Response(body, {
    status,
    headers: {
      "content-type": `${contentType}; charset=utf-8`,
      "cache-control": "public, max-age=300",
      ...CORS,
      ...extraHeaders
    }
  });
}

function errorResponse(status, code, message, details) {
  const error = { code, message };
  if (details !== undefined) error.details = details;
  return jsonResponse({ ok: false, error }, status);
}

async function readJson(request) {
  const text = await request.text();
  if (!text || !text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.status = 400;
    error.code = "invalid_json";
    throw error;
  }
}

async function fetchJson(url, options = {}) {
  const { method = "GET", body, headers = {}, timeout = 8500 } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await globalThis.fetch(url, {
      method,
      body,
      headers: {
        accept: "application/json",
        "user-agent": USER_AGENT,
        ...headers
      },
      signal: controller.signal
    });
    if (!response.ok) {
      let detail = "";
      try {
        detail = (await response.text()).slice(0, 180);
      } catch {
        /* ignore */
      }
      throw new Error(`upstream ${response.status}${detail ? `: ${detail}` : ""}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function rpcRaw(url, method, params, fetchImpl = globalThis.fetch) {
  return fetchJson(url, {
    fetchImpl,
    method: "POST",
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    headers: { "content-type": "application/json" },
    timeout: 8000
  });
}

async function rpcFirst(urls, method, params, fetchImpl = globalThis.fetch) {
  let lastError = null;
  let sawNull = false;
  for (const url of urls) {
    try {
      const body = await rpcRaw(url, method, params, fetchImpl);
      if (body?.error) {
        lastError = new Error(body.error.message || "RPC error");
        continue;
      }
      if (body?.result !== undefined && body.result !== null) return body.result;
      if (body?.result === null) sawNull = true;
    } catch (error) {
      lastError = error;
    }
  }
  if (sawNull) return null;
  throw lastError || new Error("All RPC endpoints failed");
}

/* ------------------------------------------------------------------ */
/* HMAC API keys (arb_...)                                             */
/* ------------------------------------------------------------------ */

export async function signKey(payload, secret) {
  if (!secret) throw new Error("SIGNING_SECRET is required");
  const payloadB64 = b64urlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await hmacSha256(secret, payloadB64);
  return `${KEY_PREFIX}${payloadB64}.${b64urlEncode(signature)}`;
}

export async function verifyKey(token, secret, now = nowSec()) {
  if (!token || typeof token !== "string" || !token.startsWith(KEY_PREFIX)) {
    return { ok: false, reason: "malformed" };
  }
  if (!secret) return { ok: false, reason: "server_not_configured" };
  const parts = token.slice(KEY_PREFIX.length).split(".");
  if (parts.length !== 2) return { ok: false, reason: "malformed" };
  const [payloadB64, signatureB64] = parts;
  let signature;
  try {
    signature = b64urlDecode(signatureB64);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const expected = await hmacSha256(secret, payloadB64);
  if (!timingSafeEqual(signature, expected)) return { ok: false, reason: "bad_signature" };
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(b64urlDecode(payloadB64)));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (payload.v !== 1 || !["pro", "pass"].includes(payload.t)) {
    return { ok: false, reason: "malformed" };
  }
  if (!Number.isFinite(payload.exp) || payload.exp <= now) {
    return { ok: false, reason: "expired", payload };
  }
  return { ok: true, payload };
}

export async function signCheckoutToken(payload, secret) {
  if (!secret) throw new Error("PRO_HMAC_SECRET or SIGNING_SECRET is required");
  const payloadB64 = b64urlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await hmacSha256(secret, payloadB64);
  return `${payloadB64}.${b64urlEncode(signature)}`;
}

export async function verifyCheckoutToken(token, secret, now = nowSec()) {
  if (!token || typeof token !== "string") {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Invalid checkout token."
    };
  }
  if (!secret) {
    return {
      ok: false,
      status: 503,
      code: "signing_secret_missing",
      message: "Checkout verification is not configured."
    };
  }
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Malformed checkout token."
    };
  }
  const [payloadB64, sigB64] = parts;
  let signature;
  try {
    signature = b64urlDecode(sigB64);
  } catch {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Malformed checkout token signature."
    };
  }
  const validSig = await hmacVerify(secret, payloadB64, signature);
  if (!validSig) {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Checkout token signature is invalid."
    };
  }
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(b64urlDecode(payloadB64)));
  } catch {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Malformed checkout token payload."
    };
  }
  if (!payload || typeof payload !== "object" || payload.v !== 1) {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Unsupported checkout token version."
    };
  }
  const planObj = PLANS.find((p) => p.id === payload.plan);
  if (
    typeof payload.id !== "string" ||
    !payload.id.startsWith("pi_") ||
    !["base", "solana"].includes(payload.chain) ||
    !planObj ||
    !Number.isSafeInteger(payload.exactAmountMicros) ||
    !Number.isFinite(payload.iat) ||
    !Number.isFinite(payload.exp) ||
    payload.exp <= payload.iat
  ) {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Invalid checkout token fields."
    };
  }
  const baseMicros = Number(planObj.raw);
  if (payload.exactAmountMicros < baseMicros + 1 || payload.exactAmountMicros > baseMicros + 9999) {
    return {
      ok: false,
      status: 403,
      code: "invalid_checkout_token",
      message: "Checkout amount is out of range."
    };
  }
  if (payload.payerAddress !== null && payload.payerAddress !== undefined) {
    if (typeof payload.payerAddress !== "string") {
      return {
        ok: false,
        status: 403,
        code: "invalid_checkout_token",
        message: "Invalid checkout payerAddress."
      };
    }
    const validPayer =
      payload.chain === "base"
        ? BASE_ADDRESS_RE.test(payload.payerAddress) &&
          payload.payerAddress === payload.payerAddress.toLowerCase()
        : SOLANA_ADDRESS_RE.test(payload.payerAddress);
    if (!validPayer) {
      return {
        ok: false,
        status: 403,
        code: "invalid_checkout_token",
        message: "Invalid checkout payerAddress format."
      };
    }
  }
  if (now > payload.exp) {
    return {
      ok: false,
      status: 410,
      code: "intent_expired",
      message: "This checkout intent has expired. Generate a fresh checkout amount before paying."
    };
  }
  return { ok: true, payload, plan: planObj };
}

async function authenticate(request, env) {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(arb_[A-Za-z0-9_\-.]+)$/i);
  if (!match) {
    return {
      ok: false,
      status: 401,
      code: "missing_key",
      message: "Provide a CrossArb Pro key as Authorization: Bearer arb_..."
    };
  }
  const signingSecret = getSigningSecret(env);
  if (!signingSecret) {
    return {
      ok: false,
      status: 503,
      code: "signing_secret_missing",
      message: "Pro auth is not configured on this deployment."
    };
  }
  const verified = await verifyKey(match[1], signingSecret);
  if (!verified.ok) {
    return {
      ok: false,
      status: 401,
      code: verified.reason === "expired" ? "key_expired" : "invalid_key",
      message:
        verified.reason === "expired"
          ? "This CrossArb key has expired. Activate a new pass."
          : "This CrossArb key is invalid or has been tampered with."
    };
  }
  return { ok: true, key: match[1], payload: verified.payload };
}

/* ------------------------------------------------------------------ */
/* Exact Arbitrage, Fee & Divergence Math                              */
/* ------------------------------------------------------------------ */

/**
 * Kalshi standard taker fee schedule per contract:
 *   ceil_cent(0.07 * P * (1 - P))
 * Rounded up to the nearest $0.01 per contract when 0 < P < 1.
 */
export function kalshiTakerFee(price) {
  const p = Number(price);
  if (!Number.isFinite(p) || p <= 0 || p >= 1) return 0;
  const raw = 0.07 * p * (1 - p);
  return Math.ceil(raw * 100 - 1e-9) / 100;
}

export function computeOpportunity(poly, kalshi, matchInfo, now = nowSec()) {
  const polyYesAsk = round4(poly.yesAsk);
  const polyYesBid = round4(poly.yesBid);
  const polyNoAsk = round4(poly.noAsk);
  const polyMid = round4(poly.yesMid);

  const kalshiYesAsk = round4(kalshi.yesAsk);
  const kalshiYesBid = round4(kalshi.yesBid);
  const kalshiNoAsk = round4(kalshi.noAsk);
  const kalshiMid = round4(kalshi.yesMid);

  // Strategy A: Buy Poly YES + Buy Kalshi NO
  const costA = round4(polyYesAsk + kalshiNoAsk);
  const feeA = round4(kalshiTakerFee(kalshiNoAsk));
  const netCostA = round4(costA + feeA);

  // Strategy B: Buy Kalshi YES + Buy Poly NO
  const costB = round4(kalshiYesAsk + polyNoAsk);
  const feeB = round4(kalshiTakerFee(kalshiYesAsk));
  const netCostB = round4(costB + feeB);

  const useA = costA <= costB;
  const bestSide = useA ? "POLY_YES_KALSHI_NO" : "KALSHI_YES_POLY_NO";
  const directionLabel = useA
    ? "Buy Poly YES + Kalshi NO"
    : "Buy Kalshi YES + Poly NO";
  const polyLegPrice = useA ? polyYesAsk : polyNoAsk;
  const polyLegOutcome = useA ? "YES" : "NO";
  const kalshiLegPrice = useA ? kalshiNoAsk : kalshiYesAsk;
  const kalshiLegOutcome = useA ? "NO" : "YES";

  const bestCost = useA ? costA : costB;
  const estimatedFee = useA ? feeA : feeB;
  const netCost = useA ? netCostA : netCostB;

  const grossProfit = round4(1 - bestCost);
  const grossEdgePct = bestCost > 0 ? round2(((1 - bestCost) / bestCost) * 100) : 0;
  const netProfit = round4(1 - netCost);
  const netEdgePct = netCost > 0 ? round2(((1 - netCost) / netCost) * 100) : 0;

  const midSpreadPct = round2(Math.abs(polyMid - kalshiMid) * 100);
  const higherVenue = polyMid >= kalshiMid ? "polymarket" : "kalshi";

  const endCandidates = [poly.endTs, kalshi.endTs].filter((ts) => Number.isFinite(ts) && ts > now);
  const minEndTs = endCandidates.length ? Math.min(...endCandidates) : null;
  const daysToClose = minEndTs ? Math.max(1, round2((minEndTs - now) / 86400)) : null;

  const annualizedApr =
    daysToClose && grossEdgePct > -100
      ? round2(grossEdgePct * (365 / daysToClose))
      : null;
  const netAnnualizedApr =
    daysToClose && netEdgePct > -100
      ? round2(netEdgePct * (365 / daysToClose))
      : null;

  const isPureArb = bestCost < 1.0;
  const isNetArb = netCost < 1.0;
  const isDivergence = midSpreadPct >= 2.0;

  let opportunityType = "TRACKED";
  if (isNetArb) opportunityType = "ARB_NET";
  else if (isPureArb) opportunityType = "ARB_GROSS";
  else if (isDivergence) opportunityType = "DIVERGENCE";

  const tags = [];
  if (isPureArb) tags.push("ARB");
  if (isNetArb) tags.push("NET_POSITIVE");
  else if (isPureArb) tags.push("FEE_SENSITIVE");
  if (isDivergence) tags.push("DIVERGENCE");
  if (!tags.length) tags.push("TRACKED");

  const combinedVolumeUsd = round2(toNum(poly.volumeUsd) + toNum(kalshi.volumeUsd));

  return {
    id: `${poly.id}::${kalshi.id}`,
    title: poly.question || kalshi.question,
    category: poly.category !== "other" ? poly.category : kalshi.category,
    opportunityType,
    tags,
    isPureArb,
    isNetArb,
    isDivergence,
    direction: bestSide,
    directionLabel,
    polyLegOutcome,
    polyLegPrice,
    kalshiLegOutcome,
    kalshiLegPrice,
    costA,
    costB,
    bestCost,
    estimatedFee,
    netCost,
    grossProfit,
    grossEdgePct,
    netProfit,
    netEdgePct,
    midSpreadPct,
    higherVenue,
    daysToClose,
    annualizedApr,
    netAnnualizedApr,
    matchConfidence: matchInfo.matchConfidence,
    matchedBy: matchInfo.matchedBy,
    matchReason: matchInfo.reason,
    combinedVolumeUsd,
    resolutionRisk:
      "Polymarket settles via UMA Optimistic Oracle; Kalshi settles via CFTC rulebook. Verify identical resolution criteria before sizing.",
    polymarket: {
      id: poly.id,
      slug: poly.slug,
      question: poly.question,
      subTitle: poly.subTitle || "",
      yesBid: polyYesBid,
      yesAsk: polyYesAsk,
      noAsk: polyNoAsk,
      yesMid: polyMid,
      volume24hUsd: round2(toNum(poly.volumeUsd)),
      liquidityUsd: round2(toNum(poly.liquidityUsd)),
      endDate: poly.endDate || null,
      url: poly.url
    },
    kalshi: {
      ticker: kalshi.id,
      eventTicker: kalshi.eventTicker || "",
      seriesTicker: kalshi.seriesTicker || "",
      title: kalshi.question,
      subTitle: kalshi.subTitle || "",
      yesBid: kalshiYesBid,
      yesAsk: kalshiYesAsk,
      noBid: round4(kalshi.noBid),
      noAsk: kalshiNoAsk,
      yesMid: kalshiMid,
      volumeUsd: round2(toNum(kalshi.volumeUsd)),
      openInterestUsd: round2(toNum(kalshi.liquidityUsd)),
      closeTime: kalshi.endDate || null,
      url: kalshi.url
    }
  };
}

/* ------------------------------------------------------------------ */
/* Strict, Structured Cross-Venue Event & Outcome Matcher              */
/* ------------------------------------------------------------------ */

const MONTHS = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "before", "after", "between",
  "by", "do", "does", "during", "end", "for", "from", "get", "has", "have",
  "in", "into", "is", "it", "its", "more", "most", "next", "no", "not", "of",
  "on", "or", "out", "over", "per", "than", "that", "the", "their", "there",
  "this", "to", "under", "us", "usa", "united", "states", "what", "when",
  "where", "which", "who", "will", "win", "winner", "with", "would", "year",
  "yes", "market", "event", "price", "reach", "hit", "become", "named",
  "january", "february", "march", "april", "may", "june", "july", "august",
  "september", "october", "november", "december", "jan", "feb", "mar", "apr",
  "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec", "et", "utc", "am", "pm"
]);

const NBA_TEAMS = [
  ["atlanta_hawks", "ATL", ["atlanta hawks", "hawks", "atlanta"]],
  ["boston_celtics", "BOS", ["boston celtics", "celtics", "boston"]],
  ["brooklyn_nets", "BKN", ["brooklyn nets", "nets", "brooklyn"]],
  ["charlotte_hornets", "CHA", ["charlotte hornets", "hornets", "charlotte"]],
  ["chicago_bulls", "CHI", ["chicago bulls", "bulls", "chicago"]],
  ["cleveland_cavaliers", "CLE", ["cleveland cavaliers", "cavaliers", "cavs", "cleveland"]],
  ["dallas_mavericks", "DAL", ["dallas mavericks", "mavericks", "mavs", "dallas"]],
  ["denver_nuggets", "DEN", ["denver nuggets", "nuggets", "denver"]],
  ["detroit_pistons", "DET", ["detroit pistons", "pistons", "detroit"]],
  ["golden_state_warriors", "GSW", ["golden state warriors", "warriors", "golden state"]],
  ["houston_rockets", "HOU", ["houston rockets", "rockets", "houston"]],
  ["indiana_pacers", "IND", ["indiana pacers", "pacers", "indiana"]],
  ["los_angeles_clippers", "LAC", ["los angeles clippers", "la clippers", "clippers"]],
  ["los_angeles_lakers", "LAL", ["los angeles lakers", "la lakers", "lakers"]],
  ["memphis_grizzlies", "MEM", ["memphis grizzlies", "grizzlies", "memphis"]],
  ["miami_heat", "MIA", ["miami heat", "heat", "miami"]],
  ["milwaukee_bucks", "MIL", ["milwaukee bucks", "bucks", "milwaukee"]],
  ["minnesota_timberwolves", "MIN", ["minnesota timberwolves", "timberwolves", "wolves", "minnesota"]],
  ["new_orleans_pelicans", "NOP", ["new orleans pelicans", "pelicans", "new orleans"]],
  ["new_york_knicks", "NYK", ["new york knicks", "knicks", "new york"]],
  ["oklahoma_city_thunder", "OKC", ["oklahoma city thunder", "thunder", "oklahoma city"]],
  ["orlando_magic", "ORL", ["orlando magic", "magic", "orlando"]],
  ["philadelphia_76ers", "PHI", ["philadelphia 76ers", "76ers", "sixers", "philadelphia"]],
  ["phoenix_suns", "PHX", ["phoenix suns", "suns", "phoenix"]],
  ["portland_trail_blazers", "POR", ["portland trail blazers", "trail blazers", "blazers", "portland"]],
  ["sacramento_kings", "SAC", ["sacramento kings", "kings", "sacramento"]],
  ["san_antonio_spurs", "SAS", ["san antonio spurs", "spurs", "san antonio"]],
  ["toronto_raptors", "TOR", ["toronto raptors", "raptors", "toronto"]],
  ["utah_jazz", "UTA", ["utah jazz", "jazz", "utah"]],
  ["washington_wizards", "WAS", ["washington wizards", "wizards", "washington"]]
];

const NFL_TEAMS = [
  ["arizona_cardinals", "ARI", ["arizona cardinals", "cardinals", "arizona"]],
  ["atlanta_falcons", "ATL", ["atlanta falcons", "falcons", "atlanta"]],
  ["baltimore_ravens", "BAL", ["baltimore ravens", "ravens", "baltimore"]],
  ["buffalo_bills", "BUF", ["buffalo bills", "bills", "buffalo"]],
  ["carolina_panthers", "CAR", ["carolina panthers", "panthers", "carolina"]],
  ["chicago_bears", "CHI", ["chicago bears", "bears", "chicago"]],
  ["cincinnati_bengals", "CIN", ["cincinnati bengals", "bengals", "cincinnati"]],
  ["cleveland_browns", "CLE", ["cleveland browns", "browns", "cleveland"]],
  ["dallas_cowboys", "DAL", ["dallas cowboys", "cowboys", "dallas"]],
  ["denver_broncos", "DEN", ["denver broncos", "broncos", "denver"]],
  ["detroit_lions", "DET", ["detroit lions", "lions", "detroit"]],
  ["green_bay_packers", "GB", ["green bay packers", "packers", "green bay"]],
  ["houston_texans", "HOU", ["houston texans", "texans", "houston"]],
  ["indianapolis_colts", "IND", ["indianapolis colts", "colts", "indianapolis"]],
  ["jacksonville_jaguars", "JAC", ["jacksonville jaguars", "jaguars", "jacksonville", "jax"]],
  ["kansas_city_chiefs", "KC", ["kansas city chiefs", "chiefs", "kansas city"]],
  ["las_vegas_raiders", "LV", ["las vegas raiders", "raiders", "las vegas"]],
  ["los_angeles_chargers", "LAC", ["los angeles chargers", "la chargers", "chargers"]],
  ["los_angeles_rams", "LAR", ["los angeles rams", "la rams", "rams"]],
  ["miami_dolphins", "MIA", ["miami dolphins", "dolphins", "miami"]],
  ["minnesota_vikings", "MIN", ["minnesota vikings", "vikings", "minnesota"]],
  ["new_england_patriots", "NE", ["new england patriots", "patriots", "new england"]],
  ["new_orleans_saints", "NO", ["new orleans saints", "saints", "new orleans"]],
  ["new_york_giants", "NYG", ["new york giants", "ny giants", "giants"]],
  ["new_york_jets", "NYJ", ["new york jets", "ny jets", "jets"]],
  ["philadelphia_eagles", "PHI", ["philadelphia eagles", "eagles", "philadelphia"]],
  ["pittsburgh_steelers", "PIT", ["pittsburgh steelers", "steelers", "pittsburgh"]],
  ["san_francisco_49ers", "SF", ["san francisco 49ers", "49ers", "niners", "san francisco"]],
  ["seattle_seahawks", "SEA", ["seattle seahawks", "seahawks", "seattle"]],
  ["tampa_bay_buccaneers", "TB", ["tampa bay buccaneers", "buccaneers", "bucs", "tampa bay"]],
  ["tennessee_titans", "TEN", ["tennessee titans", "titans", "tennessee"]],
  ["washington_commanders", "WAS", ["washington commanders", "commanders", "washington"]]
];

function compileTeamTable(table) {
  const byCode = new Map();
  const matchers = [];
  for (const [slug, abbr, aliases] of table) {
    if (abbr) byCode.set(String(abbr).toUpperCase(), slug);
    for (const alias of aliases) {
      matchers.push({
        slug,
        len: alias.length,
        re: new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i")
      });
    }
  }
  // Longest aliases first so first match equals longest-alias match without scanning shorter aliases
  matchers.sort((a, b) => b.len - a.len);
  return { byCode, matchers };
}

const NBA_TEAM_INDEX = compileTeamTable(NBA_TEAMS);
const NFL_TEAM_INDEX = compileTeamTable(NFL_TEAMS);

const PERSON_ALIASES = new Map([
  ["aoc", "alexandria ocasio cortez"],
  ["alexandria ocasio cortez", "alexandria ocasio cortez"],
  ["jd vance", "jd vance"],
  ["james david vance", "jd vance"],
  ["jb pritzker", "jb pritzker"],
  ["jay robert pritzker", "jb pritzker"],
  ["donald trump jr", "donald trump jr"],
  ["don jr", "donald trump jr"],
  ["rfk jr", "robert kennedy jr"],
  ["robert f kennedy jr", "robert kennedy jr"],
  ["robert kennedy jr", "robert kennedy jr"],
  ["mtj", "marjorie taylor greene"],
  ["mtg", "marjorie taylor greene"],
  ["ron desantis", "ron desantis"],
  ["pete buttigieg", "pete buttigieg"]
]);

export function normalizePersonName(raw) {
  if (!raw) return "";
  let cleaned = String(raw)
    .toLowerCase()
    .replace(/\b(sen|rep|gov|mr|mrs|ms|dr|pres|president)\.\s*/g, "")
    .replace(/['’`]/g, "")
    .replace(/\./g, " ")
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || ["other", "yes", "no", "field", "anyone else", "none"].includes(cleaned)) {
    return "";
  }
  // Collapse leading initials like "j d vance" -> "jd vance", "j b pritzker" -> "jb pritzker"
  cleaned = cleaned.replace(/^([a-z])\s+([a-z])\s+([a-z]{2,})/, "$1$2 $3");
  if (PERSON_ALIASES.has(cleaned)) return PERSON_ALIASES.get(cleaned);
  const parts = cleaned.split(" ").filter(Boolean);
  // Drop single-letter middle initials like "john n kennedy" -> "john kennedy"
  if (parts.length >= 3) {
    const kept = [parts[0]];
    for (let i = 1; i < parts.length - 1; i += 1) {
      if (parts[i].length > 1) kept.push(parts[i]);
    }
    kept.push(parts[parts.length - 1]);
    cleaned = kept.join(" ");
  }
  if (PERSON_ALIASES.has(cleaned)) return PERSON_ALIASES.get(cleaned);
  return cleaned;
}

const RE_YEARS = /\b(20[2-9]\d)\b/g;
const RE_MONTHS = /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b/g;
const RE_NUMBERS = /(\$[\d,]+(?:\.\d+)?(?:[kmb]\b)?|\b\d+(?:\.\d+)?\s*%|\b\d+\+?\s*bps\b)/gi;
const RE_DIR_UP = /\b(above|over|greater|exceed|more than|increase|hike|higher|rise|reach above)\b/;
const RE_DIR_DOWN = /\b(below|under|less than|decrease|cut|lower|fall|drop|dip)\b/;
const RE_WORD_SCAN = /[A-Za-z0-9]+/g;
const RE_ALL_DIGITS = /^\d+$/;
const RE_ENTITY_CAP = /^[A-Z][a-z]{2,}/;
const RE_ENTITY_ACR = /^[A-Z]{2,5}$/;

function extractYears(text) {
  const years = new Set();
  const str = String(text || "");
  if (!str.includes("20")) return years;
  RE_YEARS.lastIndex = 0;
  let m;
  while ((m = RE_YEARS.exec(str)) !== null) {
    years.add(Number(m[1]));
  }
  return years;
}

function extractMonths(text, alreadyLower = false) {
  const months = new Set();
  const lower = alreadyLower ? text : String(text || "").toLowerCase();
  RE_MONTHS.lastIndex = 0;
  let m;
  while ((m = RE_MONTHS.exec(lower)) !== null) {
    const num = MONTHS[m[1]];
    if (num) months.add(num);
  }
  return months;
}

function extractNumbers(text, lowerOverride = null) {
  const nums = [];
  const str = String(text || "");
  const lower = lowerOverride !== null ? lowerOverride : str.toLowerCase();
  if (!str.includes("$") && !str.includes("%") && !lower.includes("bps")) return nums;
  // Capture dollar values like $100,000, $100k, $6000.00, percentages like 4.0%, bps like 25 bps
  RE_NUMBERS.lastIndex = 0;
  let m;
  while ((m = RE_NUMBERS.exec(str)) !== null) {
    const raw = m[1].toLowerCase().replace(/,/g, "").trim();
    if (raw.startsWith("$")) {
      const numPart = parseFloat(raw.slice(1));
      if (!Number.isFinite(numPart)) continue;
      let mult = 1;
      if (raw.endsWith("k")) mult = 1_000;
      else if (raw.endsWith("m")) mult = 1_000_000;
      else if (raw.endsWith("b")) mult = 1_000_000_000;
      nums.push({ kind: "usd", value: numPart * mult });
    } else if (raw.endsWith("%")) {
      const numPart = parseFloat(raw);
      if (Number.isFinite(numPart)) nums.push({ kind: "pct", value: numPart });
    } else if (raw.includes("bps")) {
      const numPart = parseFloat(raw);
      if (Number.isFinite(numPart)) nums.push({ kind: "bps", value: numPart });
    }
  }
  return nums;
}

function extractDirection(text, lowerOverride = null) {
  const lower = lowerOverride !== null ? lowerOverride : String(text || "").toLowerCase();
  const hasUp = RE_DIR_UP.test(lower);
  const hasDown = RE_DIR_DOWN.test(lower);
  if (hasUp && !hasDown) return "up";
  if (hasDown && !hasUp) return "down";
  return null;
}

function extractFedSignature(market, ctx = null) {
  const ticker = ctx ? ctx.ticker : String(market.id || "").toUpperCase();
  const combined = ctx ? ctx.combined : `${market.question || ""} ${market.subTitle || ""} ${market.eventTitle || ""}`;
  const lower = ctx ? ctx.combinedLower : combined.toLowerCase();

  const isFedTicker = ticker.startsWith("KXFEDDECISION-");
  if (!isFedTicker && !lower.includes("fed") && !lower.includes("fomc")) return null;
  const isFedText =
    /\b(fed|federal reserve|fomc)\b/.test(lower) &&
    /\b(rate|rates|bps|interest|hike|cut|no change|maintains|decision)\b/.test(lower) &&
    !/\b(how many|dissent|count|times|chair|nominee)\b/.test(lower);

  if (!isFedTicker && !isFedText) return null;

  let year = null;
  let month = null;
  let bucket = null;

  // Parse Kalshi ticker directly: KXFEDDECISION-27JAN-H25
  const kMatch = ticker.match(/^KXFEDDECISION-(\d{2})([A-Z]{3})-(H26|H25|H0|C25|C26)$/);
  if (kMatch) {
    year = 2000 + Number(kMatch[1]);
    month = MONTHS[kMatch[2].toLowerCase()] || null;
    bucket = kMatch[3];
  }

  // Parse from text if not resolved from ticker
  if (!month) {
    const months = [...extractMonths(combined)];
    if (months.length === 1) month = months[0];
  }
  if (!year) {
    const years = [...extractYears(combined)];
    if (years.length === 1) {
      year = years[0];
    } else if (market.endTs) {
      year = new Date(market.endTs * 1000).getUTCFullYear();
    }
  }

  if (!bucket) {
    const sub = `${market.subTitle || ""} ${market.question || ""}`.toLowerCase();
    if (/\b(no change|maintains rate|0\s*bps|unchanged|hold)\b/.test(sub)) {
      bucket = "H0";
    } else if (/\b(hike|increase|raise)\b/.test(sub)) {
      if (/(>|more than|50\+|50\s*bps|over\s*25|greater than\s*25)/.test(sub)) bucket = "H26";
      else if (/\b25\s*bps\b/.test(sub)) bucket = "H25";
    } else if (/\b(cut|decrease|lower)\b/.test(sub)) {
      if (/(>|more than|50\+|50\s*bps|over\s*25|greater than\s*25)/.test(sub)) bucket = "C26";
      else if (/\b25\s*bps\b/.test(sub)) bucket = "C25";
    }
  }

  if (!year || !month || !bucket) return null;
  return { year, month, bucket };
}

function extractElectionSignature(market, ctx = null) {
  const ticker = ctx ? ctx.ticker : String(market.id || "").toUpperCase();
  const series = ctx ? ctx.series : String(market.seriesTicker || "").toUpperCase();
  const combined = ctx ? ctx.qEvent : `${market.question || ""} ${market.eventTitle || ""}`;
  const lower = ctx ? ctx.qEventLower : combined.toLowerCase();

  const isPresTicker =
    series === "KXPRESPERSON" ||
    series === "KXPRESNOMD" ||
    series === "KXPRESNOMR" ||
    ticker.startsWith("KXPRESPERSON-") ||
    ticker.startsWith("KXPRESNOMD-") ||
    ticker.startsWith("KXPRESNOMR-");
  if (!isPresTicker && !lower.includes("presiden")) return null;

  // Exclude state-level winners ("Rhode Island Winner") or "odds leader" meta markets
  if (/\b(vice[\s-]*presiden\w*|vp\s+nominee|running\s+mate|odds leader|odds hit|rhode island|massachusetts|utah|texas|california|florida|pennsylvania|michigan|georgia|wisconsin|arizona|nevada|north carolina|ohio|virginia|senate|house|governor|mayor)\b/.test(lower)) {
    return null;
  }

  let raceType = null;
  if (series === "KXPRESPERSON" || ticker.startsWith("KXPRESPERSON-")) {
    raceType = "pres_winner";
  } else if (series === "KXPRESNOMD" || ticker.startsWith("KXPRESNOMD-")) {
    raceType = "pres_nom_dem";
  } else if (series === "KXPRESNOMR" || ticker.startsWith("KXPRESNOMR-")) {
    raceType = "pres_nom_rep";
  } else if (/\bdemocratic\b/.test(lower) && /\b(presidential|presidency)\b/.test(lower) && /\b(nominee|nomination)\b/.test(lower)) {
    raceType = "pres_nom_dem";
  } else if (/\brepublican\b/.test(lower) && /\b(presidential|presidency)\b/.test(lower) && /\b(nominee|nomination)\b/.test(lower)) {
    raceType = "pres_nom_rep";
  } else if (/\bpresidential election\b/.test(lower) && /\b(win|winner)\b/.test(lower)) {
    raceType = "pres_winner";
  }

  if (!raceType) return null;

  let year = null;
  const tYear = ticker.match(/-(2[4-9]|3[0-9])-/);
  if (tYear) {
    year = 2000 + Number(tYear[1]);
  } else {
    const years = [...extractYears(combined)];
    if (years.length === 1) year = years[0];
  }
  if (!year) return null;

  let candidateRaw = market.subTitle || "";
  if (!candidateRaw) {
    const m = String(market.question || "").match(/^Will\s+(.+?)\s+(?:win|be the nominee)\b/i);
    if (m) candidateRaw = m[1];
  }
  const candidate = normalizePersonName(candidateRaw);
  if (!candidate || candidate.split(" ").length < 2) return null;

  return { raceType, year, candidate };
}

function resolveTeam(teamIndex, text, tickerSuffix) {
  const code = String(tickerSuffix || "").toUpperCase();
  if (code) {
    const byCode = teamIndex.byCode.get(code);
    if (byCode) return byCode;
  }
  const lower = String(text || "").toLowerCase();
  for (const matcher of teamIndex.matchers) {
    if (matcher.re.test(lower)) return matcher.slug;
  }
  return null;
}

function extractChampionshipSignature(market, ctx = null) {
  const ticker = ctx ? ctx.ticker : String(market.id || "").toUpperCase();
  const series = ctx ? ctx.series : String(market.seriesTicker || "").toUpperCase();
  const combined = ctx ? ctx.qEvent : `${market.question || ""} ${market.eventTitle || ""}`;
  const lower = ctx ? ctx.qEventLower : combined.toLowerCase();

  const isChampCandidate =
    series === "KXNBA" ||
    series === "KXSB" ||
    ticker.startsWith("KXNBA-") ||
    ticker.startsWith("KXSB-") ||
    lower.includes("nba") ||
    lower.includes("super bowl") ||
    lower.includes("pro football") ||
    lower.includes("pro basketball") ||
    lower.includes("nfl");
  if (!isChampCandidate) return null;

  // Reject conference/matchup/game-level submarkets
  if (/\b(afc|nfc|eastern|western|conference|division|exact matchup|mvp|playoffs.*advance|game\s+\d|wins on \d{4})\b/.test(lower)) {
    return null;
  }

  let league = null;
  if (
    series === "KXNBA" ||
    /^KXNBA-\d{2}-/.test(ticker) ||
    (/\b(nba finals|nba.*champion|pro basketball finals)\b/.test(lower) && /\bwin\b/.test(lower))
  ) {
    league = "nba_champ";
  } else if (
    series === "KXSB" ||
    /^KXSB-\d{2}-/.test(ticker) ||
    (/\b(super bowl|nfl league championship|pro football championship|pro football.*champion)\b/.test(lower) && /\bwin\b/.test(lower))
  ) {
    league = "nfl_champ";
  }

  if (!league) return null;

  let year = null;
  let suffix = "";
  const kMatch = ticker.match(/^KX(?:NBA|SB)-(\d{2})-([A-Z0-9]+)$/);
  if (kMatch) {
    year = 2000 + Number(kMatch[1]);
    suffix = kMatch[2];
  } else {
    const years = [...extractYears(combined)];
    if (years.length === 1) year = years[0];
  }
  if (!year) return null;

  const teamIndex = league === "nba_champ" ? NBA_TEAM_INDEX : NFL_TEAM_INDEX;
  const team = resolveTeam(teamIndex, `${market.subTitle || ""} ${market.question || ""}`, suffix);
  if (!team) return null;

  return { league, year, team };
}

function extractRecessionSignature(market, ctx = null) {
  const ticker = ctx ? ctx.ticker : String(market.id || "").toUpperCase();
  const series = ctx ? ctx.series : String(market.seriesTicker || "").toUpperCase();
  const combined = ctx ? ctx.combined : `${market.question || ""} ${market.subTitle || ""} ${market.eventTitle || ""}`;
  const lower = ctx ? ctx.combinedLower : combined.toLowerCase();

  const isKalshiRec = series === "KXRECSSNBER" || ticker.startsWith("KXRECSSNBER-");
  if (!isKalshiRec && !lower.includes("recession")) return null;
  const isNegatedRec =
    /\b(not\s+(?:enter|be\s+in|have|fall\s+into)|no\s+recession|avoid\s+(?:a\s+)?recession|without\s+(?:a\s+)?recession|won't\s+enter|will\s+not\s+enter)\b/.test(
      lower
    );
  const isCompoundRec =
    /\b(and|or|sweep|senate|house|democrats?|republicans?|congress|election|president|trump|fed|fomc|rate|cut|hike|inflation|cpi|tariff|unemployment|s&p|sp\s*500|bitcoin|btc|war|before|while|unless|if\s+the)\b/.test(
      lower
    );
  const isTextRec =
    /\brecession\b/.test(lower) &&
    !isNegatedRec &&
    !isCompoundRec &&
    !/\b(uk|britain|germany|china|japan|canada|europe|eurozone|australia|global|world)\b/.test(lower);

  if (!isKalshiRec && !isTextRec) return null;

  let year = null;
  const kMatch = ticker.match(/^KXRECSSNBER-(\d{2})$/);
  if (kMatch) {
    year = 2000 + Number(kMatch[1]);
  } else {
    const years = [...extractYears(combined)];
    if (years.length === 1) year = years[0];
  }
  if (!year) return null;

  return { year };
}

function extractCryptoThresholdSignature(market, ctx = null) {
  const combined = ctx ? ctx.combined : `${market.question || ""} ${market.subTitle || ""} ${market.eventTitle || ""}`;
  const lower = ctx ? ctx.combinedLower : combined.toLowerCase();

  if (
    !lower.includes("bit") &&
    !lower.includes("btc") &&
    !lower.includes("eth") &&
    !lower.includes("sol")
  ) {
    return null;
  }

  let asset = null;
  if (/\b(bitcoin|btc)\b/.test(lower)) asset = "BTC";
  else if (/\b(ethereum|eth)\b/.test(lower)) asset = "ETH";
  else if (/\b(solana|sol)\b/.test(lower)) asset = "SOL";
  if (!asset) return null;

  // Ignore up-or-down 5m/15m/hourly markets without explicit strike prices
  if (/\bup or down\b/.test(lower)) return null;

  const direction = extractDirection(combined, lower);
  if (!direction) return null;

  const usdNums = extractNumbers(combined).filter((n) => n.kind === "usd" && n.value >= 10);
  // Normalize $109,999.99 -> $110,000 and deduplicate repeated price tokens across title + subTitle
  const uniquePrices = [
    ...new Set(
      usdNums.map((n) =>
        Math.abs(n.value - Math.round(n.value)) <= 0.05 ? Math.round(n.value) : n.value
      )
    )
  ];
  if (uniquePrices.length !== 1) return null;
  const priceUsd = uniquePrices[0];

  const years = [...extractYears(combined)];
  const months = [...extractMonths(combined)];
  let year = years.length === 1 ? years[0] : null;
  let month = months.length === 1 ? months[0] : null;
  if (!year && market.endTs) {
    year = new Date(market.endTs * 1000).getUTCFullYear();
  }
  if (!year) return null;

  return { asset, direction, priceUsd, year, month };
}

function tokenizeText(text) {
  let str = String(text || "");
  if (str.includes("'") || str.includes("’") || str.includes("`")) {
    str = str.replace(/['’`]/g, "");
  }
  const tokens = new Set();
  const tokenArr = [];
  const entityTokens = new Set();
  RE_WORD_SCAN.lastIndex = 0;
  let m;
  while ((m = RE_WORD_SCAN.exec(str)) !== null) {
    const word = m[0];
    if (word.length < 3) continue;
    const low = word.toLowerCase();
    if (STOPWORDS.has(low) || RE_ALL_DIGITS.test(low)) continue;
    if (!tokens.has(low)) {
      tokens.add(low);
      tokenArr.push(low);
    }
    const c0 = word.charCodeAt(0);
    if (c0 >= 65 && c0 <= 90 && (RE_ENTITY_CAP.test(word) || RE_ENTITY_ACR.test(word))) {
      entityTokens.add(low);
    }
  }
  return { tokens, tokenArr, entityTokens };
}

function bucketNumbersByKind(nums) {
  if (!nums.length) return null;
  const usd = [];
  const pct = [];
  const bps = [];
  for (const n of nums) {
    if (n.kind === "usd") usd.push(n.value);
    else if (n.kind === "pct") pct.push(n.value);
    else if (n.kind === "bps") bps.push(n.value);
  }
  return { usd, pct, bps };
}

export function extractMarketSignature(market) {
  const ticker = String(market.id || "").toUpperCase();
  const series = String(market.seriesTicker || "").toUpperCase();
  const question = market.question || "";
  const subTitle = market.subTitle || "";
  const eventTitle = market.eventTitle || "";
  const qEvent = `${question} ${eventTitle}`;
  const combined = `${question} ${subTitle} ${eventTitle}`;
  const ctx = {
    ticker,
    series,
    qEvent,
    qEventLower: qEvent.toLowerCase(),
    combined,
    combinedLower: combined.toLowerCase()
  };

  const fed = extractFedSignature(market, ctx);
  if (fed) return { domain: "fed", fed };

  const election = extractElectionSignature(market, ctx);
  if (election) return { domain: "election", election };

  const championship = extractChampionshipSignature(market, ctx);
  if (championship) return { domain: "championship", championship };

  const recession = extractRecessionSignature(market, ctx);
  if (recession) return { domain: "recession", recession };

  const crypto = extractCryptoThresholdSignature(market, ctx);
  if (crypto) return { domain: "crypto", crypto };

  const fullText = `${question} ${subTitle}`.trim();
  const fullLower = fullText.toLowerCase();
  const { tokens, tokenArr, entityTokens } = tokenizeText(fullText);
  const numbers = extractNumbers(fullText, fullLower);
  return {
    domain: "general",
    general: {
      years: extractYears(fullText),
      months: extractMonths(fullLower, true),
      numbers,
      numbersByKind: bucketNumbersByKind(numbers),
      direction: extractDirection(fullText, fullLower),
      tokens,
      tokenArr,
      entityTokens,
      tokenWeightSum: 0,
      idfMapRef: null
    }
  };
}

function setsIntersect(a, b) {
  for (const item of a) {
    if (b.has(item)) return true;
  }
  return false;
}

function numericBucketsAgree(a, b) {
  if (!a.length || !b.length) return true;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    for (let j = 0; j < b.length; j += 1) {
      const y = b[j];
      const tol = Math.max(0.01, Math.max(Math.abs(x), Math.abs(y)) * 0.01);
      if (Math.abs(x - y) <= tol) return true;
    }
  }
  return false;
}

function numbersCompatible(numsA, numsB, bucketsA = null, bucketsB = null) {
  if (!numsA.length || !numsB.length) return true;
  if (bucketsA && bucketsB) {
    return (
      numericBucketsAgree(bucketsA.usd, bucketsB.usd) &&
      numericBucketsAgree(bucketsA.pct, bucketsB.pct) &&
      numericBucketsAgree(bucketsA.bps, bucketsB.bps)
    );
  }
  for (const kind of ["usd", "pct", "bps"]) {
    const a = numsA.filter((n) => n.kind === kind);
    const b = numsB.filter((n) => n.kind === kind);
    if (a.length && b.length) {
      let matched = false;
      for (const x of a) {
        for (const y of b) {
          const tol = Math.max(0.01, Math.max(Math.abs(x.value), Math.abs(y.value)) * 0.01);
          if (Math.abs(x.value - y.value) <= tol) {
            matched = true;
            break;
          }
        }
        if (matched) break;
      }
      if (!matched) return false;
    }
  }
  return true;
}

export function scorePairMatch(poly, kalshi, idfMap = null) {
  const sigA = poly._sig || extractMarketSignature(poly);
  const sigB = kalshi._sig || extractMarketSignature(kalshi);

  // Strict domain isolation prevents cross-vertical false matches
  if (sigA.domain !== sigB.domain) return null;

  if (sigA.domain === "fed") {
    const a = sigA.fed;
    const b = sigB.fed;
    if (a.year !== b.year || a.month !== b.month || a.bucket !== b.bucket) return null;
    return {
      matchConfidence: 98,
      matchedBy: "exact_fed_bucket",
      reason: `FOMC ${a.year}-${String(a.month).padStart(2, "0")} bucket ${a.bucket}`
    };
  }

  if (sigA.domain === "election") {
    const a = sigA.election;
    const b = sigB.election;
    if (a.raceType !== b.raceType || a.year !== b.year || a.candidate !== b.candidate) {
      return null;
    }
    return {
      matchConfidence: 95,
      matchedBy: "exact_election_candidate",
      reason: `${a.raceType} ${a.year}: ${a.candidate}`
    };
  }

  if (sigA.domain === "championship") {
    const a = sigA.championship;
    const b = sigB.championship;
    if (a.league !== b.league || a.year !== b.year || a.team !== b.team) {
      return null;
    }
    return {
      matchConfidence: 94,
      matchedBy: "exact_championship_team",
      reason: `${a.league} ${a.year}: ${a.team}`
    };
  }

  if (sigA.domain === "recession") {
    const a = sigA.recession;
    const b = sigB.recession;
    if (a.year !== b.year) return null;
    return {
      matchConfidence: 92,
      matchedBy: "exact_macro_recession",
      reason: `US recession ${a.year}`
    };
  }

  if (sigA.domain === "crypto") {
    const a = sigA.crypto;
    const b = sigB.crypto;
    if (a.asset !== b.asset || a.direction !== b.direction) return null;
    const tol = Math.max(1, Math.max(a.priceUsd, b.priceUsd) * 0.0015);
    if (Math.abs(a.priceUsd - b.priceUsd) > tol) return null;

    const closeDiffSec =
      poly.endTs && kalshi.endTs ? Math.abs(poly.endTs - kalshi.endTs) : Infinity;
    const sameYearMonth = a.year === b.year && a.month && b.month && a.month === b.month;
    const sameBoundary = closeDiffSec <= 48 * 3600;
    if (a.month && b.month && a.month !== b.month && !sameBoundary) return null;
    if (a.year !== b.year && !sameBoundary) return null;
    if (!sameYearMonth && !sameBoundary) return null;

    return {
      matchConfidence: 90,
      matchedBy: "exact_crypto_threshold",
      reason: `${a.asset} ${a.direction} $${a.priceUsd.toLocaleString("en-US")} (${a.year})`
    };
  }

  // Tier 2: Strict general entity + date + direction + numeric overlap
  const a = sigA.general;
  const b = sigB.general;

  // Hard Year guard
  const bothYears = a.years.size > 0 && b.years.size > 0;
  if (bothYears && !setsIntersect(a.years, b.years)) return null;

  // Hard Month guard (prevents Jan vs Mar false matches)
  const bothMonths = a.months.size > 0 && b.months.size > 0;
  const closeDiffSec =
    poly.endTs && kalshi.endTs ? Math.abs(poly.endTs - kalshi.endTs) : Infinity;
  if (bothMonths && !setsIntersect(a.months, b.months) && closeDiffSec > 48 * 3600) {
    return null;
  }

  // Hard Direction guard
  if (a.direction && b.direction && a.direction !== b.direction) return null;

  // Hard Numeric threshold guard
  if (!numbersCompatible(a.numbers, b.numbers, a.numbersByKind, b.numbersByKind)) return null;

  // Hard Date proximity guard: require close-date <= 14 days unless exact same (year, month) OR exact same far-future year (e.g., 2050/2099)
  const exactYearMonth =
    bothYears && setsIntersect(a.years, b.years) && bothMonths && setsIntersect(a.months, b.months);
  const exactSameYear = bothYears && setsIntersect(a.years, b.years);
  if (!exactYearMonth && closeDiffSec > 14 * 86400) {
    // Allow matching same explicit year when close_time differs slightly on multi-year markets only if <= 45 days
    if (!(exactSameYear && closeDiffSec <= 45 * 86400)) {
      return null;
    }
  }

  // Weighted IDF/Jaccard + Entity overlap
  if (a.tokens.size < 2 || b.tokens.size < 2) return null;
  const aArr = a.tokenArr || [...a.tokens];
  const bArr = b.tokenArr || [...b.tokens];
  let interWeight = 0;
  let sharedCount = 0;
  let sharedEntities = 0;
  const sharedTokens = [];

  for (let i = 0; i < aArr.length; i += 1) {
    const tok = aArr[i];
    if (b.tokens.has(tok)) {
      const w = idfMap ? (idfMap.get(tok) || 1.5) : 1.5;
      interWeight += w;
      sharedCount += 1;
      sharedTokens.push(tok);
      if (a.entityTokens.has(tok) || b.entityTokens.has(tok)) {
        sharedEntities += 1;
      }
    }
  }

  if (sharedCount < 2) return null;
  let weightSumA = a.idfMapRef === idfMap && a.tokenWeightSum > 0 ? a.tokenWeightSum : 0;
  if (!weightSumA) {
    for (let i = 0; i < aArr.length; i += 1) {
      weightSumA += idfMap ? (idfMap.get(aArr[i]) || 1.5) : 1.5;
    }
  }
  let weightSumB = b.idfMapRef === idfMap && b.tokenWeightSum > 0 ? b.tokenWeightSum : 0;
  if (!weightSumB) {
    for (let i = 0; i < bArr.length; i += 1) {
      weightSumB += idfMap ? (idfMap.get(bArr[i]) || 1.5) : 1.5;
    }
  }
  const unionWeight = weightSumA + weightSumB - interWeight;
  const weightedJaccard = unionWeight > 0 ? interWeight / unionWeight : 0;
  if (weightedJaccard < 0.42) return null;
  if (sharedEntities < 1 && weightedJaccard < 0.6) return null;

  const dateBonus = exactYearMonth ? 8 : closeDiffSec <= 3 * 86400 ? 7 : closeDiffSec <= 14 * 86400 ? 4 : 0;
  const entityBonus = Math.min(6, sharedEntities * 3);
  const confidence = Math.round(clamp(44 + weightedJaccard * 42 + dateBonus + entityBonus, 0, 89));
  if (confidence < 65) return null;

  return {
    matchConfidence: confidence,
    matchedBy: "entity_date_overlap",
    reason: `Shared [${sharedTokens.slice(0, 4).join(", ")}] (IDF-J=${weightedJaccard.toFixed(2)})`
  };
}

function buildIdfMap(markets) {
  const df = new Map();
  let total = 0;
  for (const m of markets) {
    const sig = m._sig;
    if (!sig || sig.domain !== "general") continue;
    total += 1;
    const arr = sig.general.tokenArr;
    for (let i = 0; i < arr.length; i += 1) {
      const tok = arr[i];
      df.set(tok, (df.get(tok) || 0) + 1);
    }
  }
  const idf = new Map();
  for (const [tok, count] of df.entries()) {
    idf.set(tok, Math.log((total + 2) / (count + 1)) + 1);
  }
  return idf;
}

function structuredDomainKey(sig) {
  if (sig.domain === "fed") {
    return `fed|${sig.fed.year}|${sig.fed.month}|${sig.fed.bucket}`;
  }
  if (sig.domain === "election") {
    return `election|${sig.election.raceType}|${sig.election.year}|${sig.election.candidate}`;
  }
  if (sig.domain === "championship") {
    return `championship|${sig.championship.league}|${sig.championship.year}|${sig.championship.team}`;
  }
  if (sig.domain === "recession") {
    return `recession|${sig.recession.year}`;
  }
  if (sig.domain === "crypto") {
    return `crypto|${sig.crypto.asset}|${sig.crypto.direction}`;
  }
  return null;
}

export function matchMarkets(polyMarkets, kalshiMarkets, now = nowSec()) {
  const polyList = polyMarkets.map((m) => ({ ...m, _sig: extractMarketSignature(m) }));
  const kalshiList = kalshiMarkets.map((m) => ({ ...m, _sig: extractMarketSignature(m) }));
  const idfMap = buildIdfMap([...polyList, ...kalshiList]);

  // Precompute per-market IDF weight sums once so general scoring allocates zero Sets
  for (const m of polyList) {
    if (m._sig.domain !== "general") continue;
    const g = m._sig.general;
    let sum = 0;
    for (let i = 0; i < g.tokenArr.length; i += 1) sum += idfMap.get(g.tokenArr[i]) || 1.5;
    g.tokenWeightSum = sum;
    g.idfMapRef = idfMap;
  }
  for (const m of kalshiList) {
    if (m._sig.domain !== "general") continue;
    const g = m._sig.general;
    let sum = 0;
    for (let i = 0; i < g.tokenArr.length; i += 1) sum += idfMap.get(g.tokenArr[i]) || 1.5;
    g.tokenWeightSum = sum;
    g.idfMapRef = idfMap;
  }

  // O(N+M) exact-key hash buckets for structured domains + inverted token index for general
  const kalshiByExactKey = new Map();
  const generalKalshi = [];
  const kalshiTokenIndex = new Map();
  for (const k of kalshiList) {
    const exactKey = structuredDomainKey(k._sig);
    if (exactKey) {
      let bucket = kalshiByExactKey.get(exactKey);
      if (!bucket) {
        bucket = [];
        kalshiByExactKey.set(exactKey, bucket);
      }
      bucket.push(k);
      continue;
    }
    if (k._sig.domain === "general") {
      const kIdx = generalKalshi.length;
      generalKalshi.push(k);
      const arr = k._sig.general.tokenArr;
      for (let i = 0; i < arr.length; i += 1) {
        const tok = arr[i];
        let bucket = kalshiTokenIndex.get(tok);
        if (!bucket) {
          bucket = [];
          kalshiTokenIndex.set(tok, bucket);
        }
        bucket.push(kIdx);
      }
    }
  }

  const seenStamp = new Int32Array(generalKalshi.length);
  let stamp = 0;

  const candidates = [];
  for (const p of polyList) {
    const d = p._sig.domain;
    if (d === "general") {
      const arr = p._sig.general.tokenArr;
      if (arr.length < 2) continue;
      stamp += 1;
      for (let i = 0; i < arr.length; i += 1) {
        const tok = arr[i];
        const bucket = kalshiTokenIndex.get(tok);
        if (!bucket || bucket.length > 60) continue;
        for (let j = 0; j < bucket.length; j += 1) {
          const kIdx = bucket[j];
          if (seenStamp[kIdx] === stamp) continue;
          seenStamp[kIdx] = stamp;
          const k = generalKalshi[kIdx];
          const match = scorePairMatch(p, k, idfMap);
          if (!match || match.matchConfidence < 65) continue;
          candidates.push({
            poly: p,
            kalshi: k,
            match,
            volume: toNum(p.volumeUsd) + toNum(k.volumeUsd)
          });
        }
      }
      continue;
    }

    const exactKey = structuredDomainKey(p._sig);
    const pool = exactKey ? kalshiByExactKey.get(exactKey) : null;
    if (!pool) continue;
    for (let i = 0; i < pool.length; i += 1) {
      const k = pool[i];
      const match = scorePairMatch(p, k, idfMap);
      if (!match || match.matchConfidence < 65) continue;
      candidates.push({
        poly: p,
        kalshi: k,
        match,
        volume: toNum(p.volumeUsd) + toNum(k.volumeUsd)
      });
    }
  }

  // Greedy 1-to-1 assignment by highest confidence then highest combined volume
  candidates.sort((a, b) => {
    if (b.match.matchConfidence !== a.match.matchConfidence) {
      return b.match.matchConfidence - a.match.matchConfidence;
    }
    return b.volume - a.volume;
  });

  const usedPoly = new Set();
  const usedKalshi = new Set();
  const opportunities = [];

  for (const cand of candidates) {
    if (usedPoly.has(cand.poly.id) || usedKalshi.has(cand.kalshi.id)) continue;
    usedPoly.add(cand.poly.id);
    usedKalshi.add(cand.kalshi.id);
    opportunities.push(computeOpportunity(cand.poly, cand.kalshi, cand.match, now));
  }

  // Sort: ARB_NET -> ARB_GROSS -> DIVERGENCE -> TRACKED, then edge/spread DESC
  const rankOrder = { ARB_NET: 0, ARB_GROSS: 1, DIVERGENCE: 2, TRACKED: 3 };
  opportunities.sort((a, b) => {
    const ra = rankOrder[a.opportunityType] ?? 9;
    const rb = rankOrder[b.opportunityType] ?? 9;
    if (ra !== rb) return ra - rb;
    if (ra === 0) return b.netEdgePct - a.netEdgePct;
    if (ra === 1) return b.grossEdgePct - a.grossEdgePct;
    if (b.midSpreadPct !== a.midSpreadPct) return b.midSpreadPct - a.midSpreadPct;
    return b.combinedVolumeUsd - a.combinedVolumeUsd;
  });

  return opportunities.map((opp, idx) => ({ rank: idx + 1, ...opp }));
}

/* ------------------------------------------------------------------ */
/* Live Venue Ingestion & Normalization                                */
/* ------------------------------------------------------------------ */

function inferCategory(text, seriesTicker = "") {
  const s = `${seriesTicker} ${text}`.toLowerCase();
  if (/\b(kxfed|kxrecss|kxgdp|kxcpi|fed|fomc|interest rate|recession|cpi|inflation|gdp)\b/.test(s)) {
    return "macro";
  }
  if (/\b(kxpres|president|presidential|election|nominee|senate|governor|nato|xi jinping|pope|g7)\b/.test(s)) {
    return "politics";
  }
  if (/\b(kxnba|kxsb|kxnfl|kxepl|kxnhl|nba|nfl|super bowl|epl|football|basketball|championship|finals)\b/.test(s)) {
    return "sports";
  }
  if (/\b(kxbtc|kxeth|kxsol|bitcoin|btc|ethereum|eth|solana|sol|crypto)\b/.test(s)) {
    return "crypto";
  }
  return "other";
}

export function normalizePolymarket(raw, parentEvent = null) {
  if (!raw || raw.closed === true || raw.active === false) return null;
  const outcomes = parseList(raw.outcomes).map((o) => String(o).trim().toLowerCase());
  if (outcomes.length !== 2 || outcomes[0] !== "yes" || outcomes[1] !== "no") return null;

  const prices = parseList(raw.outcomePrices).map(toNum);
  const rawBid = raw.bestBid !== undefined && raw.bestBid !== null ? toNum(raw.bestBid) : null;
  const rawAsk = raw.bestAsk !== undefined && raw.bestAsk !== null ? toNum(raw.bestAsk) : null;

  let yesAsk = rawAsk !== null && rawAsk > 0 && rawAsk <= 1 ? rawAsk : prices[0];
  let yesBid = rawBid !== null && rawBid >= 0 && rawBid <= 1 ? rawBid : prices[0];
  if (yesBid > yesAsk && yesAsk > 0) yesBid = yesAsk;

  // Complementary CLOB pricing: NO ask = 1 - YES bid (when YES bid exists)
  let noAsk =
    rawBid !== null && rawBid > 0 && rawBid < 1
      ? round4(1 - rawBid)
      : prices[1] > 0 && prices[1] <= 1
        ? prices[1]
        : round4(1 - yesAsk);
  let noBid = yesAsk > 0 && yesAsk < 1 ? round4(1 - yesAsk) : round4(1 - noAsk);

  if (yesAsk <= 0 || yesAsk > 1 || noAsk <= 0 || noAsk > 1) return null;
  if (yesAsk >= 0.999 && noAsk >= 0.999) return null;
  if (yesAsk - yesBid > 0.35) return null;

  const yesMid =
    yesBid > 0 && yesAsk > 0
      ? round4((yesBid + yesAsk) / 2)
      : prices[0] > 0
        ? round4(prices[0])
        : round4(yesAsk);

  const events = Array.isArray(raw.events) ? raw.events : [];
  const eventTitle = parentEvent?.title || events[0]?.title || "";
  const eventSlug = parentEvent?.slug || events[0]?.slug || raw.slug || "";
  const slug = String(raw.slug || "");
  const id = String(raw.conditionId || raw.id || slug).toLowerCase();
  if (!id) return null;

  const question = String(raw.question || "").trim();
  if (!question) return null;

  const endDate = raw.endDate || raw.endDateIso || parentEvent?.endDate || "";
  return {
    venue: "polymarket",
    id,
    slug,
    eventTitle,
    question,
    subTitle: String(raw.groupItemTitle || "").trim(),
    category: inferCategory(`${question} ${eventTitle}`),
    yesBid: round4(yesBid),
    yesAsk: round4(yesAsk),
    noBid: round4(noBid),
    noAsk: round4(noAsk),
    yesMid,
    volumeUsd: toNum(raw.volume24hr || raw.volumeNum || raw.volume),
    liquidityUsd: toNum(raw.liquidityNum || raw.liquidity),
    endDate,
    endTs: parseDateTs(endDate),
    url: eventSlug
      ? `https://polymarket.com/event/${encodeURIComponent(eventSlug)}`
      : `https://polymarket.com/market/${encodeURIComponent(slug)}`
  };
}

export function normalizeKalshi(raw, parentEvent = null) {
  if (!raw) return null;
  const status = String(raw.status || "active").toLowerCase();
  if (!["active", "open", "initialized"].includes(status)) return null;

  const yesAsk = toNum(raw.yes_ask_dollars);
  const yesBid = toNum(raw.yes_bid_dollars);
  const noAsk = toNum(raw.no_ask_dollars);
  const noBid = toNum(raw.no_bid_dollars);
  const lastPx = toNum(raw.last_price_dollars);

  if (yesAsk <= 0 || yesAsk > 1 || noAsk <= 0 || noAsk > 1) return null;
  if (yesAsk >= 0.999 && noAsk >= 0.999) return null;
  if (yesBid > 0 && yesAsk - yesBid > 0.35) return null;
  if (yesBid === 0 && yesAsk > 0.35 && noAsk > 0.98) return null;

  const yesMid =
    yesBid > 0 && yesAsk > 0
      ? round4((yesBid + yesAsk) / 2)
      : lastPx > 0 && lastPx < 1
        ? round4(lastPx)
        : round4(yesAsk);

  const ticker = String(raw.ticker || "").trim();
  if (!ticker) return null;
  const eventTicker = String(raw.event_ticker || parentEvent?.event_ticker || "").trim();
  const seriesTicker = String(
    parentEvent?.series_ticker || raw.series_ticker || ticker.split("-")[0] || ""
  ).trim();

  const title = String(raw.title || parentEvent?.title || "").trim();
  const subTitle = String(raw.yes_sub_title || raw.subtitle || "").trim();
  const eventTitle = String(parentEvent?.title || "").trim();
  const endDate = raw.close_time || raw.expected_expiration_time || "";

  return {
    venue: "kalshi",
    id: ticker,
    eventTicker,
    seriesTicker,
    eventTitle,
    question: title,
    subTitle,
    category: inferCategory(`${title} ${eventTitle} ${subTitle}`, seriesTicker),
    yesBid: round4(yesBid),
    yesAsk: round4(yesAsk),
    noBid: round4(noBid),
    noAsk: round4(noAsk),
    yesMid,
    volumeUsd: toNum(raw.volume_fp || raw.volume),
    liquidityUsd: toNum(raw.open_interest_fp || raw.open_interest),
    endDate,
    endTs: parseDateTs(endDate),
    url: seriesTicker
      ? `https://kalshi.com/markets/${encodeURIComponent(seriesTicker.toLowerCase())}`
      : `https://kalshi.com/markets`
  };
}

export function normalizeLimitless(raw) {
  if (!raw || raw.expired === true || raw.hidden === true) return null;
  const prices = Array.isArray(raw.prices) ? raw.prices.map(toNum) : [];
  if (prices.length < 2) return null;
  const yesMid = clamp(prices[0], 0, 1);
  const noMid = clamp(prices[1], 0, 1);
  if (yesMid <= 0 || yesMid >= 1) return null;
  const slug = String(raw.slug || raw.id || "").trim();
  if (!slug) return null;
  return {
    venue: "limitless",
    id: slug,
    slug,
    question: String(raw.title || "").trim(),
    subTitle: "",
    eventTitle: "",
    category: inferCategory(raw.title || ""),
    yesBid: round4(yesMid),
    yesAsk: round4(yesMid),
    noBid: round4(noMid),
    noAsk: round4(noMid),
    yesMid: round4(yesMid),
    volumeUsd: toNum(raw.volumeFormatted || raw.volume),
    liquidityUsd: 0,
    endDate: raw.expirationDate || "",
    endTs: parseDateTs(raw.expirationTimestamp || raw.expirationDate),
    url: `https://limitless.exchange/markets/${encodeURIComponent(slug)}`
  };
}

const POLY_SEARCH_QUERIES = [
  "Fed decision",
  "Presidential Election Winner 2028",
  "Democratic Presidential Nominee 2028",
  "Republican Presidential Nominee 2028",
  "NBA 2027 Champion",
  "Pro Football 2027 Champion",
  "recession 2027"
];

const KALSHI_SERIES = [
  { series: "KXFEDDECISION", limit: 50 },
  { series: "KXPRESPERSON", limit: 100 },
  { series: "KXPRESNOMD", limit: 100 },
  { series: "KXPRESNOMR", limit: 100 },
  { series: "KXNBA", limit: 40 },
  { series: "KXSB", limit: 40 },
  { series: "KXRECSSNBER", limit: 20 }
];

async function mapWithConcurrency(tasks, limit = 5) {
  const results = new Array(tasks.length);
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, limit), tasks.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < tasks.length) {
      const index = nextIndex;
      nextIndex += 1;
      try {
        results[index] = { status: "fulfilled", value: await tasks[index]() };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

function buildPolymarketTasks(map) {
  const add = (raw, parentEvent = null) => {
    const norm = normalizePolymarket(raw, parentEvent);
    if (norm && !map.has(norm.id)) map.set(norm.id, norm);
  };

  return [
    () =>
      fetchJson(
        `${POLY_MARKETS_URL}?active=true&closed=false&limit=150&order=volume24hr&ascending=false`,
        { timeout: 8500 }
      ).then((rows) => {
        if (Array.isArray(rows)) {
          for (const row of rows) add(row);
        }
        return true;
      }),
    ...POLY_SEARCH_QUERIES.map((q) => () =>
      fetchJson(
        `${POLY_SEARCH_URL}?q=${encodeURIComponent(q)}&events_status=active`,
        { timeout: 9500 }
      )
        .then((body) => {
          const events = Array.isArray(body?.events) ? body.events : [];
          for (const ev of events.slice(0, 6)) {
            const mkts = Array.isArray(ev?.markets) ? ev.markets : [];
            for (const m of mkts) add(m, ev);
          }
          return true;
        })
        .catch(() => false)
    )
  ];
}

function buildKalshiTasks(map) {
  const add = (raw, parentEvent = null) => {
    const norm = normalizeKalshi(raw, parentEvent);
    if (norm && !map.has(norm.id)) map.set(norm.id, norm);
  };

  return [
    ...KALSHI_SERIES.map(({ series, limit }) => () =>
      fetchJson(
        `${KALSHI_BASE_URL}/markets?status=open&series_ticker=${encodeURIComponent(series)}&limit=${limit}`,
        { timeout: 8500 }
      )
        .then((body) => {
          const rows = Array.isArray(body?.markets) ? body.markets : [];
          for (const row of rows) add(row, { series_ticker: series });
          return true;
        })
        .catch(() => false)
    ),
    () =>
      fetchJson(
        `${KALSHI_BASE_URL}/events?status=open&with_nested_markets=true&limit=100`,
        { timeout: 9000 }
      )
        .then((body) => {
          const events = Array.isArray(body?.events) ? body.events : [];
          for (const ev of events) {
            const mkts = Array.isArray(ev?.markets) ? ev.markets : [];
            for (const m of mkts) add(m, ev);
          }
          return true;
        })
        .catch(() => false)
  ];
}

async function fetchLimitlessMarketsOptional() {
  try {
    const body = await fetchJson(LIMITLESS_ACTIVE_URL, { timeout: 3500 });
    const rows = Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : [];
    const out = [];
    for (const row of rows) {
      const norm = normalizeLimitless(row);
      if (norm) out.push(norm);
    }
    return { ok: true, count: out.length, markets: out };
  } catch (err) {
    return { ok: false, count: 0, markets: [], error: String(err?.message || err).slice(0, 120) };
  }
}

export async function loadSnapshot(env = {}) {
  const t0 = Date.now();
  const polyMap = new Map();
  const kalshiMap = new Map();
  const polyTasks = buildPolymarketTasks(polyMap);
  const kalshiTasks = buildKalshiTasks(kalshiMap);
  const tasks = [
    ...polyTasks,
    ...kalshiTasks,
    () => fetchLimitlessMarketsOptional()
  ];

  // Bound upstream fan-out (17 fetches) to 5 concurrent requests so cron
  // never spikes Worker memory/connections into exceededResources.
  const results = await mapWithConcurrency(tasks, 5);

  const polyResults = results.slice(0, polyTasks.length);
  const kalshiResults = results.slice(polyTasks.length, polyTasks.length + kalshiTasks.length);
  const limitlessResult = results[results.length - 1];
  const limitless =
    limitlessResult?.status === "fulfilled"
      ? limitlessResult.value
      : { ok: false, count: 0, markets: [], error: "Limitless fetch failed" };

  const polyOkCount = polyResults.filter((r) => r.status === "fulfilled" && r.value).length;
  if (polyOkCount === 0 && polyMap.size === 0) {
    throw new Error("Polymarket Gamma API unavailable");
  }
  const polyMarkets = [...polyMap.values()];

  const kalshiOkCount = kalshiResults.filter((r) => r.status === "fulfilled" && r.value).length;
  if (kalshiOkCount === 0 && kalshiMap.size === 0) {
    throw new Error("Kalshi Public Trade API unavailable");
  }
  const kalshiMarkets = [...kalshiMap.values()];

  const now = nowSec();
  const opportunities = matchMarkets(polyMarkets, kalshiMarkets, now);
  const pureArbs = opportunities.filter((o) => o.isPureArb);
  const netArbs = opportunities.filter((o) => o.isNetArb);
  const divergences = opportunities.filter((o) => o.isDivergence);

  return {
    fetchedAt: new Date().toISOString(),
    elapsedMs: Date.now() - t0,
    stats: {
      generatedAt: new Date().toISOString(),
      polymarketMarkets: polyMarkets.length,
      kalshiMarkets: kalshiMarkets.length,
      limitlessMarkets: limitless.count,
      matchedPairs: opportunities.length,
      pureArbs: pureArbs.length,
      netArbs: netArbs.length,
      divergences: divergences.length,
      bestGrossEdgePct: pureArbs.length
        ? round2(Math.max(...pureArbs.map((o) => o.grossEdgePct)))
        : (opportunities[0]?.grossEdgePct ?? 0),
      bestNetEdgePct: netArbs.length
        ? round2(Math.max(...netArbs.map((o) => o.netEdgePct)))
        : (opportunities[0]?.netEdgePct ?? 0),
      maxMidSpreadPct: opportunities.length
        ? round2(Math.max(...opportunities.map((o) => o.midSpreadPct)))
        : 0
    },
    sources: {
      polymarket: { ok: true, markets: polyMarkets.length, url: POLY_MARKETS_URL },
      kalshi: { ok: true, markets: kalshiMarkets.length, url: KALSHI_BASE_URL },
      limitless: {
        ok: limitless.ok,
        markets: limitless.count,
        optional: true,
        url: LIMITLESS_ACTIVE_URL
      }
    },
    opportunities
  };
}

async function readKvSnapshot(env) {
  if (!isKvBound(env)) return null;
  try {
    const raw = await kvGet(env, SNAPSHOT_CACHE_KEY);
    if (!raw) return null;
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !Array.isArray(parsed.opportunities) ||
      !parsed.stats ||
      typeof parsed.stats !== "object"
    ) {
      return null;
    }
    const fetchedAtMs = Date.parse(String(parsed.fetchedAt || ""));
    if (!Number.isFinite(fetchedAtMs)) return null;
    const ageMs = Date.now() - fetchedAtMs;
    if (ageMs < 0 || ageMs > SNAPSHOT_STALE_MAX_MS) return null;
    return { data: parsed, ageMs, fetchedAtMs };
  } catch {
    return null;
  }
}

async function writeKvSnapshot(env, data) {
  if (!isKvBound(env)) return;
  try {
    await kvPut(env, SNAPSHOT_CACHE_KEY, data, {
      expirationTtl: SNAPSHOT_KV_TTL_SECONDS
    });
  } catch {
    /* snapshot KV persistence is best-effort */
  }
}

function refreshSnapshotInFlight(env = {}) {
  if (snapshotCache.promise) return snapshotCache.promise;
  snapshotCache.promise = (async () => {
    try {
      const data = await loadSnapshot(env);
      const now = Date.now();
      const shouldPersist = isKvBound(env) && now - snapshotCache.lastKvWriteAt >= SNAPSHOT_KV_WRITE_MIN_MS;
      snapshotCache = {
        at: now,
        data,
        promise: null,
        lastKvWriteAt: shouldPersist ? now : snapshotCache.lastKvWriteAt
      };
      if (shouldPersist) {
        await writeKvSnapshot(env, data);
      }
      return data;
    } catch (error) {
      snapshotCache.promise = null;
      throw error;
    }
  })();
  return snapshotCache.promise;
}

async function getSnapshot(env = {}, ctx = null) {
  const ttlMs = Math.max(5, Number(env.SNAPSHOT_TTL_SECONDS || 45)) * 1000;
  const nowMs = Date.now();
  if (snapshotCache.data && nowMs - snapshotCache.at < ttlMs) {
    return snapshotCache.data;
  }

  // When CROSSARB_KV is bound, the */3 cron owns the 17-upstream live refresh
  // under the cron CPU budget. HTTP isolates serve KV snapshots <= 4 min old
  // directly (~1ms CPU) without scheduling ctx.waitUntil(loadSnapshot), which
  // previously tripped the 50ms HTTP Worker CPU cap (exceededResources).
  if (!snapshotCache.promise && isKvBound(env)) {
    const kvSnap = await readKvSnapshot(env);
    if (kvSnap) {
      const kvFreshWindowMs = Math.max(ttlMs, 240_000);
      snapshotCache = {
        at: nowMs,
        data: kvSnap.data,
        promise: null,
        lastKvWriteAt: Math.max(snapshotCache.lastKvWriteAt, kvSnap.fetchedAtMs)
      };
      if (kvSnap.ageMs < kvFreshWindowMs) {
        return kvSnap.data;
      }
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(refreshSnapshotInFlight(env).catch(() => {}));
        return kvSnap.data;
      }
    }
  }

  try {
    return await refreshSnapshotInFlight(env);
  } catch (error) {
    if (snapshotCache.data && Date.now() - snapshotCache.at < 600_000) {
      return snapshotCache.data;
    }
    const kvSnap = await readKvSnapshot(env);
    if (kvSnap) {
      return kvSnap.data;
    }
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* On-chain USDC Activation (Base + Solana: $7/7d, $19/30d)            */
/* ------------------------------------------------------------------ */

function paymentFail(status, code, message, details) {
  return { ok: false, status, code, message, details };
}

export async function verifyBasePayment(
  txHash,
  {
    exactAmountMicros = null,
    minTimestamp = null,
    maxTimestamp = null,
    payerAddress = null,
    now = nowSec(),
    fetchImpl = globalThis.fetch
  } = {}
) {
  if (!BASE_TX_RE.test(txHash)) {
    return paymentFail(
      400,
      "invalid_tx_hash",
      "Base transaction hash must be 0x followed by 64 hex characters."
    );
  }

  let receipt;
  try {
    receipt = await rpcFirst(BASE_RPCS, "eth_getTransactionReceipt", [txHash], fetchImpl);
  } catch {
    return paymentFail(
      502,
      "rpc_unavailable",
      "Base RPC is unavailable right now. Try again in a moment."
    );
  }
  if (!receipt) {
    return paymentFail(404, "tx_not_found", "Transaction not found on Base mainnet.");
  }
  if (String(receipt.status).toLowerCase() !== "0x1") {
    return paymentFail(422, "tx_failed", "This transaction reverted on-chain.");
  }

  const expectedPayer =
    typeof payerAddress === "string" && payerAddress.trim()
      ? payerAddress.trim().toLowerCase()
      : null;

  let total = 0n;
  let payerTotal = 0n;
  const senders = new Set();
  for (const log of Array.isArray(receipt.logs) ? receipt.logs : []) {
    if (String(log.address || "").toLowerCase() !== USDC_BASE.toLowerCase()) continue;
    const topics = Array.isArray(log.topics) ? log.topics : [];
    if (String(topics[0] || "").toLowerCase() !== TRANSFER_TOPIC) continue;
    if (topics.length < 3) continue;
    const fromTopic = String(topics[1] || "");
    const toTopic = String(topics[2] || "");
    if (!/^0x[0-9a-fA-F]{40,64}$/.test(fromTopic) || !/^0x[0-9a-fA-F]{40,64}$/.test(toTopic)) {
      continue;
    }
    const from = `0x${fromTopic.slice(-40).toLowerCase()}`;
    const to = `0x${toTopic.slice(-40).toLowerCase()}`;
    if (to !== PAY_BASE.toLowerCase()) continue;
    let value;
    try {
      value = BigInt(log.data || "0x0");
    } catch {
      /* malformed log ignored */
      continue;
    }
    if (value <= 0n) continue;
    total += value;
    senders.add(from);
    if (expectedPayer && from === expectedPayer) {
      payerTotal += value;
    }
  }

  if (total === 0n) {
    return paymentFail(
      422,
      "wrong_recipient",
      "No USDC Transfer to the CrossArb Base payTo address was found in this transaction."
    );
  }
  if (expectedPayer && payerTotal === 0n) {
    return paymentFail(
      422,
      "payer_mismatch",
      "USDC transfer sender does not match the bound checkout payerAddress.",
      { expectedPayer, observedSenders: [...senders] }
    );
  }

  const matchedTotal = expectedPayer ? payerTotal : total;
  if (exactAmountMicros !== null && exactAmountMicros !== undefined) {
    const expectedRaw = BigInt(exactAmountMicros);
    if (matchedTotal !== expectedRaw) {
      return paymentFail(
        422,
        "exact_amount_mismatch",
        `Received ${formatExactUsdc(matchedTotal)} USDC; checkout requires exact ${formatExactUsdc(expectedRaw)} USDC.`,
        {
          amountMicros: matchedTotal.toString(),
          expectedAmountMicros: expectedRaw.toString(),
          amountUsdc: formatExactUsdc(matchedTotal),
          expectedAmountUsdc: formatExactUsdc(expectedRaw)
        }
      );
    }
  } else if (matchedTotal < MIN_PASS_RAW) {
    return paymentFail(
      402,
      "insufficient_amount",
      `Received ${formatUsdcRaw(matchedTotal)} USDC; the minimum pass is 7 USDC.`,
      { amountUsdc: Number(matchedTotal) / 10 ** USDC_DECIMALS, requiredUsdc: 7 }
    );
  }

  const requireTimestamp =
    (minTimestamp !== null && minTimestamp !== undefined) ||
    (maxTimestamp !== null && maxTimestamp !== undefined);
  let timestamp = 0;
  let blockLookupFailed = false;
  try {
    const block = await rpcFirst(
      BASE_RPCS,
      "eth_getBlockByNumber",
      [receipt.blockNumber, false],
      fetchImpl
    );
    if (block?.timestamp) timestamp = Number(BigInt(block.timestamp));
  } catch {
    blockLookupFailed = true;
  }
  if (requireTimestamp && (blockLookupFailed || !Number.isFinite(timestamp) || timestamp <= 0)) {
    return paymentFail(
      502,
      "block_timestamp_unavailable",
      "Base block timestamp could not be verified. Try again in a moment."
    );
  }
  if (timestamp) {
    if (minTimestamp !== null && minTimestamp !== undefined && timestamp < minTimestamp) {
      return paymentFail(
        422,
        "tx_predates_checkout",
        "This transaction occurred before the checkout intent was created.",
        { timestamp, minTimestamp }
      );
    }
    if (maxTimestamp !== null && maxTimestamp !== undefined && timestamp > maxTimestamp) {
      return paymentFail(
        422,
        "tx_after_checkout_expiry",
        "This transaction occurred after the checkout intent expired.",
        { timestamp, maxTimestamp }
      );
    }
    const age = now - timestamp;
    if (age > TX_MAX_AGE_SECONDS) {
      return paymentFail(
        422,
        "tx_too_old",
        "This transaction is older than 30 days and cannot activate a new pass."
      );
    }
    if (age < -300) {
      return paymentFail(422, "tx_in_future", "Transaction timestamp is in the future.");
    }
  }

  return {
    ok: true,
    chain: "base",
    txHash: txHash.toLowerCase(),
    amountUsdc: Number(matchedTotal) / 10 ** USDC_DECIMALS,
    amountRaw: matchedTotal.toString(),
    amountMicros: matchedTotal.toString(),
    payer: expectedPayer || [...senders][0] || null,
    blockNumber: receipt.blockNumber,
    timestamp: timestamp || null
  };
}

export async function verifySolanaPayment(
  signature,
  {
    exactAmountMicros = null,
    minTimestamp = null,
    maxTimestamp = null,
    payerAddress = null,
    now = nowSec(),
    fetchImpl = globalThis.fetch
  } = {}
) {
  if (!SOLANA_TX_RE.test(signature)) {
    return paymentFail(
      400,
      "invalid_tx_hash",
      "Solana signature must be base58 and 64–88 characters long."
    );
  }

  let tx;
  try {
    tx = await rpcFirst(
      SOL_RPCS,
      "getTransaction",
      [
        signature,
        {
          encoding: "jsonParsed",
          maxSupportedTransactionVersion: 0,
          commitment: "confirmed"
        }
      ],
      fetchImpl
    );
  } catch {
    return paymentFail(
      502,
      "rpc_unavailable",
      "Solana RPC is unavailable right now. Try again in a moment."
    );
  }
  if (!tx) {
    return paymentFail(404, "tx_not_found", "Transaction not found on Solana mainnet.");
  }
  if (tx.meta?.err) {
    return paymentFail(422, "tx_failed", "This transaction failed on-chain.");
  }

  const pre = Array.isArray(tx.meta?.preTokenBalances) ? tx.meta.preTokenBalances : [];
  const post = Array.isArray(tx.meta?.postTokenBalances) ? tx.meta.postTokenBalances : [];
  const balanceForOwner = (balances, owner) =>
    balances.reduce((sum, balance) => {
      if (String(balance.mint || "") !== USDC_SOL) return sum;
      if (String(balance.owner || "") !== owner) return sum;
      try {
        return sum + BigInt(balance.uiTokenAmount?.amount || "0");
      } catch {
        return sum;
      }
    }, 0n);

  const delta = balanceForOwner(post, PAY_SOL) - balanceForOwner(pre, PAY_SOL);
  if (delta <= 0n) {
    return paymentFail(
      422,
      "wrong_recipient",
      "No positive USDC balance delta to the CrossArb Solana payTo address was found."
    );
  }

  const expectedPayer =
    typeof payerAddress === "string" && payerAddress.trim() ? payerAddress.trim() : null;
  const accountKeys = Array.isArray(tx.transaction?.message?.accountKeys)
    ? tx.transaction.message.accountKeys
    : [];
  const firstKey = accountKeys[0];
  const feePayer =
    typeof firstKey === "string"
      ? firstKey
      : firstKey && typeof firstKey.pubkey === "string"
        ? firstKey.pubkey
        : "";

  if (expectedPayer) {
    const usdcOwners = new Set();
    for (const balance of [...pre, ...post]) {
      if (String(balance.mint || "") === USDC_SOL && balance.owner) {
        usdcOwners.add(String(balance.owner));
      }
    }
    const negativeOwners = new Set();
    for (const owner of usdcOwners) {
      if (balanceForOwner(post, owner) - balanceForOwner(pre, owner) < 0n) {
        negativeOwners.add(owner);
      }
    }
    if (!negativeOwners.has(expectedPayer) && feePayer !== expectedPayer) {
      return paymentFail(
        422,
        "payer_mismatch",
        "Solana transaction payer does not match the bound checkout payerAddress.",
        { expectedPayer }
      );
    }
  }

  if (exactAmountMicros !== null && exactAmountMicros !== undefined) {
    const expectedRaw = BigInt(exactAmountMicros);
    if (delta !== expectedRaw) {
      return paymentFail(
        422,
        "exact_amount_mismatch",
        `Received ${formatExactUsdc(delta)} USDC; checkout requires exact ${formatExactUsdc(expectedRaw)} USDC.`,
        {
          amountMicros: delta.toString(),
          expectedAmountMicros: expectedRaw.toString(),
          amountUsdc: formatExactUsdc(delta),
          expectedAmountUsdc: formatExactUsdc(expectedRaw)
        }
      );
    }
  } else if (delta < MIN_PASS_RAW) {
    return paymentFail(
      402,
      "insufficient_amount",
      `Received ${formatUsdcRaw(delta)} USDC; the minimum pass is 7 USDC.`,
      { amountUsdc: Number(delta) / 10 ** USDC_DECIMALS, requiredUsdc: 7 }
    );
  }

  const requireTimestamp =
    (minTimestamp !== null && minTimestamp !== undefined) ||
    (maxTimestamp !== null && maxTimestamp !== undefined);
  const timestamp =
    typeof tx.blockTime === "number" && Number.isFinite(tx.blockTime) && tx.blockTime > 0
      ? Math.floor(tx.blockTime)
      : 0;
  if (requireTimestamp && timestamp <= 0) {
    return paymentFail(
      422,
      "block_timestamp_unavailable",
      "Solana transaction is missing blockTime and cannot be verified against the checkout window."
    );
  }
  if (timestamp) {
    if (minTimestamp !== null && minTimestamp !== undefined && timestamp < minTimestamp) {
      return paymentFail(
        422,
        "tx_predates_checkout",
        "This transaction occurred before the checkout intent was created.",
        { timestamp, minTimestamp }
      );
    }
    if (maxTimestamp !== null && maxTimestamp !== undefined && timestamp > maxTimestamp) {
      return paymentFail(
        422,
        "tx_after_checkout_expiry",
        "This transaction occurred after the checkout intent expired.",
        { timestamp, maxTimestamp }
      );
    }
    const age = now - timestamp;
    if (age > TX_MAX_AGE_SECONDS) {
      return paymentFail(
        422,
        "tx_too_old",
        "This transaction is older than 30 days and cannot activate a new pass."
      );
    }
    if (age < -300) {
      return paymentFail(422, "tx_in_future", "Transaction timestamp is in the future.");
    }
  }

  return {
    ok: true,
    chain: "solana",
    txHash: signature,
    amountUsdc: Number(delta) / 10 ** USDC_DECIMALS,
    amountRaw: delta.toString(),
    amountMicros: delta.toString(),
    payer: expectedPayer || feePayer || null,
    slot: tx.slot || null,
    timestamp: timestamp || null
  };
}

async function handleCheckout(request, env) {
  const checkoutSecret = getCheckoutSecret(env);
  if (!checkoutSecret) {
    return errorResponse(
      503,
      "signing_secret_missing",
      "Checkout is not configured. Set PRO_HMAC_SECRET or SIGNING_SECRET."
    );
  }

  let body;
  try {
    body = await readJson(request);
  } catch (error) {
    return errorResponse(error.status || 400, error.code || "invalid_json", error.message);
  }

  const chain = String(body.chain || "").trim().toLowerCase();
  if (!["base", "solana"].includes(chain)) {
    return errorResponse(400, "invalid_chain", "chain must be 'base' or 'solana'.");
  }

  const rawPlan =
    body.plan === undefined || body.plan === null || body.plan === ""
      ? "pro30"
      : String(body.plan).trim();
  const planObj = PLANS.find((p) => p.id === rawPlan);
  if (!planObj) {
    return errorResponse(
      400,
      "invalid_plan",
      `plan must be one of: ${PLANS.map((p) => p.id).join(", ")}.`
    );
  }

  let cleanPayer = null;
  if (
    body.payerAddress !== undefined &&
    body.payerAddress !== null &&
    String(body.payerAddress).trim() !== ""
  ) {
    const rawPayer = String(body.payerAddress).trim();
    if (chain === "base") {
      if (!BASE_ADDRESS_RE.test(rawPayer)) {
        return errorResponse(
          400,
          "invalid_payer_address",
          "Base payerAddress must be 0x followed by 40 hex characters."
        );
      }
      cleanPayer = rawPayer.toLowerCase();
    } else {
      if (!SOLANA_ADDRESS_RE.test(rawPayer)) {
        return errorResponse(
          400,
          "invalid_payer_address",
          "Solana payerAddress must be a valid base58 public key (32–44 characters)."
        );
      }
      cleanPayer = rawPayer;
    }
  }

  const now = nowSec();
  const expiresAtUnix = now + CHECKOUT_TTL_SECONDS;
  const intentId = `pi_${randomHex(8)}`;
  const exactAmountMicros = Number(planObj.raw) + randomMicroSuffix();
  const exactAmountUsdc = formatExactUsdc(exactAmountMicros);
  const payload = {
    v: 1,
    id: intentId,
    chain,
    plan: planObj.id,
    exactAmountMicros,
    payerAddress: cleanPayer,
    iat: now,
    exp: expiresAtUnix,
    n: randomHex(8)
  };
  const checkoutToken = await signCheckoutToken(payload, checkoutSecret);

  return jsonResponse(
    {
      ok: true,
      checkoutToken,
      intentId,
      chain,
      plan: planObj.id,
      planName: planObj.name,
      days: planObj.days,
      receiver: chain === "base" ? PAY_BASE : PAY_SOL,
      usdcContract: chain === "base" ? USDC_BASE : USDC_SOL,
      exactAmountMicros,
      exactAmountUsdc,
      payerAddress: cleanPayer,
      createdAt: new Date(now * 1000).toISOString(),
      expiresAt: new Date(expiresAtUnix * 1000).toISOString(),
      expiresAtUnix
    },
    201,
    { "cache-control": "no-store" }
  );
}

async function handleActivate(request, env) {
  const checkoutSecret = getCheckoutSecret(env);
  const signingSecret = getSigningSecret(env);
  if (!checkoutSecret || !signingSecret) {
    return errorResponse(
      503,
      "signing_secret_missing",
      "Activation is not configured. Set the SIGNING_SECRET Worker secret."
    );
  }

  let body;
  try {
    body = await readJson(request);
  } catch (error) {
    return errorResponse(error.status || 400, error.code || "invalid_json", error.message);
  }

  const checkoutToken = typeof body.checkoutToken === "string" ? body.checkoutToken.trim() : "";
  if (!checkoutToken) {
    return errorResponse(
      400,
      "checkout_intent_required",
      "checkoutToken is required. Call POST /api/checkout first to generate a unique exact USDC amount."
    );
  }

  const now = nowSec();
  const verifiedCheckout = await verifyCheckoutToken(checkoutToken, checkoutSecret, now);
  if (!verifiedCheckout.ok) {
    return errorResponse(
      verifiedCheckout.status,
      verifiedCheckout.code,
      verifiedCheckout.message
    );
  }

  const intent = verifiedCheckout.payload;
  const planObj = verifiedCheckout.plan;
  const chain = intent.chain;
  if (body.chain !== undefined && body.chain !== null && String(body.chain).trim() !== "") {
    const providedChain = String(body.chain).trim().toLowerCase();
    if (providedChain !== chain) {
      return errorResponse(
        400,
        "chain_mismatch",
        `Provided chain '${providedChain}' does not match checkout token chain '${chain}'.`
      );
    }
  }

  const txHash = String(body.txHash || body.tx || "").trim();
  if (!txHash) {
    return errorResponse(400, "missing_tx_hash", "Provide the USDC transfer txHash.");
  }
  if (chain === "base" && !BASE_TX_RE.test(txHash)) {
    return errorResponse(
      400,
      "invalid_tx_hash",
      "Base transaction hash must be 0x followed by 64 hex characters."
    );
  }
  if (chain === "solana" && !SOLANA_TX_RE.test(txHash)) {
    return errorResponse(
      400,
      "invalid_tx_hash",
      "Solana signature must be base58 and 64–88 characters long."
    );
  }

  const hasKv = isKvBound(env);
  const replayKey = `tx:${chain}:${txHash.toLowerCase()}`;
  try {
    const seenRaw = await kvGet(env, replayKey);
    if (seenRaw) {
      return errorResponse(
        409,
        "tx_already_used",
        "This transaction has already been used to activate a CrossArb key."
      );
    }
  } catch {
    return errorResponse(
      503,
      "replay_check_unavailable",
      "Could not verify transaction replay state. Try again in a moment."
    );
  }

  const verifyOpts = {
    exactAmountMicros: intent.exactAmountMicros,
    minTimestamp: intent.iat - 15,
    maxTimestamp: intent.exp + 300,
    payerAddress: intent.payerAddress || null,
    now
  };

  let proof;
  try {
    proof =
      chain === "base"
        ? await verifyBasePayment(txHash, verifyOpts)
        : await verifySolanaPayment(txHash, verifyOpts);
  } catch {
    return errorResponse(
      502,
      "verification_error",
      "Could not verify this transaction right now. Try again."
    );
  }
  if (!proof.ok) {
    return errorResponse(proof.status, proof.code, proof.message, proof.details);
  }

  const tier = planObj.id === "pro30" ? "pro" : "pass";
  const days = planObj.days;
  const plan = `$${planObj.priceUsd} / ${days} days`;
  const issuedAt = now;
  const expires = issuedAt + days * 86400;
  const expiresAt = new Date(expires * 1000).toISOString();
  const amountUsdc = Number(proof.amountUsdc.toFixed(6));
  const payload = {
    v: 1,
    t: tier,
    exp: expires,
    iat: issuedAt,
    chain,
    tx: txHash.toLowerCase(),
    amt: amountUsdc,
    intent: intent.id
  };
  const apiKey = await signKey(payload, signingSecret);

  try {
    await kvPut(
      env,
      replayKey,
      JSON.stringify({
        at: issuedAt,
        exp: expires,
        expiresAt,
        expiresInDays: days,
        tier,
        plan,
        planId: planObj.id,
        intentId: intent.id,
        amountUsdc,
        exactAmountMicros: intent.exactAmountMicros,
        chain,
        txHash: proof.txHash,
        payerAddress: intent.payerAddress || null
      }),
      { expirationTtl: TX_MAX_AGE_SECONDS }
    );
  } catch {
    /* optional */
  }

  return jsonResponse(
    {
      ok: true,
      tier,
      plan,
      planId: planObj.id,
      intentId: intent.id,
      amountUsdc,
      exactAmountMicros: intent.exactAmountMicros,
      exactAmountUsdc: formatExactUsdc(intent.exactAmountMicros),
      chain,
      txHash: proof.txHash,
      apiKey,
      expiresAt,
      expiresInDays: days,
      usage: {
        authorization: `Bearer ${apiKey}`,
        endpoints: [
          "GET /api/pro/spreads",
          "GET /api/pro/alerts",
          "POST /api/pro/alerts",
          "POST /mcp"
        ]
      },
      replayProtection: Boolean(hasKv),
      replayed: false,
      note: "Store this key securely. It is stateless and valid until expiry."
    },
    200,
    { "cache-control": "no-store" }
  );
}

/* ------------------------------------------------------------------ */
/* Real-Time Push Alerts (Discord Webhooks + Telegram + Cron Dedup)    */
/* ------------------------------------------------------------------ */

const DISCORD_WEBHOOK_RE =
  /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/;
const TELEGRAM_CHAT_ID_RE = /^(?:-?\d{5,20}|@[A-Za-z0-9_]{5,32})$/;
const ALERT_SUB_PREFIX = "alert:sub:";
const ALERT_SEEN_PREFIX = "seen:";
const PUBLIC_SEEN_PREFIX = "seen:public:";
const PUBLIC_CHANNEL_LAST_TS_KEY = "public_channel_last_ts";
const SEEN_TTL_SECONDS = 6 * 3600;
const PUBLIC_CHANNEL_COOLDOWN_SECONDS = 3600;
const MAX_OPPS_PER_TICK = 10;
const MAX_ALERTS_PER_SUB_PER_TICK = 5;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function truncateText(text, max) {
  const str = String(text ?? "");
  if (str.length <= max) return str;
  return `${str.slice(0, Math.max(0, max - 1))}…`;
}

async function deriveSubId(apiKey) {
  return (await sha256Hex(apiKey)).slice(0, 16);
}

function validateAlertInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, status: 400, code: "invalid_payload", message: "Body must be a JSON object." };
  }

  const discordWebhookUrl =
    body.discordWebhookUrl === undefined || body.discordWebhookUrl === null
      ? ""
      : String(body.discordWebhookUrl).trim();
  const telegramChatId =
    body.telegramChatId === undefined || body.telegramChatId === null
      ? ""
      : String(body.telegramChatId).trim();

  if (discordWebhookUrl && !DISCORD_WEBHOOK_RE.test(discordWebhookUrl)) {
    return {
      ok: false,
      status: 400,
      code: "invalid_webhook_url",
      message:
        "discordWebhookUrl must match https://discord.com/api/webhooks/<id>/<token> (or discordapp.com)."
    };
  }

  if (telegramChatId && !TELEGRAM_CHAT_ID_RE.test(telegramChatId)) {
    return {
      ok: false,
      status: 400,
      code: "invalid_telegram_chat_id",
      message: "telegramChatId must be a numeric Telegram chat ID or @channel username."
    };
  }

  const enabled = body.enabled === undefined ? true : Boolean(body.enabled);
  if (!discordWebhookUrl && !telegramChatId) {
    return {
      ok: false,
      status: 400,
      code: "missing_destination",
      message: "Provide at least one alert destination: discordWebhookUrl or telegramChatId."
    };
  }

  const minGrossEdgePct =
    body.minGrossEdgePct === undefined || body.minGrossEdgePct === ""
      ? 0.5
      : Number(body.minGrossEdgePct);
  if (!Number.isFinite(minGrossEdgePct) || minGrossEdgePct < -50 || minGrossEdgePct > 100) {
    return {
      ok: false,
      status: 400,
      code: "invalid_min_gross_edge",
      message: "minGrossEdgePct must be a valid percentage."
    };
  }

  const minMidSpreadPct =
    body.minMidSpreadPct === undefined || body.minMidSpreadPct === ""
      ? 2.0
      : Number(body.minMidSpreadPct);
  if (!Number.isFinite(minMidSpreadPct) || minMidSpreadPct < 0 || minMidSpreadPct > 100) {
    return {
      ok: false,
      status: 400,
      code: "invalid_min_mid_spread",
      message: "minMidSpreadPct must be between 0 and 100."
    };
  }

  const minConfidence =
    body.minConfidence === undefined || body.minConfidence === ""
      ? 75
      : Number(body.minConfidence);
  if (!Number.isFinite(minConfidence) || minConfidence < 65 || minConfidence > 100) {
    return {
      ok: false,
      status: 400,
      code: "invalid_min_confidence",
      message: "minConfidence must be between 65 and 100."
    };
  }

  const onlyArbs = Boolean(body.onlyArbs);
  const query =
    body.query === undefined || body.query === null
      ? ""
      : String(body.query).trim().slice(0, 100);

  return {
    ok: true,
    config: {
      discordWebhookUrl: discordWebhookUrl || null,
      telegramChatId: telegramChatId || null,
      minGrossEdgePct: round2(minGrossEdgePct),
      minMidSpreadPct: round2(minMidSpreadPct),
      minConfidence: Math.round(minConfidence),
      onlyArbs,
      query,
      enabled
    }
  };
}

function matchesAlertSubscription(opp, sub) {
  if (!sub || sub.enabled === false) return false;
  const minConf = Number.isFinite(Number(sub.minConfidence)) ? Number(sub.minConfidence) : 75;
  if (Number(opp.matchConfidence || 0) < minConf) return false;

  const minGross = Number.isFinite(Number(sub.minGrossEdgePct)) ? Number(sub.minGrossEdgePct) : 0.5;
  const minSpread = Number.isFinite(Number(sub.minMidSpreadPct)) ? Number(sub.minMidSpreadPct) : 2.0;

  const passesArb = opp.isPureArb && Number(opp.grossEdgePct || 0) >= minGross;
  const passesDiv = !sub.onlyArbs && Number(opp.midSpreadPct || 0) >= minSpread;
  if (!passesArb && !passesDiv) return false;

  const query = String(sub.query || "").trim().toLowerCase();
  if (query) {
    const haystack = `${opp.title || ""} ${opp.category || ""} ${opp.kalshi?.ticker || ""} ${opp.polymarket?.slug || ""}`.toLowerCase();
    if (!haystack.includes(query)) return false;
  }
  return true;
}

function embedColorForOpp(opp) {
  if (opp.isNetArb) return 0x34f5a6; // emerald net arb
  if (opp.isPureArb) return 0xfbbf24; // gold gross arb
  return 0x60a5fa; // divergence azure
}

export function formatDiscordEmbed(opp, { isTest = false, baseUrl = BASE_URL } = {}) {
  const prefix = isTest ? "[TEST] " : "";
  const badge = opp.isNetArb
    ? `NET ARB +${opp.netEdgePct.toFixed(2)}%`
    : opp.isPureArb
      ? `GROSS ARB +${opp.grossEdgePct.toFixed(2)}%`
      : `DIVERGENCE ${opp.midSpreadPct.toFixed(1)}%`;
  const aprText = opp.annualizedApr != null ? `${opp.annualizedApr.toFixed(1)}% APR` : "n/a";
  const daysText = opp.daysToClose != null ? `${opp.daysToClose}d` : "n/a";

  return {
    username: "CrossArb Scanner",
    embeds: [
      {
        title: `${prefix}[${badge}] ${truncateText(opp.title, 180)}`,
        url: opp.polymarket?.url || baseUrl,
        description: `**${opp.directionLabel}** · Confidence **${opp.matchConfidence}%** (\`${opp.matchedBy}\`)\n[Polymarket](${opp.polymarket?.url || baseUrl}) · [Kalshi (${opp.kalshi?.ticker || "market"})](${opp.kalshi?.url || baseUrl}) · [CrossArb Desk](${baseUrl})`,
        color: embedColorForOpp(opp),
        fields: [
          {
            name: `Polymarket (${opp.polyLegOutcome} Ask)`,
            value: `$${Number(opp.polyLegPrice).toFixed(3)}`,
            inline: true
          },
          {
            name: `Kalshi (${opp.kalshiLegOutcome} Ask)`,
            value: `$${Number(opp.kalshiLegPrice).toFixed(3)}`,
            inline: true
          },
          {
            name: "Combined Cost",
            value: `$${Number(opp.bestCost).toFixed(3)} (Fee $${Number(opp.estimatedFee).toFixed(2)})`,
            inline: true
          },
          {
            name: "Gross / Net Edge",
            value: `${opp.grossEdgePct >= 0 ? "+" : ""}${opp.grossEdgePct.toFixed(2)}% / ${opp.netEdgePct >= 0 ? "+" : ""}${opp.netEdgePct.toFixed(2)}%`,
            inline: true
          },
          {
            name: "Mid Spread",
            value: `${opp.midSpreadPct.toFixed(2)}%`,
            inline: true
          },
          {
            name: "Horizon / APR",
            value: `${daysText} · ${aprText}`,
            inline: true
          }
        ],
        footer: {
          text: `CrossArb v${VERSION} · ${baseUrl} · Verify UMA vs Kalshi rules before trading`
        },
        timestamp: new Date().toISOString()
      }
    ]
  };
}

export function formatTelegramHtml(
  opp,
  { isTest = false, publicChannel = false, baseUrl = BASE_URL } = {}
) {
  const badge = opp.isNetArb
    ? `NET ARB +${opp.netEdgePct.toFixed(2)}%`
    : opp.isPureArb
      ? `GROSS ARB +${opp.grossEdgePct.toFixed(2)}%`
      : `DIVERGENCE ${opp.midSpreadPct.toFixed(1)}%`;
  const lines = [
    `${isTest ? "[TEST] " : ""}⚡ <b>CROSSARB · ${escapeHtml(badge)}</b>`,
    `<b>${escapeHtml(truncateText(opp.title, 200))}</b>`,
    `🧭 <b>${escapeHtml(opp.directionLabel)}</b>`,
    `💵 Poly ${escapeHtml(opp.polyLegOutcome)}: <code>$${Number(opp.polyLegPrice).toFixed(3)}</code> · Kalshi ${escapeHtml(opp.kalshiLegOutcome)}: <code>$${Number(opp.kalshiLegPrice).toFixed(3)}</code>`,
    `🧮 Cost: <code>$${Number(opp.bestCost).toFixed(3)}</code> (est. fee <code>$${Number(opp.estimatedFee).toFixed(2)}</code>) · Gross <b>${opp.grossEdgePct >= 0 ? "+" : ""}${opp.grossEdgePct.toFixed(2)}%</b> · Net <b>${opp.netEdgePct >= 0 ? "+" : ""}${opp.netEdgePct.toFixed(2)}%</b>`,
    `📐 Mid Spread: <code>${opp.midSpreadPct.toFixed(2)}%</code> · Confidence: <b>${opp.matchConfidence}%</b> (<code>${escapeHtml(opp.matchedBy)}</code>)`
  ];
  if (publicChannel) {
    lines.push("");
    lines.push(`Real-time Discord/TG alerts + Pro API ($7/wk USDC): ${baseUrl}`);
  } else {
    lines.push(
      `🔗 <a href="${escapeHtml(opp.polymarket?.url || baseUrl)}">Polymarket</a> · <a href="${escapeHtml(opp.kalshi?.url || baseUrl)}">Kalshi</a> · <a href="${escapeHtml(baseUrl)}">CrossArb</a>`
    );
  }
  return lines.join("\n");
}

async function sendDiscordWebhook(webhookUrl, opp, { isTest = false, baseUrl = BASE_URL } = {}) {
  if (!DISCORD_WEBHOOK_RE.test(String(webhookUrl || ""))) {
    return { channel: "discord", delivered: false, httpStatus: null, error: "Invalid Discord webhook URL" };
  }
  const payload = formatDiscordEmbed(opp, { isTest, baseUrl });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await globalThis.fetch(webhookUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": USER_AGENT
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!response.ok) {
      let detail = "";
      try {
        detail = (await response.text()).slice(0, 160);
      } catch {
        /* ignore */
      }
      return {
        channel: "discord",
        delivered: false,
        httpStatus: response.status,
        error: detail || `Discord HTTP ${response.status}`
      };
    }
    return { channel: "discord", delivered: true, httpStatus: response.status };
  } catch (error) {
    return {
      channel: "discord",
      delivered: false,
      httpStatus: null,
      error: String(error?.message || error).slice(0, 160)
    };
  } finally {
    clearTimeout(timer);
  }
}

async function sendTelegramMessage(botToken, chatId, html) {
  if (!botToken) {
    return {
      channel: "telegram",
      delivered: false,
      httpStatus: null,
      error: "CROSSARB_TG_BOT_TOKEN is not configured on this deployment."
    };
  }
  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await globalThis.fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": USER_AGENT
      },
      body: JSON.stringify({
        chat_id: chatId,
        text: html,
        parse_mode: "HTML",
        disable_web_page_preview: true
      }),
      signal: controller.signal
    });
    if (!response.ok) {
      let detail = "";
      try {
        detail = (await response.text()).slice(0, 160);
      } catch {
        /* ignore */
      }
      return {
        channel: "telegram",
        delivered: false,
        httpStatus: response.status,
        error: detail || `Telegram HTTP ${response.status}`
      };
    }
    return { channel: "telegram", delivered: true, httpStatus: response.status };
  } catch (error) {
    return {
      channel: "telegram",
      delivered: false,
      httpStatus: null,
      error: String(error?.message || error).slice(0, 160)
    };
  } finally {
    clearTimeout(timer);
  }
}

async function dispatchAlertToSubscriber(sub, opp, env, { isTest = false } = {}) {
  const baseUrl = env.PUBLIC_BASE_URL || BASE_URL;
  const results = [];
  if (sub.discordWebhookUrl) {
    results.push(await sendDiscordWebhook(sub.discordWebhookUrl, opp, { isTest, baseUrl }));
  }
  if (sub.telegramChatId) {
    const html = formatTelegramHtml(opp, { isTest, publicChannel: false, baseUrl });
    results.push(await sendTelegramMessage(env.CROSSARB_TG_BOT_TOKEN, sub.telegramChatId, html));
  }
  return results;
}

async function handleGetProAlerts(request, env) {
  const auth = await authenticate(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);

  const subId = await deriveSubId(auth.key);
  let raw;
  try {
    raw = await kvGet(env, `${ALERT_SUB_PREFIX}${subId}`);
  } catch {
    return errorResponse(
      503,
      "kv_unavailable",
      "Alert storage is temporarily unavailable. Try again in a moment."
    );
  }
  let alert = null;
  if (raw) {
    try {
      alert = JSON.parse(raw);
    } catch {
      alert = null;
    }
  }
  return jsonResponse({
    ok: true,
    subId,
    configured: Boolean(alert),
    storage: storageMode(env),
    telegramBotAvailable: Boolean(env.CROSSARB_TG_BOT_TOKEN),
    expiresAt: new Date(auth.payload.exp * 1000).toISOString(),
    alert
  });
}

async function handleSaveProAlerts(request, env) {
  const auth = await authenticate(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);

  let body;
  try {
    body = await readJson(request);
  } catch (error) {
    return errorResponse(error.status || 400, error.code || "invalid_json", error.message);
  }

  const validated = validateAlertInput(body);
  if (!validated.ok) {
    return errorResponse(validated.status, validated.code, validated.message);
  }

  const subId = await deriveSubId(auth.key);
  const now = nowSec();
  const ttl = Math.max(60, auth.payload.exp - now);
  const record = {
    subId,
    ...validated.config,
    tier: auth.payload.t,
    exp: auth.payload.exp,
    updatedAt: now
  };
  try {
    await kvPut(env, `${ALERT_SUB_PREFIX}${subId}`, record, { expirationTtl: ttl });
  } catch {
    return errorResponse(
      503,
      "kv_unavailable",
      "Alert storage is temporarily unavailable. Try again in a moment."
    );
  }

  return jsonResponse({
    ok: true,
    subId,
    configured: true,
    storage: storageMode(env),
    telegramBotAvailable: Boolean(env.CROSSARB_TG_BOT_TOKEN),
    expiresAt: new Date(auth.payload.exp * 1000).toISOString(),
    alert: record
  });
}

async function handleDeleteProAlerts(request, env) {
  const auth = await authenticate(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);

  const subId = await deriveSubId(auth.key);
  try {
    await kvDelete(env, `${ALERT_SUB_PREFIX}${subId}`);
  } catch {
    return errorResponse(
      503,
      "kv_unavailable",
      "Alert storage is temporarily unavailable. Try again in a moment."
    );
  }
  return jsonResponse({
    ok: true,
    subId,
    deleted: true,
    storage: storageMode(env)
  });
}

async function handleTestProAlerts(request, env) {
  const auth = await authenticate(request, env);
  if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);

  const subId = await deriveSubId(auth.key);
  let raw;
  try {
    raw = await kvGet(env, `${ALERT_SUB_PREFIX}${subId}`);
  } catch {
    return errorResponse(
      503,
      "kv_unavailable",
      "Alert storage is temporarily unavailable. Try again in a moment."
    );
  }
  if (!raw) {
    return errorResponse(
      404,
      "alert_not_configured",
      "Save a Discord webhook URL or Telegram chat ID via POST /api/pro/alerts before sending a test alert."
    );
  }

  let sub;
  try {
    sub = JSON.parse(raw);
  } catch {
    return errorResponse(500, "corrupt_alert_config", "Stored alert config could not be read.");
  }

  const testOpp = {
    id: `test:${subId}`,
    title: "CrossArb Test Alert — Will the Fed increase interest rates by 25 bps after the January 2027 meeting?",
    category: "macro",
    opportunityType: "ARB_GROSS",
    tags: ["ARB", "FEE_SENSITIVE"],
    isPureArb: true,
    isNetArb: false,
    isDivergence: false,
    direction: "KALSHI_YES_POLY_NO",
    directionLabel: "Buy Kalshi YES + Poly NO",
    polyLegOutcome: "NO",
    polyLegPrice: 0.25,
    kalshiLegOutcome: "YES",
    kalshiLegPrice: 0.74,
    bestCost: 0.99,
    estimatedFee: 0.02,
    netCost: 1.01,
    grossProfit: 0.01,
    grossEdgePct: 1.01,
    netProfit: -0.01,
    netEdgePct: -0.99,
    midSpreadPct: 1.5,
    daysToClose: 45,
    annualizedApr: 8.19,
    matchConfidence: 98,
    matchedBy: "exact_fed_bucket",
    polymarket: { url: "https://polymarket.com" },
    kalshi: { ticker: "KXFEDDECISION-27JAN-H25", url: "https://kalshi.com/markets/kxfeddecision" }
  };

  const results = await dispatchAlertToSubscriber(sub, testOpp, env, { isTest: true });
  const delivered = results.some((r) => r.delivered);
  const primary = results.find((r) => r.delivered) || results[0] || { httpStatus: null };

  return jsonResponse(
    {
      ok: delivered,
      subId,
      delivered,
      httpStatus: primary.httpStatus ?? null,
      results
    },
    delivered ? 200 : 502
  );
}

export async function scheduled(event = {}, env = {}, ctx = {}) {
  const now = nowSec();
  const baseUrl = env.PUBLIC_BASE_URL || BASE_URL;
  const summary = {
    ok: true,
    now,
    storage: storageMode(env),
    pairsScanned: 0,
    activeSubscribers: 0,
    expiredSkipped: 0,
    alertsSent: 0,
    duplicatesSkipped: 0,
    publicChannelPosted: false,
    publicChannelRateLimited: false,
    errors: []
  };

  let snapshot;
  try {
    snapshot = await loadSnapshot(env);
    const nowMs = Date.now();
    snapshotCache = {
      at: nowMs,
      data: snapshot,
      promise: null,
      lastKvWriteAt: nowMs
    };
    await writeKvSnapshot(env, snapshot);
  } catch (error) {
    summary.ok = false;
    summary.errors.push(`snapshot: ${String(error?.message || error).slice(0, 160)}`);
    return summary;
  }

  const opps = Array.isArray(snapshot?.opportunities) ? snapshot.opportunities : [];
  summary.pairsScanned = opps.length;

  const noteKvError = (label, error) => {
    summary.ok = false;
    summary.errors.push(`kv_${label}: ${String(error?.message || error).slice(0, 120)}`);
  };

  let subKeys = [];
  try {
    subKeys = await kvListKeys(env, ALERT_SUB_PREFIX);
  } catch (error) {
    noteKvError("list", error);
  }
  const activeSubs = [];
  for (const key of subKeys) {
    let raw;
    try {
      raw = await kvGet(env, key);
    } catch (error) {
      noteKvError("get", error);
      continue;
    }
    if (!raw) continue;
    let sub;
    try {
      sub = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!Number.isFinite(Number(sub.exp)) || Number(sub.exp) <= now) {
      summary.expiredSkipped += 1;
      continue;
    }
    if (sub.enabled === false) continue;
    if (!sub.discordWebhookUrl && !sub.telegramChatId) continue;
    activeSubs.push(sub);
  }
  summary.activeSubscribers = activeSubs.length;

  if (activeSubs.length > 0 && opps.length > 0) {
    const perSubSent = new Map();
    let processed = 0;

    for (const opp of opps) {
      if (processed >= MAX_OPPS_PER_TICK) break;
      const matchingSubs = activeSubs.filter((sub) => {
        const sentCount = perSubSent.get(sub.subId) || 0;
        if (sentCount >= MAX_ALERTS_PER_SUB_PER_TICK) return false;
        return matchesAlertSubscription(opp, sub);
      });
      if (!matchingSubs.length) continue;

      const seenKey = `${ALERT_SEEN_PREFIX}${opp.id}`;
      let seen = false;
      try {
        seen = Boolean(await kvGet(env, seenKey));
      } catch (error) {
        noteKvError("get", error);
        continue;
      }
      if (seen) {
        summary.duplicatesSkipped += 1;
        continue;
      }

      let sentForOpp = 0;
      for (const sub of matchingSubs) {
        const results = await dispatchAlertToSubscriber(sub, opp, env, { isTest: false });
        for (const res of results) {
          if (res.delivered) {
            sentForOpp += 1;
            summary.alertsSent += 1;
            perSubSent.set(sub.subId, (perSubSent.get(sub.subId) || 0) + 1);
          } else if (res.error) {
            summary.errors.push(`${sub.subId}:${res.channel}: ${res.error}`);
          }
        }
      }

      if (sentForOpp > 0) {
        try {
          await kvPut(env, seenKey, String(now), { expirationTtl: SEEN_TTL_SECONDS });
        } catch (error) {
          noteKvError("put", error);
        }
        processed += 1;
      }
    }
  }

  // Optional public Telegram channel funnel (max 1 post per 60m)
  if (env.PUBLIC_TG_CHANNEL_ID && env.CROSSARB_TG_BOT_TOKEN && opps.length > 0) {
    let lastTsRaw;
    try {
      lastTsRaw = await kvGet(env, PUBLIC_CHANNEL_LAST_TS_KEY);
    } catch (error) {
      noteKvError("get", error);
      return summary;
    }
    const lastTs = lastTsRaw ? Number(lastTsRaw) : 0;
    if (lastTs && now - lastTs < PUBLIC_CHANNEL_COOLDOWN_SECONDS) {
      summary.publicChannelRateLimited = true;
    } else {
      for (const opp of opps) {
        if (!opp.isPureArb && opp.midSpreadPct < 3.0) continue;
        const pubSeenKey = `${PUBLIC_SEEN_PREFIX}${opp.id}`;
        let pubSeen = false;
        try {
          pubSeen = Boolean(await kvGet(env, pubSeenKey));
        } catch (error) {
          noteKvError("get", error);
          break;
        }
        if (pubSeen) continue;
        const html = formatTelegramHtml(opp, { isTest: false, publicChannel: true, baseUrl });
        const res = await sendTelegramMessage(
          env.CROSSARB_TG_BOT_TOKEN,
          env.PUBLIC_TG_CHANNEL_ID,
          html
        );
        if (res.delivered) {
          summary.publicChannelPosted = true;
          try {
            await kvPut(env, PUBLIC_CHANNEL_LAST_TS_KEY, String(now), { expirationTtl: 24 * 3600 });
            await kvPut(env, pubSeenKey, String(now), { expirationTtl: SEEN_TTL_SECONDS });
          } catch (error) {
            noteKvError("put", error);
          }
        } else if (res.error) {
          summary.errors.push(`public_channel: ${res.error}`);
        }
        break;
      }
    }
  }

  return summary;
}

/* ------------------------------------------------------------------ */
/* HTTP Spreads API & CSV Export                                       */
/* ------------------------------------------------------------------ */

function intParam(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function filterOpportunities(opps, params) {
  const tab = String(params.get("tab") || params.get("type") || "all").trim().toLowerCase();
  const category = String(params.get("category") || "").trim().toLowerCase();
  const query = String(params.get("query") || "").trim().toLowerCase();
  const minConfidence = Number(params.get("minConfidence") || 0) || 0;
  const minGrossEdgeRaw = params.get("minGrossEdge");
  const minNetEdgeRaw = params.get("minNetEdge");
  const minMidSpread = Number(params.get("minMidSpread") || 0) || 0;

  return opps.filter((o) => {
    if (tab === "arb" || tab === "arbs" || tab === "pure_arb") {
      if (!o.isPureArb) return false;
    } else if (tab === "net_arb") {
      if (!o.isNetArb) return false;
    } else if (tab === "divergence" || tab === "divergences") {
      if (!o.isDivergence) return false;
    }
    if (category && o.category !== category) return false;
    if (minConfidence && o.matchConfidence < minConfidence) return false;
    if (minGrossEdgeRaw !== null && minGrossEdgeRaw !== "" && Number.isFinite(Number(minGrossEdgeRaw))) {
      if (o.grossEdgePct < Number(minGrossEdgeRaw)) return false;
    }
    if (minNetEdgeRaw !== null && minNetEdgeRaw !== "" && Number.isFinite(Number(minNetEdgeRaw))) {
      if (o.netEdgePct < Number(minNetEdgeRaw)) return false;
    }
    if (minMidSpread && o.midSpreadPct < minMidSpread) return false;
    if (query) {
      const hay = `${o.title} ${o.category} ${o.matchedBy} ${o.kalshi?.ticker || ""} ${o.polymarket?.slug || ""}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

function csvCell(value) {
  const str = String(value ?? "");
  if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

function csvResponse(opps) {
  const cols = [
    "rank",
    "opportunityType",
    "category",
    "title",
    "directionLabel",
    "polyLegOutcome",
    "polyLegPrice",
    "kalshiLegOutcome",
    "kalshiLegPrice",
    "bestCost",
    "estimatedFee",
    "netCost",
    "grossEdgePct",
    "netEdgePct",
    "midSpreadPct",
    "daysToClose",
    "annualizedApr",
    "matchConfidence",
    "matchedBy",
    "kalshiTicker",
    "polymarketUrl",
    "kalshiUrl"
  ];
  const rows = [cols.join(",")];
  for (const o of opps) {
    const vals = {
      ...o,
      kalshiTicker: o.kalshi?.ticker || "",
      polymarketUrl: o.polymarket?.url || "",
      kalshiUrl: o.kalshi?.url || ""
    };
    rows.push(cols.map((c) => csvCell(vals[c])).join(","));
  }
  const date = new Date().toISOString().slice(0, 10);
  return new Response(rows.join("\n"), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="crossarb-spreads-${date}.csv"`,
      "cache-control": "no-store",
      ...CORS
    }
  });
}

async function handleSpreads(request, env, { pro = false, ctx = null } = {}) {
  const url = new URL(request.url);
  let auth = null;
  if (pro) {
    auth = await authenticate(request, env);
    if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);
  }

  let snapshot;
  try {
    snapshot = await getSnapshot(env, ctx);
  } catch (error) {
    return errorResponse(
      502,
      "upstream_unavailable",
      "Polymarket or Kalshi public data is temporarily unavailable. Try again in a moment.",
      { detail: String(error?.message || error).slice(0, 180) }
    );
  }

  const limit = pro
    ? intParam(url.searchParams.get("limit"), 100, 1, 100)
    : intParam(url.searchParams.get("limit"), 10, 1, 10);

  let matched;
  if (pro) {
    matched = filterOpportunities(snapshot.opportunities, url.searchParams);
  } else {
    const freeParams = new URLSearchParams();
    const tab = url.searchParams.get("tab") || url.searchParams.get("type");
    if (tab) freeParams.set("tab", tab);
    const query = url.searchParams.get("query");
    if (query) freeParams.set("query", query);
    matched = filterOpportunities(snapshot.opportunities, freeParams);
  }

  const selected = matched.slice(0, limit);
  const format = String(url.searchParams.get("format") || "json").toLowerCase();
  if (pro && format === "csv") {
    return csvResponse(selected);
  }

  const body = {
    ok: true,
    service: SERVICE,
    version: VERSION,
    tier: pro ? auth.payload.t : "free",
    fetchedAt: snapshot.fetchedAt,
    elapsedMs: snapshot.elapsedMs,
    stats: {
      ...snapshot.stats,
      matched: matched.length,
      returned: selected.length,
      available: snapshot.opportunities.length
    },
    sources: snapshot.sources,
    count: selected.length,
    opportunities: selected,
    disclaimer:
      "Public read-only cross-venue prediction market analytics. Verify UMA vs Kalshi resolution rules before trading. Not financial advice."
  };

  if (pro) {
    body.key = {
      tier: auth.payload.t,
      chain: auth.payload.chain || null,
      issuedAt: auth.payload.iat ? new Date(auth.payload.iat * 1000).toISOString() : null,
      expiresAt: new Date(auth.payload.exp * 1000).toISOString()
    };
  } else {
    body.upgrade = {
      message: "Free tier returns top 10 matched opportunities. Unlock up to 100 pairs, CSV export, and real-time Discord/TG push alerts with Base/Solana USDC.",
      plans: PLANS,
      checkout: "POST /api/checkout with { chain, plan, payerAddress? }",
      activate: "POST /api/activate with { checkoutToken, txHash }",
      proEndpoint: "GET /api/pro/spreads"
    };
  }

  return jsonResponse(body, 200, {
    "cache-control": pro ? "no-store" : "public, max-age=15"
  });
}

/* ------------------------------------------------------------------ */
/* x402 v2+v1 Pay-Per-Call Micro-Payment Endpoint & Discovery         */
/* ------------------------------------------------------------------ */

function makeSafeFetch(fetchImpl) {
  if (typeof fetchImpl === "function") {
    return (...args) => fetchImpl(...args);
  }
  return (...args) => globalThis.fetch(...args);
}

function x402Base64EncodeUtf8(text) {
  const bytes = new TextEncoder().encode(String(text));
  let binary = "";
  const chunk = 0x2000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function x402Base64DecodeUtf8(value) {
  const binary = atob(String(value || "").trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function x402Base64Json(obj) {
  return x402Base64EncodeUtf8(JSON.stringify(obj));
}

function x402DecodeJsonBase64(raw) {
  return JSON.parse(x402Base64DecodeUtf8(raw));
}

async function x402FetchJson(fetchImpl, url, init = {}, timeoutMs = 10000) {
  const doFetch = makeSafeFetch(fetchImpl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("timeout"), timeoutMs);
  try {
    const res = await doFetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

function extractX402SolanaFeePayer(supported) {
  const kinds = Array.isArray(supported?.kinds) ? supported.kinds : [];
  const v2 = kinds.find(
    (k) =>
      k &&
      k.x402Version === 2 &&
      k.scheme === "exact" &&
      k.network === X402_SOL_NETWORK_V2 &&
      typeof k.extra?.feePayer === "string" &&
      k.extra.feePayer.trim()
  );
  if (v2) return v2.extra.feePayer.trim();
  const v1 = kinds.find(
    (k) =>
      k &&
      k.x402Version === 1 &&
      k.scheme === "exact" &&
      k.network === X402_SOL_NETWORK_V1 &&
      typeof k.extra?.feePayer === "string" &&
      k.extra.feePayer.trim()
  );
  if (v1) return v1.extra.feePayer.trim();
  return null;
}

export async function getX402FeePayer(fetchImpl, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  if (!options.force && x402FeePayerCache.value && x402FeePayerCache.expiresAt > nowMs) {
    return { feePayer: x402FeePayerCache.value, source: "cache" };
  }
  const facilitator = String(options.facilitatorUrl || X402_FACILITATOR_URL).replace(/\/+$/, "");
  try {
    const res = await x402FetchJson(
      fetchImpl,
      `${facilitator}/supported`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": USER_AGENT
        }
      },
      5000
    );
    const feePayer = res.ok ? extractX402SolanaFeePayer(res.json) : null;
    if (feePayer) {
      x402FeePayerCache = { value: feePayer, expiresAt: nowMs + X402_FEE_PAYER_TTL_MS };
      return { feePayer, source: "live" };
    }
  } catch {
    // Fall through to cached or static fallback feePayer.
  }
  return {
    feePayer: x402FeePayerCache.value || X402_FALLBACK_FEE_PAYER,
    source: x402FeePayerCache.value ? "stale-cache" : "fallback"
  };
}

function buildX402Accept(resourceUrl, feePayer, chain, version = 2) {
  const description = X402_PRODUCT_DESCRIPTION;
  const atomic = X402_PRICE_ATOMIC;
  if (chain === "base") {
    if (version === 1) {
      return {
        scheme: "exact",
        network: X402_BASE_NETWORK_V1,
        maxAmountRequired: atomic,
        resource: resourceUrl,
        description,
        mimeType: "application/json",
        payTo: PAY_BASE,
        maxTimeoutSeconds: X402_MAX_TIMEOUT_SECONDS,
        asset: USDC_BASE,
        extra: { ...X402_BASE_ASSET_EXTRA }
      };
    }
    return {
      scheme: "exact",
      network: X402_BASE_NETWORK_V2,
      amount: atomic,
      asset: USDC_BASE,
      payTo: PAY_BASE,
      maxTimeoutSeconds: X402_MAX_TIMEOUT_SECONDS,
      extra: {
        ...X402_BASE_ASSET_EXTRA,
        mimeType: "application/json",
        resource: resourceUrl,
        description
      }
    };
  }
  if (version === 1) {
    return {
      scheme: "exact",
      network: X402_SOL_NETWORK_V1,
      maxAmountRequired: atomic,
      resource: resourceUrl,
      description,
      mimeType: "application/json",
      payTo: PAY_SOL,
      maxTimeoutSeconds: X402_MAX_TIMEOUT_SECONDS,
      asset: USDC_SOL,
      extra: { feePayer }
    };
  }
  return {
    scheme: "exact",
    network: X402_SOL_NETWORK_V2,
    amount: atomic,
    asset: USDC_SOL,
    payTo: PAY_SOL,
    maxTimeoutSeconds: X402_MAX_TIMEOUT_SECONDS,
    extra: {
      feePayer,
      mimeType: "application/json",
      resource: resourceUrl,
      description
    }
  };
}

function buildX402ChallengePayload(resourceUrl, feePayer) {
  const description = X402_PRODUCT_DESCRIPTION;
  const baseAccept = buildX402Accept(resourceUrl, feePayer, "base", 2);
  const solanaAccept = buildX402Accept(resourceUrl, feePayer, "solana", 2);
  return {
    x402Version: 2,
    error: "Payment required",
    resource: {
      url: resourceUrl,
      description,
      mimeType: "application/json"
    },
    accepts: [baseAccept, solanaAccept],
    extensions: {
      bazaar: {
        info: {
          input: { type: "http", method: "GET", queryParams: { limit: "25", tab: "all" } },
          output: { type: "json", example: { tier: "pro", count: 25, opportunities: [{ pair: "Polymarket vs Kalshi", netSpreadBps: 185, aprPct: 42.5 }] } }
        },
        schema: {
          $schema: "https://json-schema.org/draft/2020-12/schema",
          type: "object",
          properties: {
            input: { type: "object", properties: { type: { const: "http" }, method: { enum: ["GET"] } }, required: ["type", "method"] },
            output: { type: "object", properties: { type: { const: "json" } }, required: ["type"] }
          },
          required: ["input"]
        }
      }
    }
  };
}

function normalizeX402PayloadNetwork(paymentPayload) {
  const raw = paymentPayload?.network ?? paymentPayload?.accepted?.network ?? null;
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  const lower = s.toLowerCase();
  if (lower === X402_BASE_NETWORK_V1 || lower === X402_BASE_NETWORK_V2) {
    return "base";
  }
  if (lower === X402_SOL_NETWORK_V1 || s === X402_SOL_NETWORK_V2) {
    return "solana";
  }
  return null;
}

function detectX402Version(headerName, paymentPayload) {
  if (paymentPayload?.x402Version === 1) return 1;
  if (paymentPayload?.x402Version === 2) return 2;
  return headerName === "X-PAYMENT" ? 1 : 2;
}

function x402ReplayMemSeen(key) {
  const entry = x402ReplayStore.get(key);
  if (!entry) return false;
  if (entry.exp <= Date.now()) {
    x402ReplayStore.delete(key);
    return false;
  }
  return true;
}

function x402ReplayMemPut(key) {
  const nowMs = Date.now();
  if (x402ReplayStore.size > 512) {
    for (const [k, v] of x402ReplayStore.entries()) {
      if (v.exp <= nowMs) x402ReplayStore.delete(k);
    }
  }
  x402ReplayStore.set(key, { exp: nowMs + X402_REPLAY_TTL_SECONDS * 1000 });
}

async function x402ReplaySeen(env, key) {
  if (x402ReplayMemSeen(key)) return true;
  try {
    const stored = await kvGet(env, key);
    return Boolean(stored);
  } catch {
    // Degrade to in-memory replay protection if KV is unavailable.
    return false;
  }
}

async function x402ReplayRecord(env, key) {
  x402ReplayMemPut(key);
  try {
    await kvPut(
      env,
      key,
      JSON.stringify({ at: nowSec(), exp: nowSec() + X402_REPLAY_TTL_SECONDS }),
      { expirationTtl: X402_REPLAY_TTL_SECONDS }
    );
  } catch {
    // In-memory replay protection still holds if KV is unavailable.
  }
}

async function handleX402Discovery(request, env, options = {}) {
  const reqUrl = new URL(request.url);
  const publicBase = (env?.PUBLIC_BASE_URL || reqUrl.origin || BASE_URL).replace(/\/+$/, "");
  const resourceUrl = `${publicBase}${X402_RESOURCE_PATH}`;
  const fee = await getX402FeePayer(options.fetchImpl, options);
  const baseAccept = buildX402Accept(resourceUrl, fee.feePayer, "base", 2);
  const solanaAccept = buildX402Accept(resourceUrl, fee.feePayer, "solana", 2);

  return jsonResponse(
    {
      version: 1,
      x402Version: 2,
      kind: "resource-server",
      service: SERVICE,
      name: "CrossArb",
      serviceVersion: VERSION,
      description:
        "Pay-per-call x402 USDC micro-payment access to the full CrossArb Pro cross-venue arbitrage dataset ($0.01 per call) on Base Mainnet and Solana Mainnet.",
      facilitator: X402_FACILITATOR_URL,
      feePayer: fee.feePayer,
      scheme: "exact",
      maxTimeoutSeconds: X402_MAX_TIMEOUT_SECONDS,
      networks: [
        X402_BASE_NETWORK_V2,
        X402_SOL_NETWORK_V2,
        X402_BASE_NETWORK_V1,
        X402_SOL_NETWORK_V1
      ],
      payToByChain: {
        base: PAY_BASE,
        solana: PAY_SOL
      },
      assetsByChain: {
        base: USDC_BASE,
        solana: USDC_SOL
      },
      headers: {
        paymentSignature: "PAYMENT-SIGNATURE",
        legacyPayment: "X-PAYMENT",
        paymentRequired: "PAYMENT-REQUIRED",
        paymentResponse: "PAYMENT-RESPONSE",
        legacyPaymentResponse: "X-PAYMENT-RESPONSE"
      },
      resources: [resourceUrl],
      endpoints: [
        {
          id: "x402-arbs",
          name: "CrossArb Pro Cross-Venue Arbitrage Dataset",
          method: "GET",
          url: resourceUrl,
          description: X402_PRODUCT_DESCRIPTION,
          price: {
            amountAtomic: X402_PRICE_ATOMIC,
            amountUsd: X402_PRICE_USD.toFixed(2),
            asset: "USDC",
            decimals: USDC_DECIMALS
          },
          accepts: [baseAccept, solanaAccept]
        }
      ],
      instructions:
        "GET /api/x402/arbs without a PAYMENT-SIGNATURE header to receive HTTP 402 + base64 PAYMENT-REQUIRED challenge. Sign the Base (eip155:8453) or Solana (solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp) USDC payment ($0.01) and retry with PAYMENT-SIGNATURE to receive the full Pro arbitrage dataset and PAYMENT-RESPONSE receipt."
    },
    200,
    {
      "cache-control": "public, max-age=300"
    }
  );
}

async function handleX402Arbs(request, env, ctx = null) {
  const reqUrl = new URL(request.url);
  const publicBase = (env?.PUBLIC_BASE_URL || reqUrl.origin || BASE_URL).replace(/\/+$/, "");
  const resourceUrl = `${publicBase}${X402_RESOURCE_PATH}`;
  const facilitator = X402_FACILITATOR_URL;
  const fee = await getX402FeePayer(globalThis.fetch, { facilitatorUrl: facilitator });

  const sigHeader = request.headers.get("PAYMENT-SIGNATURE");
  const legacyHeader = request.headers.get("X-PAYMENT");
  const rawPayment = sigHeader || legacyHeader;

  if (!rawPayment || request.method === "HEAD") {
    const challenge = buildX402ChallengePayload(resourceUrl, fee.feePayer);
    const res = jsonResponse(challenge, 402, {
      "PAYMENT-REQUIRED": x402Base64Json(challenge),
      "cache-control": "no-store"
    });
    return request.method === "HEAD" ? new Response(null, { status: 402, headers: res.headers }) : res;
  }

  let paymentPayload;
  try {
    paymentPayload = x402DecodeJsonBase64(rawPayment);
  } catch {
    return errorResponse(
      402,
      "invalid_payment_payload",
      "Malformed payment header: expected base64-encoded JSON."
    );
  }
  if (!paymentPayload || typeof paymentPayload !== "object" || Array.isArray(paymentPayload)) {
    return errorResponse(
      402,
      "invalid_payment_payload",
      "Malformed payment payload: expected a JSON object."
    );
  }

  const chain = normalizeX402PayloadNetwork(paymentPayload);
  if (!chain) {
    return errorResponse(
      402,
      "unsupported_network",
      `Unsupported payment network. Expected Base (${X402_BASE_NETWORK_V2}) or Solana (${X402_SOL_NETWORK_V2}).`
    );
  }

  const version = detectX402Version(sigHeader ? "PAYMENT-SIGNATURE" : "X-PAYMENT", paymentPayload);
  const paymentRequirements = buildX402Accept(resourceUrl, fee.feePayer, chain, version);

  const sigKey = `x402:sig:${await sha256Hex(rawPayment)}`;
  try {
    if (await x402ReplaySeen(env, sigKey)) {
      return errorResponse(
        409,
        "tx_already_used",
        "This settled payment has already been redeemed."
      );
    }
  } catch {
    return errorResponse(
      503,
      "replay_check_unavailable",
      "Could not verify payment replay state. Try again in a moment."
    );
  }

  let verify;
  try {
    verify = await x402FetchJson(
      globalThis.fetch,
      `${facilitator}/verify`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": USER_AGENT
        },
        body: JSON.stringify({
          x402Version: version,
          paymentPayload,
          paymentRequirements
        })
      },
      10000
    );
  } catch (err) {
    return errorResponse(
      402,
      "payment_verification_failed",
      `Facilitator verify failed: ${err?.message || "network error"}`
    );
  }

  if (!verify.ok || !verify.json || verify.json.isValid !== true) {
    const reason =
      verify.json?.invalidReason ||
      verify.json?.error ||
      `Facilitator verify returned HTTP ${verify.status}`;
    return errorResponse(
      402,
      "payment_verification_failed",
      `Payment verification failed: ${reason}`,
      { invalidReason: reason }
    );
  }

  let settle;
  try {
    settle = await x402FetchJson(
      globalThis.fetch,
      `${facilitator}/settle`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": USER_AGENT
        },
        body: JSON.stringify({
          x402Version: version,
          paymentPayload,
          paymentRequirements
        })
      },
      12000
    );
  } catch (err) {
    return errorResponse(
      402,
      "payment_settlement_failed",
      `Facilitator settle failed: ${err?.message || "network error"}`
    );
  }

  const rawTxHash = String(settle.json?.transaction || settle.json?.txHash || "").trim();
  if (!settle.ok || !settle.json || settle.json.success !== true || !rawTxHash) {
    const reason =
      settle.json?.errorReason ||
      settle.json?.error ||
      (!rawTxHash
        ? "missing_settlement_tx_hash"
        : `Facilitator settle returned HTTP ${settle.status}`);
    return errorResponse(
      402,
      "payment_settlement_failed",
      `Payment settlement failed: ${reason}`,
      { settlementFailure: reason }
    );
  }

  const normalizedTxHash = chain === "base" ? rawTxHash.toLowerCase() : rawTxHash;
  const txKey = `x402:tx:${chain}:${normalizedTxHash}`;
  try {
    if (await x402ReplaySeen(env, txKey)) {
      return errorResponse(
        409,
        "tx_already_used",
        "This settled transaction has already been redeemed."
      );
    }
  } catch {
    return errorResponse(
      503,
      "replay_check_unavailable",
      "Could not verify payment replay state. Try again in a moment."
    );
  }

  await x402ReplayRecord(env, sigKey);
  await x402ReplayRecord(env, txKey);

  let snapshot;
  try {
    snapshot = await getSnapshot(env, ctx);
  } catch (error) {
    return errorResponse(
      502,
      "upstream_unavailable",
      "Polymarket or Kalshi public data is temporarily unavailable. Try again in a moment.",
      { detail: String(error?.message || error).slice(0, 180) }
    );
  }

  const matched = filterOpportunities(snapshot.opportunities, reqUrl.searchParams);
  const limit = intParam(reqUrl.searchParams.get("limit"), 100, 1, 100);
  const selected = matched.slice(0, limit);

  const receiptNetwork =
    chain === "base"
      ? (version === 1 ? X402_BASE_NETWORK_V1 : X402_BASE_NETWORK_V2)
      : (version === 1 ? X402_SOL_NETWORK_V1 : X402_SOL_NETWORK_V2);
  const settledAt = new Date().toISOString();
  const receipt = {
    success: true,
    x402Version: version,
    network: receiptNetwork,
    transaction: normalizedTxHash,
    payer: settle.json.payer || paymentPayload?.payload?.payer || null,
    amount: X402_PRICE_ATOMIC,
    asset: chain === "base" ? USDC_BASE : USDC_SOL,
    payTo: chain === "base" ? PAY_BASE : PAY_SOL,
    settledAt
  };
  const receiptHeader = x402Base64Json(receipt);
  const responseHeaders = {
    "PAYMENT-RESPONSE": receiptHeader,
    "cache-control": "no-store"
  };
  if (version === 1 || legacyHeader) {
    responseHeaders["X-PAYMENT-RESPONSE"] = receiptHeader;
  }

  return jsonResponse(
    {
      ok: true,
      service: SERVICE,
      version: VERSION,
      tier: "pro",
      paymentMethod: "x402",
      fetchedAt: snapshot.fetchedAt,
      elapsedMs: snapshot.elapsedMs,
      stats: {
        ...snapshot.stats,
        matched: matched.length,
        returned: selected.length,
        available: snapshot.opportunities.length
      },
      sources: snapshot.sources,
      count: selected.length,
      opportunities: selected,
      payment: {
        method: "x402",
        x402Version: version,
        chain,
        network: receiptNetwork,
        txHash: normalizedTxHash,
        payer: receipt.payer,
        amountAtomic: X402_PRICE_ATOMIC,
        amountUsdc: X402_PRICE_USD,
        asset: receipt.asset,
        payTo: receipt.payTo,
        settledAt
      },
      disclaimer:
        "Public read-only cross-venue prediction market analytics. Verify UMA vs Kalshi resolution rules before trading. Not financial advice."
    },
    200,
    responseHeaders
  );
}

/* ------------------------------------------------------------------ */
/* MCP (JSON-RPC 2.0, Streamable HTTP 2025-03-26) — 3 Tools            */
/* ------------------------------------------------------------------ */

const MCP_TOOLS = [
  {
    name: "get_cross_venue_arbs",
    description:
      "Free top-10 live Polymarket vs Kalshi matched arbitrage opportunities and >=2% probability divergences with exact Kalshi taker fee & net edge math.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 10,
          description: "Maximum matched opportunities to return (1-10)."
        },
        tab: {
          type: "string",
          enum: ["all", "arb", "divergence"],
          description: "Filter view: all matched, pure arbs (< $1 combined cost), or divergences (>= 2% mid spread)."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "search_matched_markets",
    description:
      "Free keyword search across strictly matched Polymarket and Kalshi prediction markets (e.g., 'Fed', 'Rubio', 'recession', 'NBA', '49ers').",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: {
          type: "string",
          minLength: 1,
          description: "Keyword to search across matched titles, tickers, and categories."
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 10,
          description: "Maximum results to return (1-10)."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "get_pro_cross_venue_arbs",
    description:
      "Full CrossArb Pro feed: up to 100 matched Polymarket vs Kalshi opportunities with category, edge, mid-spread, confidence, and keyword filters. Requires an arb_... Pro key.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    },
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 100 },
        type: { type: "string", enum: ["all", "arb", "net_arb", "divergence"] },
        category: { type: "string", enum: ["macro", "politics", "sports", "crypto", "other"] },
        minConfidence: { type: "number", minimum: 65, maximum: 100 },
        minGrossEdge: { type: "number" },
        minNetEdge: { type: "number" },
        minMidSpread: { type: "number", minimum: 0 },
        query: { type: "string" },
        apiKey: {
          type: "string",
          description: "CrossArb Pro key (arb_...). Can also be sent via Authorization: Bearer arb_..."
        }
      },
      additionalProperties: false
    }
  }
];

function mcpOk(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function mcpErr(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: "2.0", id, error };
}

function mcpToolResult(payload, isError = false) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    isError
  };
}

async function mcpHandleInBandX402(id, params, args, request, env, path, handler, queryKeys) {
  const metaPayment = params?._meta && typeof params._meta === "object" ? params._meta["x402/payment"] : undefined;
  const hdrSig = request.headers.get("PAYMENT-SIGNATURE");
  const hdrLegacy = request.headers.get("X-PAYMENT");
  if (metaPayment === undefined && !hdrSig && !hdrLegacy && args?.payWithX402 !== true) return null;
  const u = new URL(request.url);
  u.pathname = path;
  u.search = "";
  for (const k of queryKeys) {
    if (args[k] !== undefined && args[k] !== null && args[k] !== "") u.searchParams.set(k, String(args[k]));
  }
  const synthHeaders = new Headers({ Accept: "application/json" });
  if (metaPayment !== undefined && metaPayment !== null) {
    if (typeof metaPayment === "string" && metaPayment.trim()) synthHeaders.set("PAYMENT-SIGNATURE", metaPayment.trim());
    else if (typeof metaPayment === "object" && !Array.isArray(metaPayment)) synthHeaders.set("PAYMENT-SIGNATURE", x402Base64Json(metaPayment));
    else synthHeaders.set("PAYMENT-SIGNATURE", "invalid");
  } else if (hdrSig) {
    synthHeaders.set("PAYMENT-SIGNATURE", hdrSig);
  } else if (hdrLegacy) {
    synthHeaders.set("X-PAYMENT", hdrLegacy);
  }
  const res = await handler(new Request(u.toString(), { method: "GET", headers: synthHeaders }), env);
  let data = {};
  try { data = await res.json(); } catch { data = { ok: false, error: "invalid_x402_response" }; }
  if (res.status >= 200 && res.status < 300) {
    const out = mcpToolResult(data, false);
    const pr = res.headers.get("PAYMENT-RESPONSE") || res.headers.get("X-PAYMENT-RESPONSE");
    if (pr) {
      try { out._meta = { "x402/payment-response": x402DecodeJsonBase64(pr) }; } catch { out._meta = { "x402/payment-response": { raw: pr } }; }
    }
    return mcpOk(id, out);
  }
  const errOut = mcpToolResult(data, true);
  if (res.status === 402) errOut._meta = { "x402/error": data };
  return mcpOk(id, errOut);
}

async function mcpHandle(message, request, env, ctx = null) {
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return mcpErr(null, -32600, "Invalid Request");
  }
  const { id = null, method, params = {} } = message;

  if (method === "notifications/initialized") return null;
  if (method === "initialize") {
    return mcpOk(id, {
      protocolVersion: "2025-03-26",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: SERVICE, version: VERSION },
      instructions:
        "CrossArb scans live Polymarket and Kalshi prediction markets for strictly matched arbitrage spreads (YES+NO < $1) and >=2% probability divergences. Use get_cross_venue_arbs or search_matched_markets for free, or get_pro_cross_venue_arbs with a CrossArb Pro key (arb_...)."
    });
  }
  if (method === "ping") return mcpOk(id, {});
  if (method === "tools/list") return mcpOk(id, { tools: MCP_TOOLS });

  if (method === "tools/call") {
    const name = params?.name;
    const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};
    if (
      name !== "get_cross_venue_arbs" &&
      name !== "search_matched_markets" &&
      name !== "get_pro_cross_venue_arbs"
    ) {
      return mcpErr(id, -32602, `Unknown tool: ${String(name)}`);
    }

    let snapshot;
    try {
      snapshot = await getSnapshot(env, ctx);
    } catch {
      return mcpErr(id, -32603, "Polymarket or Kalshi public data is temporarily unavailable.");
    }

    if (name === "get_cross_venue_arbs") {
      const limit = intParam(args.limit, 10, 1, 10);
      const filterParams = new URLSearchParams();
      if (args.tab) filterParams.set("tab", String(args.tab));
      const opps = filterOpportunities(snapshot.opportunities, filterParams)
        .slice(0, limit)
        .map(enrichCrossArbMcpItem);
      return mcpOk(
        id,
        mcpToolResult({
          tier: "free",
          count: opps.length,
          stats: snapshot.stats,
          opportunities: opps,
          scannerUrl: CROSSARB_SCANNER_URL,
          polymarketTerminalUrl: CROSSARB_POLYMARKET_TERMINAL_URL
        })
      );
    }

    if (name === "search_matched_markets") {
      const query = String(args.query || "").trim();
      if (!query) {
        return mcpErr(id, -32602, "query parameter is required for search_matched_markets.");
      }
      const limit = intParam(args.limit, 10, 1, 10);
      const filterParams = new URLSearchParams({ query });
      const opps = filterOpportunities(snapshot.opportunities, filterParams)
        .slice(0, limit)
        .map(enrichCrossArbMcpItem);
      return mcpOk(
        id,
        mcpToolResult({
          tier: "free",
          query,
          count: opps.length,
          stats: snapshot.stats,
          opportunities: opps,
          scannerUrl: CROSSARB_SCANNER_URL,
          polymarketTerminalUrl: CROSSARB_POLYMARKET_TERMINAL_URL
        })
      );
    }

    // get_pro_cross_venue_arbs
    const header = request.headers.get("authorization") || "";
    const headerKey = header.match(/^Bearer\s+(arb_[A-Za-z0-9_\-.]+)$/i)?.[1];
    const token = headerKey || String(args.apiKey || "");
    if (!token) {
      const x402Out = await mcpHandleInBandX402(
        id, params, args, request, env, X402_RESOURCE_PATH, handleX402Arbs,
        ["type", "category", "minConfidence", "minGrossEdge", "minNetEdge", "minMidSpread", "query", "limit"]
      );
      if (x402Out) return x402Out;
      return mcpErr(
        id,
        -32001,
        "A CrossArb Pro key is required (Authorization: Bearer arb_... or arguments.apiKey), OR pay $0.01 USDC per call natively in-band via params._meta['x402/payment'] (call with payWithX402: true for the x402 v2 challenge)."
      );
    }
    const signingSecret = getSigningSecret(env);
    if (!signingSecret) {
      return mcpErr(id, -32603, "Pro auth is not configured on this deployment.");
    }
    const verified = await verifyKey(token, signingSecret);
    if (!verified.ok) {
      return mcpErr(
        id,
        -32002,
        verified.reason === "expired"
          ? "This CrossArb key has expired."
          : "This CrossArb key is invalid or tampered."
      );
    }

    const filterParams = new URLSearchParams();
    for (const key of [
      "type",
      "category",
      "minConfidence",
      "minGrossEdge",
      "minNetEdge",
      "minMidSpread",
      "query"
    ]) {
      if (args[key] !== undefined && args[key] !== null && args[key] !== "") {
        filterParams.set(key, String(args[key]));
      }
    }
    const limit = intParam(args.limit, 100, 1, 100);
    const opps = filterOpportunities(snapshot.opportunities, filterParams).slice(0, limit);
    return mcpOk(
      id,
      mcpToolResult({
        tier: verified.payload.t,
        count: opps.length,
        stats: snapshot.stats,
        key: {
          tier: verified.payload.t,
          expiresAt: new Date(verified.payload.exp * 1000).toISOString()
        },
        opportunities: opps
      })
    );
  }

  return mcpErr(id, -32601, `Method not found: ${String(method)}`);
}

async function isRootJsonRpcPost(request) {
  const ct = (request.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("application/json")) return true;
  try {
    const raw = (await request.clone().text()).trim();
    return (raw.startsWith("{") || raw.startsWith("[")) && raw.includes('"jsonrpc"');
  } catch {
    return false;
  }
}

const CROSSARB_SCANNER_URL = "https://arb.monis.dpdns.org/";
const CROSSARB_POLYMARKET_TERMINAL_URL = "https://sharp.monis.dpdns.org/";

function enrichCrossArbMcpItem(item) {
  if (!item || typeof item !== "object") return item;
  const slug = String(item.polymarketSlug || item.polySlug || item.slug || item.polymarket?.slug || "").trim();
  if (!slug) return item;
  return {
    ...item,
    tradePolymarketUrl: `https://sharp.monis.dpdns.org/?slug=${encodeURIComponent(slug)}`
  };
}

async function handleMcp(request, env, ctx = null) {
  let body;
  try {
    body = await readJson(request);
  } catch {
    return jsonResponse(mcpErr(null, -32700, "Parse error"), 400);
  }
  if (Array.isArray(body)) {
    const results = await Promise.all(body.map((message) => mcpHandle(message, request, env, ctx)));
    const cleaned = results.filter((result) => result !== null);
    if (!cleaned.length) return new Response(null, { status: 202, headers: CORS });
    return jsonResponse(cleaned);
  }
  const result = await mcpHandle(body, request, env, ctx);
  if (result === null) return new Response(null, { status: 202, headers: CORS });
  return jsonResponse(result);
}

/* ------------------------------------------------------------------ */
/* Discovery Documents                                                 */
/* ------------------------------------------------------------------ */

const OPENAPI = {
  openapi: "3.1.0",
  info: {
    title: "CrossArb API",
    version: VERSION,
    description:
      "Real-time Polymarket vs Kalshi (+ Limitless Base) cross-platform arbitrage & spread scanner with strict entity/date matching, exact Kalshi taker fee math, Discord/Telegram push alerts, and Base/Solana USDC Pro passes.",
    contact: { name: "CrossArb", email: "tonicaeleana20071994@outlook.com", url: BASE_URL }
  },
  servers: [{ url: BASE_URL }],
  paths: {
    "/api/health": {
      get: {
        summary: "Service health & upstream status",
        responses: { "200": { description: "Service is healthy" } }
      }
    },
    "/api/spreads": {
      get: {
        summary: "Free top-10 matched Polymarket vs Kalshi spreads & arbs",
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 10 } },
          { name: "tab", in: "query", schema: { type: "string", enum: ["all", "arb", "divergence"] } },
          { name: "query", in: "query", schema: { type: "string" } }
        ],
        responses: { "200": { description: "Matched opportunities envelope" } }
      }
    },
    "/api/pro/spreads": {
      get: {
        summary: "Pro feed: up to 100 matched pairs, full filters & CSV export",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100 } },
          { name: "type", in: "query", schema: { type: "string", enum: ["all", "arb", "net_arb", "divergence"] } },
          { name: "category", in: "query", schema: { type: "string", enum: ["macro", "politics", "sports", "crypto", "other"] } },
          { name: "minConfidence", in: "query", schema: { type: "number", minimum: 65, maximum: 100 } },
          { name: "minGrossEdge", in: "query", schema: { type: "number" } },
          { name: "minNetEdge", in: "query", schema: { type: "number" } },
          { name: "minMidSpread", in: "query", schema: { type: "number", minimum: 0 } },
          { name: "query", in: "query", schema: { type: "string" } },
          { name: "format", in: "query", schema: { type: "string", enum: ["json", "csv"] } }
        ],
        responses: {
          "200": { description: "Full matched spread table" },
          "401": { description: "Missing, invalid, or expired Pro key" }
        }
      }
    },
    "/api/pro/alerts": {
      get: { summary: "Get Pro push alert config", security: [{ bearerAuth: [] }], responses: { "200": { description: "Alert config" } } },
      post: { summary: "Save Discord Webhook or Telegram push alert config", security: [{ bearerAuth: [] }], responses: { "200": { description: "Saved" } } },
      delete: { summary: "Delete Pro push alert config", security: [{ bearerAuth: [] }], responses: { "200": { description: "Deleted" } } }
    },
    "/api/pro/alerts/test": {
      post: { summary: "Send live formatted test alert to Discord/Telegram", security: [{ bearerAuth: [] }], responses: { "200": { description: "Test delivered" } } }
    },
    "/api/checkout": {
      post: {
        summary: "Create a stateless HMAC-signed checkout intent with an exact 6-decimal USDC amount ($7/7d or $19/30d)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["chain"],
                properties: {
                  chain: { type: "string", enum: ["base", "solana"] },
                  plan: { type: "string", enum: ["pass7", "pro30"], default: "pro30" },
                  payerAddress: { type: "string" }
                }
              }
            }
          }
        },
        responses: {
          "201": { description: "Signed checkoutToken and exact 6-decimal USDC amount" },
          "400": { description: "Invalid chain, plan, or payerAddress" },
          "503": { description: "Checkout secret not configured" }
        }
      }
    },
    "/api/activate": {
      post: {
        summary: "Verify Base or Solana USDC payment ($7/7d or $19/30d) and mint an arb_... Pro key",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["checkoutToken", "txHash"],
                properties: {
                  checkoutToken: { type: "string" },
                  chain: { type: "string", enum: ["base", "solana"] },
                  txHash: { type: "string" }
                }
              }
            }
          }
        },
        responses: {
          "200": { description: "Signed Pro key" },
          "400": { description: "Missing checkoutToken or malformed txHash" },
          "403": { description: "Invalid or tampered checkoutToken" },
          "409": { description: "Transaction already redeemed" },
          "410": { description: "Checkout intent expired" },
          "422": { description: "Wrong recipient, exact amount mismatch, payer mismatch, failed, or out-of-window tx" }
        }
      }
    },
    "/api/x402/arbs": {
      get: {
        summary: "x402 pay-per-call full Pro-tier Polymarket vs Kalshi (+ Limitless) arbitrage & divergence dataset ($0.01 USDC)",
        description:
          "Returns HTTP 402 + base64 PAYMENT-REQUIRED when called without PAYMENT-SIGNATURE (or legacy X-PAYMENT). Retry with a PayAI-verified and settled Base (eip155:8453) or Solana USDC payment to receive up to 100 matched cross-venue arbitrage pairs with exact Dutch-book cost, Kalshi taker fee math, and annualized APR plus a PAYMENT-RESPONSE receipt header.",
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100 } },
          { name: "tab", in: "query", schema: { type: "string", enum: ["all", "arb", "divergence"] } },
          { name: "query", in: "query", schema: { type: "string" } }
        ],
        responses: {
          "200": { description: "Full Pro cross-venue arbitrage dataset + PAYMENT-RESPONSE header" },
          "402": { description: "x402 v2/v1 Payment Required challenge ($0.01 USDC on Base or Solana)" }
        }
      }
    },
    "/mcp": {
      post: {
        summary: "Streamable HTTP MCP 2025-03-26 endpoint",
        description: "Tools: get_cross_venue_arbs (free), search_matched_markets (free), get_pro_cross_venue_arbs (Pro key).",
        responses: { "200": { description: "JSON-RPC 2.0 response" } }
      }
    }
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "arb_<payload>.<signature>"
      }
    }
  }
};

const LLMS_TXT = [
  "# CrossArb",
  "",
  "> Real-time Polymarket vs Kalshi (+ Limitless Base) cross-platform arbitrage & spread scanner.",
  "",
  "CrossArb performs strict structured entity, date, and bucket matching across Polymarket and Kalshi,",
  "computes exact Dutch-book combined costs (YES_ask + NO_ask), estimates Kalshi's dynamic taker fee",
  "(ceil_cent(0.07 * P * (1 - P))), and surfaces both pure arbs (< $1.00) and >= 2% probability divergences.",
  "",
  "## Endpoints",
  "",
  `- GET ${BASE_URL}/api/health — service health & upstream status`,
  `- GET ${BASE_URL}/api/spreads — free top-10 matched opportunities`,
  `- GET ${BASE_URL}/api/pro/spreads — Pro feed (up to 100 pairs, filters, CSV)`,
  `- GET/POST/DELETE ${BASE_URL}/api/pro/alerts — Pro Discord Webhook & Telegram push alerts (*/3 * * * * cron)`,
  `- POST ${BASE_URL}/api/pro/alerts/test — send formatted test alert`,
  `- POST ${BASE_URL}/api/checkout — create a stateless HMAC-signed checkout intent with an exact 6-decimal USDC amount (0 KV writes)`,
  `- POST ${BASE_URL}/api/activate — verify the exact bound Base/Solana USDC tx using checkoutToken + txHash and issue arb_... Pro key`,
  `- POST ${BASE_URL}/mcp — MCP JSON-RPC 2.0 server (get_cross_venue_arbs, search_matched_markets, get_pro_cross_venue_arbs)`,
  `- GET ${BASE_URL}/openapi.json — OpenAPI 3.1 schema`,
  `- GET ${BASE_URL}/server.json — MCP Registry descriptor`,
  "",
  "## Pricing (Zero KYC, Zero Stripe)",
  "",
  "- 7 USDC -> 7-day Pro pass",
  "- 19 USDC -> 30-day Pro pass",
  "",
  `Base USDC (${USDC_BASE}) payTo: ${PAY_BASE}`,
  `Solana USDC (${USDC_SOL}) payTo: ${PAY_SOL}`,
  "",
  "Activate (2-step exact-amount checkout):",
  "```bash",
  `curl -sS -X POST ${BASE_URL}/api/checkout -H "content-type: application/json" -d '{"chain":"base","plan":"pro30"}'`,
  `curl -sS -X POST ${BASE_URL}/api/activate -H "content-type: application/json" -d '{"checkoutToken":"...","txHash":"0x..."}'`,
  "```",
  ""
].join("\n");

const ROBOTS_TXT = [
  "User-agent: *",
  "Allow: /",
  `Sitemap: ${BASE_URL}/sitemap.xml`,
  ""
].join("\n");

export const COMPARE_VERTICALS = [
  {
    slug: "politics",
    name: "Politics",
    headline: "Polymarket vs Kalshi Politics Arbitrage & Live Spreads",
    description:
      "Compare live Polymarket vs Kalshi political prediction markets across White House policy, cabinet confirmations, tariffs, and Congress with exact Dutch-book cost and Kalshi taker fee math.",
    categories: ["politics"],
    keywords: /\b(politic|president|congress|senate|house|cabinet|supreme court|white house|tariff|executive|trump|biden|vance|newsom|desantis|pope|governor)\b/i,
    focusNote: "Political contracts frequently diverge between Polymarket's global crypto liquidity and Kalshi's US CFTC-regulated order book during breaking news."
  },
  {
    slug: "elections",
    name: "Elections",
    headline: "Polymarket vs Kalshi Election Arbitrage & Odds Spreads",
    description:
      "Track live Polymarket vs Kalshi election markets including presidential primaries, Senate races, House control, and international ballots with net-of-fee arbitrage math.",
    categories: ["politics"],
    keywords: /\b(election|midterm|primary|nominee|presidential|ballot|vote|electoral|senate|governor|democrat|republican|gop|kxpres)\b/i,
    focusNote: "Election contracts hold the deepest multi-month open interest across both venues, creating recurring 1-4% mid-price divergences around polling releases."
  },
  {
    slug: "crypto",
    name: "Crypto",
    headline: "Polymarket vs Kalshi Crypto Arbitrage & Token Spreads",
    description:
      "Live Polymarket vs Kalshi crypto prediction market spreads across ETH, SOL, ETF approvals, stablecoin milestones, and exchange events with 1-click Sharp CLOB V2 routing.",
    categories: ["crypto"],
    keywords: /\b(crypto|ethereum|eth|solana|sol|xrp|etf|token|defi|stablecoin|coinbase|binance|microstrategy|bitcoin|btc|kxeth|kxsol|kxbtc)\b/i,
    focusNote: "Crypto-native traders often reprice Polymarket seconds faster than Kalshi during spot volatility, opening short-lived cross-venue Dutch-book windows."
  },
  {
    slug: "bitcoin",
    name: "Bitcoin",
    headline: "Polymarket vs Kalshi Bitcoin Price & ETF Arbitrage",
    description:
      "Compare real-time Polymarket vs Kalshi Bitcoin price threshold, yearly high/low, and spot BTC ETF flow markets with net-of-fee Dutch-book calculations.",
    categories: ["crypto"],
    keywords: /\b(bitcoin|btc|kxbtc|satoshi|halving|ibit|mstr|microstrategy)\b/i,
    focusNote: "Check exact timestamp and reference exchange (Binance vs CF Benchmarks BRTI) before sizing Bitcoin price threshold arbitrage across Polymarket and Kalshi."
  },
  {
    slug: "economics",
    name: "Economics",
    headline: "Polymarket vs Kalshi Economics, CPI & GDP Arbitrage",
    description:
      "Monitor live Polymarket vs Kalshi macroeconomics spreads for US CPI inflation, GDP growth, recession odds, and nonfarm payrolls with exact Kalshi fee math.",
    categories: ["macro"],
    keywords: /\b(cpi|inflation|gdp|recession|unemployment|jobs|payroll|pce|economy|macro|kxrecss|kxgdp|kxcpi|tariff)\b/i,
    focusNote: "Macro releases (CPI, PCE, NFP, GDP) settle against official BLS/BEA prints on both venues, making economics one of the cleanest low-oracle-risk arb verticals."
  },
  {
    slug: "fed-rates",
    name: "Fed Rates",
    headline: "Polymarket vs Kalshi Fed Rate Cuts & FOMC Arbitrage",
    description:
      "Live Polymarket vs Kalshi Federal Reserve interest rate decision spreads (25 bps cut, 50 bps cut, hold, hike) ranked by net-of-fee Dutch-book edge.",
    categories: ["macro"],
    keywords: /\b(fed|fomc|interest rate|bps|rate cut|rate hike|powell|federal reserve|kxfed)\b/i,
    focusNote: "FOMC target-range contracts mirror CME FedWatch probabilities and offer tight spreads with unambiguous Federal Reserve statement resolution."
  },
  {
    slug: "tech-ai",
    name: "Tech & AI",
    headline: "Polymarket vs Kalshi Tech & AI Model Arbitrage",
    description:
      "Scan live Polymarket vs Kalshi spreads on OpenAI, Anthropic, Google Gemini, NVIDIA, Tesla, SpaceX, and frontier AI benchmark leaderboards.",
    categories: ["other"],
    keywords: /\b(openai|anthropic|claude|gpt|gemini|ai|nvidia|apple|tesla|spacex|meta|google|microsoft|tiktok|grok|deepseek|llm|agi|tech)\b/i,
    focusNote: "AI release-date and benchmark contracts often carry nuanced wording differences between Polymarket UMA rules and Kalshi CFTC rulebooks."
  },
  {
    slug: "geopolitics",
    name: "Geopolitics",
    headline: "Polymarket vs Kalshi Geopolitics & Global Policy Arbitrage",
    description:
      "Compare live Polymarket vs Kalshi geopolitics markets covering ceasefires, NATO, trade treaties, sanctions, and international leadership outcomes.",
    categories: ["politics", "other"],
    keywords: /\b(nato|ukraine|russia|china|taiwan|iran|israel|ceasefire|treaty|g7|sanctions|war|geopolitic|xi jinping|tariff|greenland|venezuela)\b/i,
    focusNote: "Geopolitical markets carry elevated oracle-definition risk; always inspect exact qualifying announcement criteria on both venues before entering."
  },
  {
    slug: "finance",
    name: "Finance",
    headline: "Polymarket vs Kalshi Finance, Equities & Commodities Arbitrage",
    description:
      "Track Polymarket vs Kalshi financial market spreads across S&P 500, Nasdaq, Treasury yields, gold, crude oil, IPOs, and M&A deal closings.",
    categories: ["macro", "other"],
    keywords: /\b(s&p|sp500|nasdaq|spy|qqq|stock|ipo|earnings|treasury|yield|bond|gold|oil|dollar|dxy|merger|acquisition|bank|finance|wall street)\b/i,
    focusNote: "Equity and commodity close markets settle to specific market-close timestamps; confirm holiday schedules and index tickers across both venues."
  },
  {
    slug: "sports",
    name: "Sports",
    headline: "Polymarket vs Kalshi Sports Arbitrage & Championship Spreads",
    description:
      "Live Polymarket vs Kalshi sports prediction spreads covering NBA, NFL, Premier League, Champions League, MLB, NHL, UFC, and championship futures.",
    categories: ["sports"],
    keywords: /\b(nba|nfl|mlb|nhl|epl|premier league|champions league|super bowl|world cup|ufc|tennis|golf|f1|finals|mvp|championship|sport|kxnba|kxnfl|kxsb|kxepl|kxnhl)\b/i,
    focusNote: "Sports event contracts exhibit sharp in-game and injury-news pricing lags between Polymarket CLOB makers and Kalshi sports order books."
  }
];

export const COMPARE_VERTICAL_MAP = Object.fromEntries(
  COMPARE_VERTICALS.map((v) => [v.slug, v])
);

const SITEMAP_XML = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  "  <url>",
  `    <loc>${BASE_URL}/</loc>`,
  "    <changefreq>hourly</changefreq>",
  "    <priority>1.0</priority>",
  "  </url>",
  "  <url>",
  `    <loc>${BASE_URL}/polymarket-vs-kalshi-arbitrage</loc>`,
  "    <changefreq>hourly</changefreq>",
  "    <priority>0.9</priority>",
  "  </url>",
  ...COMPARE_VERTICALS.flatMap((v) => [
    "  <url>",
    `    <loc>${BASE_URL}/compare/${v.slug}</loc>`,
    "    <changefreq>hourly</changefreq>",
    "    <priority>0.85</priority>",
    "  </url>"
  ]),
  "  <url>",
  `    <loc>${BASE_URL}/llms.txt</loc>`,
  "    <changefreq>weekly</changefreq>",
  "    <priority>0.7</priority>",
  "  </url>",
  "</urlset>",
  ""
].join("\n");

const SERVER_JSON = {
  $schema: "https://static.modelcontextprotocol.io/schemas/2025-07-09/server.schema.json",
  name: "io.github.adityawirawan002/crossarb",
  description:
    "Polymarket vs Kalshi arbitrage & spread scanner API, MCP, and Discord/TG alerts (Base/Sol USDC).",
  version: VERSION,
  websiteUrl: BASE_URL,
  remotes: [{ type: "streamable-http", url: `${BASE_URL}/mcp` }]
};

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
<rect width="64" height="64" rx="14" fill="#34f5a6"/>
<path d="M18 44L30 20h4l12 24h-7l-2.4-5.2h-9.2L25 44h-7zm11.6-10.4h4.8L32 28.2l-2.4 5.4z" fill="#07090b"/>
</svg>`;

const INLINE_FAVICON_DATA_URI =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%2334f5a6'/%3E%3Cpath d='M18 44L30 20h4l12 24h-7l-2.4-5.2h-9.2L25 44h-7zm11.6-10.4h4.8L32 28.2l-2.4 5.4z' fill='%2307090b'/%3E%3C/svg%3E";

export function escHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

function filterOpportunitiesForVertical(opps, vertical) {
  const list = Array.isArray(opps) ? opps : [];
  const matched = list.filter((o) => {
    const hay = `${o?.title || ""} ${o?.category || ""} ${o?.kalshi?.ticker || ""} ${o?.polymarket?.slug || ""}`;
    if (vertical.keywords.test(hay)) return true;
    if (
      vertical.categories.length === 1 &&
      vertical.categories[0] !== "other" &&
      String(o?.category || "").toLowerCase() === vertical.categories[0]
    ) {
      return true;
    }
    return false;
  });
  if (matched.length > 0) {
    return { rows: matched.slice(0, 20), matchedCount: matched.length, usedFallback: false };
  }
  return { rows: list.slice(0, 12), matchedCount: 0, usedFallback: true };
}

function renderCompareVerticalLinks(activeSlug = "") {
  const items = [
    `<a class="pill${activeSlug === "" ? " active" : ""}" href="/polymarket-vs-kalshi-arbitrage">All Markets Hub</a>`,
    ...COMPARE_VERTICALS.map(
      (v) =>
        `<a class="pill${v.slug === activeSlug ? " active" : ""}" href="/compare/${escHtml(v.slug)}">${escHtml(v.name)}</a>`
    )
  ];
  return `<div class="pill-grid">${items.join("\n")}</div>`;
}

function renderSpreadRowsHtml(opps, fallbackMsg) {
  if (!Array.isArray(opps) || !opps.length) {
    return `<tr><td colspan="6" class="empty">${fallbackMsg}</td></tr>`;
  }
  return opps
    .map((o) => {
      const slug = String(o?.polymarket?.slug || "").trim();
      const sharpHref = slug
        ? `https://sharp.monis.dpdns.org/?slug=${encodeURIComponent(slug)}&src=crossarb-seo`
        : "https://sharp.monis.dpdns.org/copy-whales";
      const polyUrl = String(o?.polymarket?.url || "https://polymarket.com/");
      const kalshiUrl = String(o?.kalshi?.url || "https://kalshi.com/");
      const badge = String(o?.opportunityType || "TRACKED");
      const badgeClass =
        badge === "ARB_NET"
          ? "b-mint"
          : badge === "ARB_GROSS"
            ? "b-gold"
            : badge === "DIVERGENCE"
              ? "b-azure"
              : "b-muted";
      const netEdge = Number(o?.netEdgePct ?? 0);
      const grossEdge = Number(o?.grossEdgePct ?? 0);
      const midSpread = Number(o?.midSpreadPct ?? 0);
      const bestCost = Number(o?.bestCost ?? 0);
      const estFee = Number(o?.estimatedFee ?? 0);
      const polyPrice = Number(o?.polyLegPrice ?? 0);
      const kalshiPrice = Number(o?.kalshiLegPrice ?? 0);
      const conf = Number(o?.matchConfidence ?? 0);
      return `<tr>
        <td>
          <div class="mkt-title">${escHtml(o?.title || "Matched Market")}</div>
          <div class="mkt-meta">
            <span class="badge ${badgeClass}">${escHtml(badge)}</span>
            <span>${escHtml(o?.category || "other")}</span>
            <span>Match ${escHtml(conf)}% (${escHtml(o?.matchedBy || "rule")})</span>
            ${o?.kalshi?.ticker ? `<span><code>${escHtml(o.kalshi.ticker)}</code></span>` : ""}
          </div>
        </td>
        <td class="mono">
          <div>${escHtml(o?.directionLabel || "")}</div>
          <div class="sub">Poly ${escHtml(o?.polyLegOutcome || "")} $${escHtml(polyPrice.toFixed(3))} &middot; Kalshi ${escHtml(o?.kalshiLegOutcome || "")} $${escHtml(kalshiPrice.toFixed(3))}</div>
        </td>
        <td class="mono num">
          <div>$${escHtml(bestCost.toFixed(3))}</div>
          <div class="sub">fee $${escHtml(estFee.toFixed(2))}</div>
        </td>
        <td class="mono num ${netEdge > 0 ? "mint" : grossEdge > 0 ? "gold" : ""}">
          <div>${escHtml(netEdge >= 0 ? "+" : "")}${escHtml(netEdge.toFixed(2))}%</div>
          <div class="sub">gross ${escHtml(grossEdge >= 0 ? "+" : "")}${escHtml(grossEdge.toFixed(2))}%</div>
        </td>
        <td class="mono num">${escHtml(midSpread.toFixed(2))}%</td>
        <td>
          <a class="cta-sm" href="${escHtml(sharpHref)}" target="_blank" rel="noopener">&#9889; Trade Poly Leg on Sharp CLOB V2</a>
          <div class="sub-links">
            <a href="${escHtml(polyUrl)}" target="_blank" rel="noopener">Polymarket</a> &middot;
            <a href="${escHtml(kalshiUrl)}" target="_blank" rel="noopener">Kalshi</a>
          </div>
        </td>
      </tr>`;
    })
    .join("\n");
}

const SEO_COMMON_CSS = `:root{--bg:#07090b;--panel:#0d1014;--panel2:#12161c;--line:#21262e;--text:#eef1f4;--muted:#949ca8;--mint:#34f5a6;--gold:#fbbf24;--azure:#60a5fa;--mono:"SFMono-Regular",ui-monospace,Menlo,Consolas,monospace;--sans:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:radial-gradient(960px 460px at 8% -10%,rgba(52,245,166,.10),transparent 60%),var(--bg);color:var(--text);font-family:var(--sans);line-height:1.5}
a{color:var(--mint);text-decoration:none}
a:hover{text-decoration:underline}
.wrap{max-width:1180px;margin:0 auto;padding:24px 18px 48px}
header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-bottom:18px;border-bottom:1px solid var(--line)}
.brand{font-weight:700;font-size:18px;letter-spacing:-.01em;color:var(--text)}
.brand span{color:var(--mint)}
nav{display:flex;flex-wrap:wrap;gap:14px;font-size:13px}
nav a{color:var(--muted)}
nav a:hover{color:var(--text)}
.hero{margin:24px 0 20px;padding:22px;background:var(--panel);border:1px solid var(--line);border-radius:12px}
h1{margin:0 0 10px;font-size:28px;line-height:1.2;letter-spacing:-.02em}
.lead{margin:0 0 16px;color:var(--muted);max-width:860px;font-size:15px}
.cta-row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.btn{display:inline-flex;align-items:center;gap:6px;padding:9px 14px;border-radius:8px;font-size:13px;font-weight:600;border:1px solid var(--line);background:var(--panel2);color:var(--text)}
.btn.primary{background:var(--mint);color:#07090b;border-color:var(--mint)}
.btn:hover{text-decoration:none;filter:brightness(1.06)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:12px;margin:18px 0 22px}
.kpi{padding:14px 16px;background:var(--panel);border:1px solid var(--line);border-radius:10px}
.kpi-lbl{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
.kpi-val{font-family:var(--mono);font-size:22px;font-weight:700;margin-top:4px}
.mint{color:var(--mint)}.gold{color:var(--gold)}.azure{color:var(--azure)}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden;margin-bottom:22px}
.card-hd{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;padding:14px 16px;border-bottom:1px solid var(--line)}
.card-hd h2{margin:0;font-size:16px}
.tbl-wrap{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{padding:11px 12px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);background:var(--panel2)}
.num{text-align:right;white-space:nowrap}
.mono{font-family:var(--mono)}
.mkt-title{font-weight:600;color:var(--text);margin-bottom:4px}
.mkt-meta{display:flex;flex-wrap:wrap;gap:8px;font-size:11px;color:var(--muted)}
.sub{font-size:11px;color:var(--muted);margin-top:3px}
.badge{display:inline-block;padding:1px 6px;border-radius:999px;font-family:var(--mono);font-size:10px;font-weight:700}
.b-mint{background:rgba(52,245,166,.15);color:var(--mint)}
.b-gold{background:rgba(251,191,36,.15);color:var(--gold)}
.b-azure{background:rgba(96,165,250,.15);color:var(--azure)}
.b-muted{background:rgba(148,156,168,.15);color:var(--muted)}
.cta-sm{display:inline-block;padding:6px 10px;border-radius:7px;background:rgba(52,245,166,.14);border:1px solid rgba(52,245,166,.4);color:var(--mint);font-size:12px;font-weight:600;white-space:nowrap}
.cta-sm:hover{background:var(--mint);color:#07090b;text-decoration:none}
.sub-links{margin-top:5px;font-size:11px;color:var(--muted)}
.sub-links a{color:var(--muted)}
.empty{text-align:center;padding:24px;color:var(--muted)}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px;margin-bottom:22px}
.box{padding:18px;background:var(--panel);border:1px solid var(--line);border-radius:12px}
.box h2{margin:0 0 8px;font-size:16px}
.box p,.box li{color:var(--muted);font-size:13px}
.pill-grid{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.pill{display:inline-flex;align-items:center;padding:6px 11px;border-radius:999px;font-size:12px;font-weight:600;background:var(--panel2);border:1px solid var(--line);color:var(--muted)}
.pill:hover{color:var(--text);border-color:var(--mint);text-decoration:none}
.pill.active{background:rgba(52,245,166,.14);border-color:var(--mint);color:var(--mint)}
.faq-item{padding:12px 0;border-bottom:1px solid var(--line)}
.faq-item:last-child{border-bottom:0;padding-bottom:0}
.faq-q{font-weight:600;color:var(--text);font-size:14px;margin:0 0 4px}
.faq-a{color:var(--muted);font-size:13px;margin:0}
pre{margin:10px 0;padding:10px 12px;border-radius:8px;background:var(--panel2);border:1px solid var(--line);font-family:var(--mono);font-size:12px;color:var(--mint);overflow-x:auto}
footer{padding-top:16px;border-top:1px solid var(--line);display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;font-size:12px;color:var(--muted)}`;

function renderCompareVerticalPage(vertical, snapshot, baseUrl = BASE_URL) {
  const cleanBase = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const canonicalUrl = `${cleanBase}/compare/${vertical.slug}`;
  const ogImageUrl = `${cleanBase}/og/compare/${encodeURIComponent(vertical.slug)}.svg`;
  const allOpps = Array.isArray(snapshot?.opportunities) ? snapshot.opportunities : [];
  const { rows, matchedCount, usedFallback } = filterOpportunitiesForVertical(allOpps, vertical);
  const stats = snapshot?.stats || {};
  const netArbs = rows.filter((o) => Number(o?.netEdgePct || 0) > 0).length;
  const pureArbs = rows.filter((o) => Number(o?.grossEdgePct || 0) > 0).length;
  const maxMid = rows.reduce((m, o) => Math.max(m, Number(o?.midSpreadPct || 0)), 0);
  const updatedIso = snapshot?.generatedAt ? String(snapshot.generatedAt) : new Date().toISOString();

  const faqs = [
    {
      q: `How does Polymarket vs Kalshi ${vertical.name} arbitrage work?`,
      a: `CrossArb pairs matching ${vertical.name} contracts across Polymarket (Polygon USDC CLOB) and Kalshi (CFTC-regulated USD exchange), comparing Poly YES Ask + Kalshi NO Ask against Kalshi YES Ask + Poly NO Ask. Whenever combined cost plus Kalshi taker fee is below $1.00, the pair yields a net-positive Dutch-book spread.`
    },
    {
      q: `How are Kalshi taker fees calculated on ${vertical.name} contracts?`,
      a: `Kalshi taker fees are modeled as ceil_cent(0.07 * P * (1 - P)) per contract on the Kalshi leg, peaking at $0.02 per contract near 50c. CrossArb reports both gross edge and net-of-fee edge so traders avoid fee-negative trades.`
    },
    {
      q: `How do I fund and execute the Polymarket leg quickly?`,
      a: `Bridge USDC to Polygon via AgentRoute and trade the Polymarket leg via Sharp CLOB V2 or monitor Polymarket Perps directly from the action buttons on this page. Always verify identical UMA vs CFTC resolution rules before sizing.`
    }
  ];

  const webPageLd = safeJsonLd({
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: `${vertical.headline} | CrossArb`,
    url: canonicalUrl,
    description: vertical.description,
    dateModified: updatedIso,
    isPartOf: {
      "@type": "WebSite",
      name: "CrossArb",
      url: `${cleanBase}/`
    }
  });

  const faqLd = safeJsonLd({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: {
        "@type": "Answer",
        text: f.a
      }
    }))
  });

  const rowsHtml = renderSpreadRowsHtml(
    rows,
    `Live upstream markets are refreshing. Open the <a href="/">CrossArb Live Desk</a> or <a href="/polymarket-vs-kalshi-arbitrage">All Markets Arbitrage Hub</a> for the latest Polymarket vs Kalshi snapshot.`
  );
  const tableTitle = usedFallback
    ? `${vertical.name} Vertical Quiet — Top Live Polymarket vs Kalshi Spreads`
    : `Live ${vertical.name} Polymarket vs Kalshi Spreads (${matchedCount} Matched)`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escHtml(vertical.headline)} | CrossArb</title>
  <meta name="description" content="${escHtml(vertical.description)}">
  <meta name="theme-color" content="#07090b">
  <link rel="canonical" href="${escHtml(canonicalUrl)}">
  <meta property="og:title" content="${escHtml(vertical.headline)} | CrossArb">
  <meta property="og:description" content="${escHtml(vertical.description)}">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${escHtml(canonicalUrl)}">
  <meta property="og:image" content="${escHtml(ogImageUrl)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escHtml(vertical.headline)} | CrossArb">
  <meta name="twitter:description" content="${escHtml(vertical.description)}">
  <meta name="twitter:image" content="${escHtml(ogImageUrl)}">
  <link rel="alternate" type="application/rss+xml" title="CrossArb Live Arbitrage RSS Feed" href="${escHtml(`${cleanBase}/feed.xml`)}">
  <link rel="alternate" type="application/feed+json" title="CrossArb Live Arbitrage JSON Feed" href="${escHtml(`${cleanBase}/feed.json`)}">
  <link rel="icon" href="${INLINE_FAVICON_DATA_URI}" type="image/svg+xml">
  <script type="application/ld+json">${webPageLd}</script>
  <script type="application/ld+json">${faqLd}</script>
  <style>${SEO_COMMON_CSS}</style>
</head>
<body>
  <div class="wrap">
    <header>
      <a class="brand" href="/">Cross<span>Arb</span> &middot; ${escHtml(vertical.name)}</a>
      <nav>
        <a href="/">Live Desk</a>
        <a href="/polymarket-vs-kalshi-arbitrage">All Spreads Hub</a>
        <a href="https://sharp.monis.dpdns.org/copy-whales" target="_blank" rel="noopener">Sharp CLOB V2</a>
        <a href="https://sharp.monis.dpdns.org/perps" target="_blank" rel="noopener">Polymarket Perps</a>
        <a href="https://route.monis.dpdns.org/bridge/base-to-polygon" target="_blank" rel="noopener">Bridge USDC</a>
      </nav>
    </header>

    <section class="hero">
      <h1>${escHtml(vertical.headline)}</h1>
      <p class="lead">${escHtml(vertical.description)} ${escHtml(vertical.focusNote)}</p>
      <div class="cta-row">
        <a class="btn primary" href="https://sharp.monis.dpdns.org/copy-whales" target="_blank" rel="noopener">&#9889; Trade Polymarket Leg on Sharp CLOB V2</a>
        <a class="btn" href="https://sharp.monis.dpdns.org/perps" target="_blank" rel="noopener">&#128293; Trade 89 Polymarket Perps</a>
        <a class="btn" href="https://route.monis.dpdns.org/bridge/base-to-polygon" target="_blank" rel="noopener">&#127753; Bridge USDC to Polygon</a>
      </div>
    </section>

    <section class="kpis">
      <div class="kpi"><div class="kpi-lbl">${escHtml(vertical.name)} Matches</div><div class="kpi-val">${escHtml(matchedCount)}</div></div>
      <div class="kpi"><div class="kpi-lbl">Displayed Net Arbs</div><div class="kpi-val mint">${escHtml(netArbs)}</div></div>
      <div class="kpi"><div class="kpi-lbl">Displayed Gross Arbs</div><div class="kpi-val gold">${escHtml(pureArbs)}</div></div>
      <div class="kpi"><div class="kpi-lbl">Peak Mid Spread</div><div class="kpi-val azure">${escHtml(maxMid.toFixed(2))}%</div></div>
    </section>

    <section class="card">
      <div class="card-hd">
        <h2>${escHtml(tableTitle)}</h2>
        <span class="sub mono">Snapshot UTC: ${escHtml(updatedIso)} &middot; Global Matched: ${escHtml(Number(stats.matchedPairs || allOpps.length || 0))}</span>
      </div>
      <div class="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th>Matched Contract</th>
              <th>Optimal Cross-Venue Legs</th>
              <th class="num">Dutch Cost / Fee</th>
              <th class="num">Net / Gross Edge</th>
              <th class="num">Mid Spread</th>
              <th>Execute Polymarket Leg</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    </section>

    <section class="grid2">
      <div class="box">
        <h2>Explore All Polymarket vs Kalshi Verticals</h2>
        <p>Compare cross-venue prediction spreads across all 10 high-liquidity verticals or jump to the full live hub:</p>
        ${renderCompareVerticalLinks(vertical.slug)}
      </div>
      <div class="box">
        <h2>${escHtml(vertical.name)} Arbitrage FAQ</h2>
        ${faqs
          .map(
            (f) =>
              `<div class="faq-item"><p class="faq-q">${escHtml(f.q)}</p><p class="faq-a">${escHtml(f.a)}</p></div>`
          )
          .join("\n")}
      </div>
    </section>

    <footer>
      <div>CrossArb v${escHtml(VERSION)} &middot; Read-only cross-venue analytics, not financial advice.</div>
      <div>
        <a href="/">Dashboard</a> &middot;
        <a href="/polymarket-vs-kalshi-arbitrage">All Spreads</a> &middot;
        <a href="/llms.txt">llms.txt</a> &middot;
        <a href="/sitemap.xml">sitemap.xml</a>
      </div>
    </footer>
  </div>
</body>
</html>`;
}

function renderCompareNotFoundPage(rawSlug, baseUrl = BASE_URL) {
  const cleanBase = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Category Not Found | CrossArb</title>
  <meta name="robots" content="noindex, nofollow">
  <meta name="theme-color" content="#07090b">
  <link rel="alternate" type="application/rss+xml" title="CrossArb Live Arbitrage RSS Feed" href="${escHtml(`${cleanBase}/feed.xml`)}">
  <link rel="alternate" type="application/feed+json" title="CrossArb Live Arbitrage JSON Feed" href="${escHtml(`${cleanBase}/feed.json`)}">
  <link rel="icon" href="${INLINE_FAVICON_DATA_URI}" type="image/svg+xml">
  <style>${SEO_COMMON_CSS}</style>
</head>
<body>
  <div class="wrap">
    <header>
      <a class="brand" href="/">Cross<span>Arb</span> &middot; Polymarket vs Kalshi</a>
      <nav><a href="/">Live Desk</a><a href="/polymarket-vs-kalshi-arbitrage">All Spreads Hub</a></nav>
    </header>
    <section class="hero">
      <h1>Unknown Comparison Category: <code>${escHtml(rawSlug)}</code></h1>
      <p class="lead">The requested Polymarket vs Kalshi category does not exist. Choose one of the 10 live tracked verticals below or open the full scanner at <a href="${escHtml(cleanBase)}/">CrossArb</a>.</p>
      ${renderCompareVerticalLinks("__404__")}
    </section>
  </div>
</body>
</html>`;
}

function renderPolymarketKalshiSeoPage(snapshot, baseUrl = BASE_URL) {
  const cleanBase = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const canonicalUrl = `${cleanBase}/polymarket-vs-kalshi-arbitrage`;
  const opps = Array.isArray(snapshot?.opportunities) ? snapshot.opportunities.slice(0, 20) : [];
  const stats = snapshot?.stats || {};
  const matchedCount = Number(stats.matchedPairs || opps.length || 0);
  const netArbs = Number(stats.netArbs || 0);
  const pureArbs = Number(stats.pureArbs || 0);
  const divergences = Number(stats.divergences || 0);
  const updatedIso = snapshot?.generatedAt ? String(snapshot.generatedAt) : new Date().toISOString();

  const ldJson = safeJsonLd({
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "CrossArb — Polymarket vs Kalshi Arbitrage Scanner",
    url: canonicalUrl,
    applicationCategory: "FinanceApplication",
    operatingSystem: "Web",
    description:
      "Live Polymarket vs Kalshi cross-venue prediction market arbitrage scanner with exact Dutch-book cost, Kalshi taker fee math, and 1-click Sharp CLOB V2 Polymarket leg routing.",
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD"
    },
    softwareVersion: VERSION
  });

  const rowsHtml = opps.length
    ? opps
        .map((o) => {
          const slug = String(o?.polymarket?.slug || "").trim();
          const sharpHref = slug
            ? `https://sharp.monis.dpdns.org/?slug=${encodeURIComponent(slug)}&src=crossarb-seo`
            : "https://sharp.monis.dpdns.org/?src=crossarb-seo";
          const polyUrl = String(o?.polymarket?.url || "https://polymarket.com/");
          const kalshiUrl = String(o?.kalshi?.url || "https://kalshi.com/");
          const badge = String(o?.opportunityType || "TRACKED");
          const badgeClass =
            badge === "ARB_NET"
              ? "b-mint"
              : badge === "ARB_GROSS"
                ? "b-gold"
                : badge === "DIVERGENCE"
                  ? "b-azure"
                  : "b-muted";
          const netEdge = Number(o?.netEdgePct ?? 0);
          const grossEdge = Number(o?.grossEdgePct ?? 0);
          const midSpread = Number(o?.midSpreadPct ?? 0);
          const bestCost = Number(o?.bestCost ?? 0);
          const estFee = Number(o?.estimatedFee ?? 0);
          const polyPrice = Number(o?.polyLegPrice ?? 0);
          const kalshiPrice = Number(o?.kalshiLegPrice ?? 0);
          const conf = Number(o?.matchConfidence ?? 0);
          return `<tr>
            <td>
              <div class="mkt-title">${escHtml(o?.title || "Matched Market")}</div>
              <div class="mkt-meta">
                <span class="badge ${badgeClass}">${escHtml(badge)}</span>
                <span>${escHtml(o?.category || "other")}</span>
                <span>Match ${escHtml(conf)}% (${escHtml(o?.matchedBy || "rule")})</span>
                ${o?.kalshi?.ticker ? `<span><code>${escHtml(o.kalshi.ticker)}</code></span>` : ""}
              </div>
            </td>
            <td class="mono">
              <div>${escHtml(o?.directionLabel || "")}</div>
              <div class="sub">Poly ${escHtml(o?.polyLegOutcome || "")} $${escHtml(polyPrice.toFixed(3))} · Kalshi ${escHtml(o?.kalshiLegOutcome || "")} $${escHtml(kalshiPrice.toFixed(3))}</div>
            </td>
            <td class="mono num">
              <div>$${escHtml(bestCost.toFixed(3))}</div>
              <div class="sub">fee $${escHtml(estFee.toFixed(2))}</div>
            </td>
            <td class="mono num ${netEdge > 0 ? "mint" : grossEdge > 0 ? "gold" : ""}">
              <div>${escHtml(netEdge >= 0 ? "+" : "")}${escHtml(netEdge.toFixed(2))}%</div>
              <div class="sub">gross ${escHtml(grossEdge >= 0 ? "+" : "")}${escHtml(grossEdge.toFixed(2))}%</div>
            </td>
            <td class="mono num">${escHtml(midSpread.toFixed(2))}%</td>
            <td>
              <a class="cta-sm" href="${escHtml(sharpHref)}" target="_blank" rel="noopener">&#9889; Trade Poly Leg on Sharp CLOB V2</a>
              <div class="sub-links">
                <a href="${escHtml(polyUrl)}" target="_blank" rel="noopener">Polymarket</a> &middot;
                <a href="${escHtml(kalshiUrl)}" target="_blank" rel="noopener">Kalshi</a>
              </div>
            </td>
          </tr>`;
        })
        .join("\n")
    : `<tr><td colspan="6" class="empty">Live upstream markets are refreshing. Open the <a href="/">CrossArb Live Desk</a> or query <code>GET /api/spreads</code> for the latest Polymarket vs Kalshi snapshot.</td></tr>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Polymarket vs Kalshi Arbitrage Scanner — Live Cross-Venue Spreads &amp; Dutch-Book Math | CrossArb</title>
  <meta name="description" content="Live Polymarket vs Kalshi prediction-market arbitrage spreads with exact Dutch-book cost, Kalshi taker fee math ceil_cent(0.07*P*(1-P)), and 1-click Sharp CLOB V2 execution.">
  <meta name="theme-color" content="#07090b">
  <link rel="canonical" href="${escHtml(canonicalUrl)}">
  <meta property="og:title" content="Polymarket vs Kalshi Arbitrage Scanner — Live Spreads | CrossArb">
  <meta property="og:description" content="Real-time matched Polymarket vs Kalshi markets ranked by net-of-fee Dutch-book arbitrage edge, mid-price divergence, and 1-click Sharp CLOB V2 trading.">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${escHtml(canonicalUrl)}">
  <meta property="og:image" content="${escHtml(`${cleanBase}/og/default.svg`)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="Polymarket vs Kalshi Arbitrage Scanner — Live Spreads | CrossArb">
  <meta name="twitter:description" content="Real-time matched Polymarket vs Kalshi markets ranked by net-of-fee Dutch-book arbitrage edge, mid-price divergence, and 1-click Sharp CLOB V2 trading.">
  <meta name="twitter:image" content="${escHtml(`${cleanBase}/og/default.svg`)}">
  <link rel="alternate" type="application/rss+xml" title="CrossArb Live Arbitrage RSS Feed" href="${escHtml(`${cleanBase}/feed.xml`)}">
  <link rel="alternate" type="application/feed+json" title="CrossArb Live Arbitrage JSON Feed" href="${escHtml(`${cleanBase}/feed.json`)}">
  <link rel="icon" href="${INLINE_FAVICON_DATA_URI}" type="image/svg+xml">
  <script type="application/ld+json">${ldJson}</script>
  <style>${SEO_COMMON_CSS}</style>
</head>
<body>
  <div class="wrap">
    <header>
      <a class="brand" href="/">Cross<span>Arb</span> &middot; Polymarket vs Kalshi</a>
      <nav>
        <a href="/">Live Interactive Desk</a>
        <a href="https://sharp.monis.dpdns.org/?src=crossarb-seo" target="_blank" rel="noopener">Sharp CLOB V2</a>
        <a href="https://adityawirawan002.github.io/sharp-poly-cli/" target="_blank" rel="noopener">Sharp Poly CLI</a>
        <a href="/llms.txt">llms.txt</a>
        <a href="/openapi.json">OpenAPI</a>
      </nav>
    </header>

    <section class="hero">
      <h1>Polymarket vs Kalshi Arbitrage &amp; Live Cross-Venue Spreads</h1>
      <p class="lead">Server-rendered snapshot of strictly matched Polymarket and Kalshi binary contracts ranked by net-of-fee Dutch-book edge, gross spread, and mid-price divergence. Exact Kalshi taker fee <code>ceil_cent(0.07 &times; P &times; (1 &minus; P))</code> is baked into every row.</p>
      <div class="cta-row">
        <a class="btn primary" href="https://sharp.monis.dpdns.org/?src=crossarb-seo" target="_blank" rel="noopener">&#9889; Trade Poly Leg on Sharp CLOB V2</a>
        <a class="btn" href="/">Open Full Interactive Scanner &rarr;</a>
        <a class="btn" href="https://adityawirawan002.github.io/sharp-poly-cli/" target="_blank" rel="noopener">CLI Docs (sharp-poly-cli)</a>
      </div>
    </section>

    <section class="kpis">
      <div class="kpi"><div class="kpi-lbl">Matched Markets</div><div class="kpi-val">${escHtml(matchedCount)}</div></div>
      <div class="kpi"><div class="kpi-lbl">Net-Positive Arbs</div><div class="kpi-val mint">${escHtml(netArbs)}</div></div>
      <div class="kpi"><div class="kpi-lbl">Gross Pure Arbs</div><div class="kpi-val gold">${escHtml(pureArbs)}</div></div>
      <div class="kpi"><div class="kpi-lbl">Mid Divergences (&ge;2%)</div><div class="kpi-val azure">${escHtml(divergences)}</div></div>
    </section>

    <section class="card">
      <div class="card-hd">
        <h2>Top Live Matched Polymarket vs Kalshi Spreads</h2>
        <span class="sub mono">Snapshot UTC: ${escHtml(updatedIso)}</span>
      </div>
      <div class="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th>Matched Contract</th>
              <th>Optimal Cross-Venue Legs</th>
              <th class="num">Dutch Cost / Fee</th>
              <th class="num">Net / Gross Edge</th>
              <th class="num">Mid Spread</th>
              <th>Execute Polymarket Leg</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    </section>

    <section class="box" style="margin-bottom:22px">
      <h2>Browse Polymarket vs Kalshi Spreads by Vertical</h2>
      <p>Drill into category-specific Dutch-book arbitrage tables, settlement rules, and live market comparisons:</p>
      ${renderCompareVerticalLinks("")}
    </section>

    <section class="grid2">
      <div class="box">
        <h2>Automate the Polymarket Leg from Terminal or AI Agents</h2>
        <p>Run non-custodial local EIP-712 Polymarket CLOB V2 quotes and orders directly from your terminal or agent runtime with transparent 15/5 bps builder routing:</p>
        <pre>npx @moni73/sharp-poly-cli</pre>
        <p><a href="https://adityawirawan002.github.io/sharp-poly-cli/" target="_blank" rel="noopener">Read Sharp Poly CLI documentation &rarr;</a> &middot; <a href="https://sharp.monis.dpdns.org/?src=crossarb-seo" target="_blank" rel="noopener">Launch Sharp Web Desk &rarr;</a></p>
      </div>
      <div class="box">
        <h2>Exact Dutch-Book &amp; Resolution Risk Methodology</h2>
        <ul>
          <li><strong>Dutch-Book Cost:</strong> compares <code>Poly YES Ask + Kalshi NO Ask</code> vs <code>Kalshi YES Ask + Poly NO Ask</code>.</li>
          <li><strong>Kalshi Taker Fee:</strong> applies <code>ceil(0.07 &times; P &times; (1 &minus; P) &times; 100) / 100</code> on the Kalshi leg to separate gross from net-positive arbitrage.</li>
          <li><strong>Oracle Verification:</strong> Polymarket settles via UMA Optimistic Oracle while Kalshi settles under CFTC rulebooks&mdash;always confirm identical settlement terms before sizing.</li>
        </ul>
      </div>
    </section>

    <footer>
      <div>CrossArb v${escHtml(VERSION)} &middot; Read-only cross-venue analytics, not financial advice.</div>
      <div>
        <a href="/">Dashboard</a> &middot;
        <a href="/llms.txt">llms.txt</a> &middot;
        <a href="/sitemap.xml">sitemap.xml</a> &middot;
        <a href="/robots.txt">robots.txt</a>
      </div>
    </footer>
  </div>
</body>
</html>`;
}

/* ------------------------------------------------------------------ */
/* Dynamic 1200x630 Pure-SSR OpenGraph SVG Cards                       */
/* ------------------------------------------------------------------ */

function sanitizeOgText(raw, maxLen = 40) {
  return String(raw || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function renderOgDefaultSvg() {
  const title1 = escHtml("Polymarket vs Kalshi");
  const title2Prefix = escHtml("Live ");
  const title2Accent = escHtml("Arbitrage Scanner");
  const subhead = escHtml("Strict Entity & Date Matching · Exact Dutch-Book Cost & Kalshi Taker Fee Math");
  const badge = escHtml("POLYMARKET × KALSHI");
  const domain = escHtml("arb.monis.dpdns.org");
  const footRight = escHtml("REAL-TIME SPREADS · FREE MCP SERVER");
  const m1Title = escHtml("VENUES MATCHED");
  const m1Val = escHtml("3 Markets");
  const m1Sub = escHtml("Polymarket · Kalshi · Limitless Base");
  const m2Title = escHtml("KALSHI FEE MATH");
  const m2Val = escHtml("0.07 × P(1−P)");
  const m2Sub = escHtml("Exact ceil-cent net Dutch-book edge");
  const m3Title = escHtml("COVERAGE");
  const m3Val = escHtml("10 Verticals");
  const m3Sub = escHtml("Politics · Crypto · Fed · Economics · Sports");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="CrossArb Polymarket vs Kalshi Arbitrage Scanner">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#07090b"/>
      <stop offset="58%" stop-color="#0b1015"/>
      <stop offset="100%" stop-color="#0d1714"/>
    </linearGradient>
    <radialGradient id="glow" cx="84%" cy="16%" r="54%">
      <stop offset="0%" stop-color="#34f5a6" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="#34f5a6" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow2" cx="14%" cy="88%" r="44%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
    </radialGradient>
    <pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M 48 0 L 0 0 0 48" fill="none" stroke="#1f2732" stroke-width="1" opacity="0.55"/>
    </pattern>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#grid)"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <rect width="1200" height="630" fill="url(#glow2)"/>
  <rect x="36" y="36" width="1128" height="558" rx="22" fill="#0d1014" fill-opacity="0.92" stroke="#1f2732" stroke-width="1.5"/>

  <!-- Header -->
  <g transform="translate(76, 72)">
    <rect width="54" height="54" rx="14" fill="#34f5a6"/>
    <path d="M15 39L25 16h4l10 23h-6l-2-4.6h-8L21 39h-6zm9.8-9.2h4.4L27 24.4l-2.2 5.4z" fill="#07090b"/>
    <text x="72" y="25" fill="#edeae0" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="26" font-weight="800" letter-spacing="-0.02em">CrossArb</text>
    <text x="72" y="47" fill="#8d97a6" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="13" letter-spacing="0.12em">CROSS-VENUE PREDICTION ARBITRAGE</text>
  </g>
  <g transform="translate(848, 80)">
    <rect width="276" height="38" rx="19" fill="#0e1b17" stroke="#34f5a6" stroke-opacity="0.55" stroke-width="1.5"/>
    <circle cx="22" cy="19" r="5" fill="#34f5a6"/>
    <text x="38" y="24" fill="#34f5a6" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="13" font-weight="700" letter-spacing="0.08em">${badge}</text>
  </g>

  <!-- Hero -->
  <text x="76" y="226" fill="#edeae0" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="58" font-weight="800" letter-spacing="-0.03em">${title1}</text>
  <text x="76" y="296" fill="#edeae0" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="58" font-weight="800" letter-spacing="-0.03em">${title2Prefix}<tspan fill="#34f5a6">${title2Accent}</tspan></text>
  <text x="76" y="348" fill="#8d97a6" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="22" font-weight="500">${subhead}</text>

  <!-- Metric Cards -->
  <g transform="translate(76, 390)">
    <rect width="336" height="118" rx="14" fill="#12171e" stroke="#1f2732" stroke-width="1.5"/>
    <text x="22" y="32" fill="#8d97a6" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12" letter-spacing="0.1em">${m1Title}</text>
    <text x="22" y="70" fill="#34f5a6" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="30" font-weight="800">${m1Val}</text>
    <text x="22" y="98" fill="#8d97a6" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="14">${m1Sub}</text>
  </g>
  <g transform="translate(432, 390)">
    <rect width="336" height="118" rx="14" fill="#12171e" stroke="#1f2732" stroke-width="1.5"/>
    <text x="22" y="32" fill="#8d97a6" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12" letter-spacing="0.1em">${m2Title}</text>
    <text x="22" y="70" fill="#f59e0b" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="30" font-weight="800">${m2Val}</text>
    <text x="22" y="98" fill="#8d97a6" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="14">${m2Sub}</text>
  </g>
  <g transform="translate(788, 390)">
    <rect width="336" height="118" rx="14" fill="#12171e" stroke="#1f2732" stroke-width="1.5"/>
    <text x="22" y="32" fill="#8d97a6" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12" letter-spacing="0.1em">${m3Title}</text>
    <text x="22" y="70" fill="#38bdf8" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="30" font-weight="800">${m3Val}</text>
    <text x="22" y="98" fill="#8d97a6" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="14">${m3Sub}</text>
  </g>

  <!-- Footer -->
  <line x1="76" y1="538" x2="1124" y2="538" stroke="#1f2732" stroke-width="1"/>
  <text x="76" y="568" fill="#34f5a6" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="16" font-weight="700">${domain}</text>
  <text x="1124" y="568" text-anchor="end" fill="#8d97a6" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="14" letter-spacing="0.06em">${footRight}</text>
</svg>`;
}

export function renderOgCompareSvg(rawSlug) {
  const cleaned = sanitizeOgText(rawSlug, 36);
  const slugKey = cleaned.toLowerCase();
  const vertical = COMPARE_VERTICAL_MAP[slugKey] || null;

  const verticalName = vertical ? vertical.name : (cleaned || "Custom Market");
  const displaySlug = vertical ? vertical.slug : (slugKey || "compare");
  const descText = vertical
    ? vertical.description.slice(0, 86)
    : "Compare Polymarket vs Kalshi odds, Dutch-book cost, and net-of-fee arbitrage edge";
  const categoryBadge = vertical
    ? `VERTICAL · ${vertical.name.toUpperCase()}`
    : "POLYMARKET × KALSHI COMPARE";
  const accent =
    slugKey === "crypto" || slugKey === "bitcoin"
      ? "#38bdf8"
      : slugKey === "fed-rates" || slugKey === "economics"
        ? "#f59e0b"
        : "#34f5a6";

  const safeName = escHtml(verticalName);
  const heroTitle1 = escHtml(`Polymarket vs Kalshi`);
  const heroTitle2Prefix = escHtml(`${verticalName} `);
  const heroTitle2Accent = escHtml("Arbitrage");
  const subhead = escHtml(descText);
  const badge = escHtml(categoryBadge);
  const routePath = escHtml(`arb.monis.dpdns.org/compare/${displaySlug}`);
  const footRight = escHtml("NET-OF-FEE DUTCH-BOOK · FREE MCP");
  const card1Val = escHtml(verticalName);
  const card1Sub = escHtml("Strict entity, date & bucket match");
  const card2Val = escHtml("Poly × Kalshi");
  const card2Sub = escHtml("YES ask + NO ask < $1.00 scanner");
  const card3Val = escHtml("Kalshi Fee");
  const card3Sub = escHtml("ceil(0.07 × P × (1 − P)) applied");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="Polymarket vs Kalshi ${safeName} Arbitrage — CrossArb">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#07090b"/>
      <stop offset="58%" stop-color="#0b1015"/>
      <stop offset="100%" stop-color="#0d1715"/>
    </linearGradient>
    <radialGradient id="glow" cx="84%" cy="18%" r="52%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    <pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M 48 0 L 0 0 0 48" fill="none" stroke="#1f2732" stroke-width="1" opacity="0.55"/>
    </pattern>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#grid)"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <rect x="36" y="36" width="1128" height="558" rx="22" fill="#0d1014" fill-opacity="0.92" stroke="#1f2732" stroke-width="1.5"/>

  <!-- Header -->
  <g transform="translate(76, 72)">
    <rect width="54" height="54" rx="14" fill="#34f5a6"/>
    <path d="M15 39L25 16h4l10 23h-6l-2-4.6h-8L21 39h-6zm9.8-9.2h4.4L27 24.4l-2.2 5.4z" fill="#07090b"/>
    <text x="72" y="25" fill="#edeae0" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="26" font-weight="800" letter-spacing="-0.02em">CrossArb</text>
    <text x="72" y="47" fill="#8d97a6" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="13" letter-spacing="0.12em">LIVE VERTICAL SPREAD SHEET</text>
  </g>
  <g transform="translate(790, 80)">
    <rect width="334" height="38" rx="19" fill="#12171e" stroke="${accent}" stroke-opacity="0.6" stroke-width="1.5"/>
    <circle cx="22" cy="19" r="5" fill="${accent}"/>
    <text x="38" y="24" fill="${accent}" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="13" font-weight="700" letter-spacing="0.06em">${badge}</text>
  </g>

  <!-- Hero -->
  <text x="76" y="226" fill="#edeae0" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="56" font-weight="800" letter-spacing="-0.03em">${heroTitle1}</text>
  <text x="76" y="296" fill="#edeae0" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="56" font-weight="800" letter-spacing="-0.03em">${heroTitle2Prefix}<tspan fill="${accent}">${heroTitle2Accent}</tspan></text>
  <text x="76" y="348" fill="#8d97a6" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="21" font-weight="500">${subhead}</text>

  <!-- Metric Cards -->
  <g transform="translate(76, 390)">
    <rect width="336" height="118" rx="14" fill="#12171e" stroke="#1f2732" stroke-width="1.5"/>
    <text x="22" y="32" fill="#8d97a6" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12" letter-spacing="0.1em">MARKET VERTICAL</text>
    <text x="22" y="70" fill="${accent}" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="28" font-weight="800">${card1Val}</text>
    <text x="22" y="98" fill="#8d97a6" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="14">${card1Sub}</text>
  </g>
  <g transform="translate(432, 390)">
    <rect width="336" height="118" rx="14" fill="#12171e" stroke="#1f2732" stroke-width="1.5"/>
    <text x="22" y="32" fill="#8d97a6" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12" letter-spacing="0.1em">CROSS-VENUE PAIR</text>
    <text x="22" y="70" fill="#edeae0" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="28" font-weight="800">${card2Val}</text>
    <text x="22" y="98" fill="#8d97a6" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="14">${card2Sub}</text>
  </g>
  <g transform="translate(788, 390)">
    <rect width="336" height="118" rx="14" fill="#12171e" stroke="#1f2732" stroke-width="1.5"/>
    <text x="22" y="32" fill="#8d97a6" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="12" letter-spacing="0.1em">FEE ADJUSTMENT</text>
    <text x="22" y="70" fill="#34f5a6" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="28" font-weight="800">${card3Val}</text>
    <text x="22" y="98" fill="#8d97a6" font-family="ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif" font-size="14">${card3Sub}</text>
  </g>

  <!-- Footer -->
  <line x1="76" y1="538" x2="1124" y2="538" stroke="#1f2732" stroke-width="1"/>
  <text x="76" y="568" fill="#34f5a6" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="16" font-weight="700">${routePath}</text>
  <text x="1124" y="568" text-anchor="end" fill="#8d97a6" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="14" letter-spacing="0.06em">${footRight}</text>
</svg>`;
}

/* ------------------------------------------------------------------ */
/* Live RSS 2.0 & JSON Feed 1.1 Syndication                            */
/* ------------------------------------------------------------------ */

export function escapeXml(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function safeFeedIsoDate(raw) {
  const ts = Date.parse(String(raw || ""));
  return Number.isFinite(ts) ? new Date(ts).toISOString() : new Date().toISOString();
}

function matchCompareVerticalSlug(opp) {
  const hay = `${opp?.title || ""} ${opp?.category || ""} ${opp?.kalshi?.ticker || ""} ${opp?.polymarket?.slug || ""}`;
  const priorityOrder = [
    "fed-rates",
    "bitcoin",
    "elections",
    "tech-ai",
    "geopolitics",
    "finance",
    "sports",
    "economics",
    "crypto",
    "politics"
  ];
  for (const slug of priorityOrder) {
    const vertical = COMPARE_VERTICAL_MAP[slug];
    if (vertical && vertical.keywords.test(hay)) return vertical.slug;
  }
  for (const vertical of COMPARE_VERTICALS) {
    if (
      vertical.categories.length === 1 &&
      vertical.categories[0] !== "other" &&
      String(opp?.category || "").toLowerCase() === vertical.categories[0]
    ) {
      return vertical.slug;
    }
  }
  return null;
}

function buildCrossArbFeedItems(snapshot, baseUrl = BASE_URL) {
  const cleanBase = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const fetchedIso = safeFeedIsoDate(snapshot?.fetchedAt || snapshot?.stats?.generatedAt);
  const opps = Array.isArray(snapshot?.opportunities) ? snapshot.opportunities.slice(0, 25) : [];

  if (!opps.length) {
    const hubUrl = `${cleanBase}/polymarket-vs-kalshi-arbitrage`;
    const fallbackText =
      "CrossArb is actively scanning Polymarket vs Kalshi (+ Limitless Base) prediction markets for Dutch-book arbitrage spreads with exact Kalshi taker fee math ceil_cent(0.07*P*(1-P)). Live pairs are currently refreshing; execute Polymarket legs in 1 click on Sharp CLOB V2 (https://sharp.monis.dpdns.org/).";
    return [
      {
        id: `crossarb:status:${fetchedIso.slice(0, 16)}`,
        url: hubUrl,
        title: "CrossArb Live Polymarket vs Kalshi Scanner — Refreshing Arbitrage Spreads",
        summary: fallbackText,
        contentText: fallbackText,
        contentHtml: `<p>${escHtml(fallbackText)}</p><p><a href="${escHtml(hubUrl)}">Open CrossArb Spread Hub</a> &middot; <a href="https://sharp.monis.dpdns.org/">1-Click Polymarket Execution on Sharp CLOB V2</a></p>`,
        publishedIso: fetchedIso,
        tags: ["polymarket", "kalshi", "arbitrage", "status"]
      }
    ];
  }

  return opps.map((opp, index) => {
    const verticalSlug = matchCompareVerticalSlug(opp);
    const itemUrl = verticalSlug
      ? `${cleanBase}/compare/${verticalSlug}`
      : `${cleanBase}/polymarket-vs-kalshi-arbitrage`;
    const badge = opp?.isNetArb ? "NET ARB" : opp?.isPureArb ? "GROSS ARB" : "DIVERGENCE";
    const netEdge = Number(opp?.netEdgePct ?? 0);
    const grossEdge = Number(opp?.grossEdgePct ?? 0);
    const midSpread = Number(opp?.midSpreadPct ?? 0);
    const bestCost = Number(opp?.bestCost ?? 0);
    const fee = Number(opp?.estimatedFee ?? 0);
    const polyMidPct = round2(Number(opp?.polymarket?.yesMid ?? 0) * 100);
    const kalshiMidPct = round2(Number(opp?.kalshi?.yesMid ?? 0) * 100);
    const confidencePct = Math.round(Number(opp?.matchConfidence ?? 0) * 100);
    const ticker = String(opp?.kalshi?.ticker || "").trim();
    const polySlug = String(opp?.polymarket?.slug || "").trim();
    const sharpUrl = polySlug
      ? `https://sharp.monis.dpdns.org/?slug=${encodeURIComponent(polySlug)}&src=crossarb-feed`
      : "https://sharp.monis.dpdns.org/";
    const direction = String(opp?.directionLabel || "Cross-venue spread");
    const marketTitle = String(opp?.title || `Matched Market #${index + 1}`);
    const edgeBadge = opp?.isNetArb
      ? `Net +${netEdge.toFixed(2)}%`
      : opp?.isPureArb
        ? `Gross +${grossEdge.toFixed(2)}%`
        : `Mid Spread ${midSpread.toFixed(2)}%`;

    const title = `[${badge} · ${edgeBadge}] ${marketTitle} — ${direction}`;
    const summary = `${direction}. Dutch-book cost $${bestCost.toFixed(3)} + Kalshi fee $${fee.toFixed(2)} | Gross ${grossEdge.toFixed(2)}% / Net ${netEdge.toFixed(2)}% | Mid spread ${midSpread.toFixed(2)}% (Polymarket ${polyMidPct}% vs Kalshi ${kalshiMidPct}%${ticker ? `, ${ticker}` : ""}, ${confidencePct}% match). 1-click Polymarket execution on Sharp CLOB V2: https://sharp.monis.dpdns.org/ (${sharpUrl}).`;
    const contentHtml = `<p><strong>${escHtml(badge)}</strong> (${escHtml(edgeBadge)}): ${escHtml(direction)}.</p><p>Dutch-book cost: $${escHtml(bestCost.toFixed(3))} &middot; Kalshi taker fee: $${escHtml(fee.toFixed(2))} &middot; Gross edge: ${escHtml(grossEdge.toFixed(2))}% &middot; Net edge: ${escHtml(netEdge.toFixed(2))}% &middot; Mid spread: ${escHtml(midSpread.toFixed(2))}% (Polymarket ${escHtml(polyMidPct)}% vs Kalshi ${escHtml(kalshiMidPct)}%${ticker ? ` · ${escHtml(ticker)}` : ""}).</p><p><a href="${escHtml(itemUrl)}">Inspect on CrossArb</a> &middot; <a href="${escHtml(sharpUrl)}">1-Click Polymarket Execution on Sharp CLOB V2</a></p>`;

    const tags = Array.from(
      new Set(
        [
          "polymarket",
          "kalshi",
          String(opp?.category || "markets").toLowerCase(),
          opp?.isNetArb ? "net-arb" : opp?.isPureArb ? "pure-arb" : "divergence",
          verticalSlug
        ].filter(Boolean)
      )
    );

    const rawId = String(opp?.id || `${opp?.polymarket?.id || index}-${ticker || index}`);
    return {
      id: `crossarb:${rawId}`,
      url: itemUrl,
      externalUrl: sharpUrl,
      title,
      summary,
      contentText: summary,
      contentHtml,
      publishedIso: fetchedIso,
      tags
    };
  });
}

export function renderCrossArbRssXml(snapshot, baseUrl = BASE_URL) {
  const cleanBase = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const feedUrl = `${cleanBase}/feed.xml`;
  const fetchedIso = safeFeedIsoDate(snapshot?.fetchedAt || snapshot?.stats?.generatedAt);
  const buildRfc2822 = new Date(fetchedIso).toUTCString();
  const items = buildCrossArbFeedItems(snapshot, cleanBase);

  const itemsXml = items
    .map((item) => {
      const pubRfc2822 = new Date(safeFeedIsoDate(item.publishedIso)).toUTCString();
      const cats = item.tags
        .map((t) => `      <category>${escapeXml(t)}</category>`)
        .join("\n");
      return [
        "    <item>",
        `      <title>${escapeXml(item.title)}</title>`,
        `      <link>${escapeXml(item.url)}</link>`,
        `      <guid isPermaLink="false">${escapeXml(item.id)}</guid>`,
        `      <pubDate>${escapeXml(pubRfc2822)}</pubDate>`,
        `      <description>${escapeXml(item.summary)}</description>`,
        cats,
        "    </item>"
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    "    <title>CrossArb — Live Polymarket vs Kalshi Arbitrage &amp; Spread Feed</title>",
    `    <link>${escapeXml(`${cleanBase}/`)}</link>`,
    `    <atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml"/>`,
    "    <description>Live Polymarket vs Kalshi (+ Limitless Base) arbitrage spreads with exact Dutch-book cost, Kalshi taker fee math, and 1-click Polymarket execution on Sharp CLOB V2 (https://sharp.monis.dpdns.org/).</description>",
    "    <language>en-us</language>",
    `    <lastBuildDate>${escapeXml(buildRfc2822)}</lastBuildDate>`,
    "    <ttl>2</ttl>",
    itemsXml,
    "  </channel>",
    "</rss>",
    ""
  ].join("\n");
}

export function renderCrossArbJsonFeed(snapshot, baseUrl = BASE_URL) {
  const cleanBase = String(baseUrl || BASE_URL).replace(/\/+$/, "");
  const items = buildCrossArbFeedItems(snapshot, cleanBase);

  return {
    version: "https://jsonfeed.org/version/1.1",
    title: "CrossArb — Live Polymarket vs Kalshi Arbitrage & Spread Feed",
    home_page_url: `${cleanBase}/`,
    feed_url: `${cleanBase}/feed.json`,
    description:
      "Live Polymarket vs Kalshi (+ Limitless Base) arbitrage spreads with exact Dutch-book cost, Kalshi taker fee math, and 1-click Polymarket execution on Sharp CLOB V2 (https://sharp.monis.dpdns.org/).",
    icon: `${cleanBase}/favicon.svg`,
    favicon: `${cleanBase}/favicon.svg`,
    language: "en-US",
    authors: [{ name: "CrossArb", url: `${cleanBase}/` }],
    items: items.map((item) => ({
      id: item.id,
      url: item.url,
      ...(item.externalUrl ? { external_url: item.externalUrl } : {}),
      title: item.title,
      summary: item.summary,
      content_text: item.contentText,
      content_html: item.contentHtml,
      date_published: item.publishedIso,
      tags: item.tags
    }))
  };
}

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */

const PAGE_HTML = "<!doctype html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"utf-8\">\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n  <title>CrossArb — Polymarket vs Kalshi Cross-Venue Arbitrage &amp; Spread Scanner</title>\n  <meta name=\"description\" content=\"Real-time Polymarket vs Kalshi (+ Limitless Base) prediction-market arbitrage &amp; divergence scanner. Exact Kalshi fee math, Discord/Telegram push alerts, free MCP server, and Base/Solana USDC Pro passes.\">\n  <meta name=\"theme-color\" content=\"#07090b\">\n  <meta property=\"og:title\" content=\"CrossArb — Polymarket vs Kalshi Arbitrage &amp; Spread Scanner\">\n  <meta property=\"og:description\" content=\"Strict entity/date/bucket matching across Polymarket &amp; Kalshi with exact Dutch-book cost, Kalshi taker fee math, and >=2% probability divergences.\">\n  <meta property=\"og:type\" content=\"website\">\n  <meta property=\"og:url\" content=\"https://arb.monis.dpdns.org/\">\n  <meta property=\"og:image\" content=\"https://arb.monis.dpdns.org/og/default.svg\">\n  <meta property=\"og:image:width\" content=\"1200\">\n  <meta property=\"og:image:height\" content=\"630\">\n  <meta name=\"twitter:card\" content=\"summary_large_image\">\n  <meta name=\"twitter:title\" content=\"CrossArb — Polymarket vs Kalshi Arbitrage &amp; Spread Scanner\">\n  <meta name=\"twitter:description\" content=\"Strict entity/date/bucket matching across Polymarket &amp; Kalshi with exact Dutch-book cost, Kalshi taker fee math, and >=2% probability divergences.\">\n  <meta name=\"twitter:image\" content=\"https://arb.monis.dpdns.org/og/default.svg\">\n  <link rel=\"canonical\" href=\"https://arb.monis.dpdns.org/\">\n  <link rel=\"alternate\" type=\"application/rss+xml\" title=\"CrossArb Live Arbitrage RSS Feed\" href=\"https://arb.monis.dpdns.org/feed.xml\">\n  <link rel=\"alternate\" type=\"application/feed+json\" title=\"CrossArb Live Arbitrage JSON Feed\" href=\"https://arb.monis.dpdns.org/feed.json\">\n  <link rel=\"icon\" href=\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%2334f5a6'/%3E%3Cpath d='M18 44L30 20h4l12 24h-7l-2.4-5.2h-9.2L25 44h-7zm11.6-10.4h4.8L32 28.2l-2.4 5.4z' fill='%2307090b'/%3E%3C/svg%3E\" type=\"image/svg+xml\">\n  <script type=\"application/ld+json\">\n  {\n    \"@context\": \"https://schema.org\",\n    \"@type\": \"SoftwareApplication\",\n    \"name\": \"CrossArb\",\n    \"applicationCategory\": \"FinanceApplication\",\n    \"operatingSystem\": \"Web\",\n    \"url\": \"https://arb.monis.dpdns.org/\",\n    \"description\": \"Real-time Polymarket vs Kalshi (+ Limitless Base) prediction-market arbitrage and spread scanner with exact Kalshi taker fee math, MCP tools, and USDC Pro alerts.\",\n    \"offers\": {\n      \"@type\": \"Offer\",\n      \"price\": \"0\",\n      \"priceCurrency\": \"USD\"\n    },\n    \"softwareVersion\": \"1.0.0\"\n  }\n  </script>\n  <style>\n    :root{\n      --bg:#07090b;\n      --panel:#0d1014;\n      --panel-2:#12161c;\n      --line:#21262e;\n      --line-soft:rgba(255,255,255,.075);\n      --text:#eef1f4;\n      --muted:#949ca8;\n      --muted-2:#666f7d;\n      --mint:#34f5a6;\n      --gold:#fbbf24;\n      --azure:#60a5fa;\n      --red:#fb7185;\n      --serif:\"Iowan Old Style\",\"Palatino Linotype\",\"Book Antiqua\",Palatino,Georgia,serif;\n      --mono:\"SFMono-Regular\",ui-monospace,Menlo,Consolas,monospace;\n      --sans:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,\"Segoe UI\",sans-serif;\n    }\n    *{box-sizing:border-box}\n    [hidden]{display:none!important}\n    html{scroll-behavior:smooth;overflow-x:hidden}\n    body{\n      margin:0;\n      min-height:100vh;\n      overflow-x:hidden;\n      color:var(--text);\n      background:\n        radial-gradient(1050px 540px at 6% -10%,rgba(52,245,166,.10),transparent 60%),\n        radial-gradient(880px 480px at 94% -8%,rgba(251,191,36,.07),transparent 56%),\n        var(--bg);\n      font-family:var(--sans);\n      -webkit-font-smoothing:antialiased;\n      text-rendering:optimizeLegibility;\n    }\n    a{color:inherit}\n    button,input,select{font:inherit}\n    button{cursor:pointer}\n    ::selection{background:var(--mint);color:#07090b}\n    .wrap{max-width:1280px;margin:0 auto;padding:0 24px}\n\n    /* Topbar */\n    .topbar{\n      position:sticky;top:0;z-index:50;\n      border-bottom:1px solid var(--line-soft);\n      background:rgba(7,9,11,.84);\n      backdrop-filter:blur(16px);\n    }\n    .topbar-in{\n      max-width:1280px;margin:0 auto;padding:14px 24px;\n      display:flex;align-items:center;justify-content:space-between;gap:14px;\n    }\n    .brand{display:flex;align-items:center;gap:10px;text-decoration:none;font-family:var(--mono);font-size:12px;letter-spacing:.2em;font-weight:700;white-space:nowrap}\n    .brand-mark{\n      width:30px;height:30px;border-radius:8px;background:var(--mint);color:#07090b;\n      display:grid;place-items:center;font-family:var(--serif);font-size:17px;font-weight:800;letter-spacing:0;\n      box-shadow:0 0 24px rgba(52,245,166,.22);\n    }\n    .nav{display:flex;align-items:center;gap:22px;font-family:var(--mono);font-size:10px;letter-spacing:.13em;text-transform:uppercase;color:var(--muted)}\n    .nav a{text-decoration:none;transition:color .16s}\n    .nav a:hover{color:var(--mint)}\n    .top-right{display:flex;align-items:center;gap:10px}\n    .live-pill{\n      display:inline-flex;align-items:center;gap:7px;padding:6px 11px;border-radius:999px;\n      border:1px solid rgba(52,245,166,.26);background:rgba(52,245,166,.07);\n      color:var(--mint);font-family:var(--mono);font-size:9px;letter-spacing:.14em;white-space:nowrap;\n    }\n    .dot{width:6px;height:6px;border-radius:50%;background:var(--mint);animation:pulse 2.2s infinite}\n    @keyframes pulse{\n      0%{box-shadow:0 0 0 0 rgba(52,245,166,.45)}\n      70%{box-shadow:0 0 0 7px rgba(52,245,166,0)}\n      100%{box-shadow:0 0 0 0 rgba(52,245,166,0)}\n    }\n    .pro-chip{\n      display:none;padding:6px 10px;border-radius:999px;background:var(--mint);color:#07090b;\n      font-family:var(--mono);font-size:9px;font-weight:800;letter-spacing:.12em;white-space:nowrap;\n    }\n    .pro-chip.on{display:inline-flex}\n\n    /* Buttons */\n    .btn{\n      display:inline-flex;align-items:center;justify-content:center;gap:7px;\n      min-height:40px;padding:0 16px;border-radius:9px;\n      text-decoration:none;font-family:var(--mono);font-size:11px;letter-spacing:.07em;\n      transition:transform .15s,border-color .15s,background .15s,color .15s;white-space:nowrap;\n    }\n    .btn:hover{transform:translateY(-1px)}\n    .btn.primary{background:var(--mint);border:1px solid var(--mint);color:#07090b;font-weight:800}\n    .btn.ghost{background:rgba(255,255,255,.025);border:1px solid var(--line);color:var(--text)}\n    .btn.ghost:hover{border-color:#3a4350}\n    .btn.danger{background:rgba(251,113,133,.10);border:1px solid rgba(251,113,133,.32);color:var(--red)}\n    .btn.sm{min-height:32px;padding:0 11px;font-size:10px}\n    .btn:disabled{opacity:.5;cursor:wait;transform:none}\n\n    /* Hero */\n    .hero{padding:64px 0 32px}\n    .eyebrow{font-family:var(--mono);font-size:10px;letter-spacing:.22em;text-transform:uppercase;color:var(--muted);margin-bottom:18px}\n    h1{\n      font-family:var(--serif);font-weight:400;\n      font-size:clamp(38px,6.2vw,76px);\n      line-height:.98;letter-spacing:-.04em;margin:0;max-width:920px;\n    }\n    h1 em{font-style:italic;color:var(--mint)}\n    .lede{max-width:650px;margin:20px 0 0;color:#b4bcc8;font-size:15.5px;line-height:1.65}\n    .lede strong{color:var(--text);font-weight:600}\n    .hero-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:26px}\n\n    /* Stats strip */\n    .stats-grid{\n      display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;\n      margin:26px 0 22px;\n    }\n    .stat-card{\n      background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:15px 16px;\n    }\n    .stat-k{font-family:var(--mono);font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}\n    .stat-v{font-family:var(--mono);font-size:24px;font-weight:700;margin-top:7px;font-variant-numeric:tabular-nums}\n    .stat-v.mint{color:var(--mint)}\n    .stat-v.gold{color:var(--gold)}\n    .stat-v.azure{color:var(--azure)}\n    .stat-sub{font-size:11.5px;color:var(--muted-2);margin-top:4px;font-family:var(--mono)}\n\n    /* Venue bar */\n    .venue-bar{\n      display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;\n      padding:11px 15px;border-radius:10px;border:1px solid var(--line-soft);background:rgba(13,16,20,.75);\n      font-family:var(--mono);font-size:11px;color:var(--muted);margin-bottom:22px;\n    }\n    .venue-chips{display:flex;flex-wrap:wrap;gap:8px;align-items:center}\n    .vchip{\n      display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border-radius:999px;\n      border:1px solid var(--line);background:var(--panel-2);color:var(--text);font-size:10px;\n    }\n    .vchip .vdot{width:6px;height:6px;border-radius:50%;background:var(--mint)}\n    .vchip.warn .vdot{background:var(--gold)}\n\n    /* Controls & Tabs */\n    .panel{background:var(--panel);border:1px solid var(--line);border-radius:14px;overflow:hidden}\n    .controls{\n      display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;\n      padding:16px 18px;border-bottom:1px solid var(--line-soft);\n    }\n    .tabs{display:flex;flex-wrap:wrap;gap:6px}\n    .tab{\n      padding:8px 13px;border-radius:8px;border:1px solid var(--line);background:transparent;\n      color:var(--muted);font-family:var(--mono);font-size:11px;letter-spacing:.04em;transition:all .15s;\n    }\n    .tab:hover{color:var(--text);border-color:#3a4350}\n    .tab.active{background:rgba(52,245,166,.12);border-color:rgba(52,245,166,.45);color:var(--mint);font-weight:700}\n    .filters{display:flex;flex-wrap:wrap;align-items:center;gap:8px}\n    .input,.select{\n      background:var(--panel-2);border:1px solid var(--line);border-radius:8px;color:var(--text);\n      padding:8px 11px;font-size:12px;min-height:36px;outline:none;\n    }\n    .input:focus,.select:focus{border-color:rgba(52,245,166,.55)}\n    .input.search{width:210px}\n\n    /* Table */\n    .table-wrap{width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}\n    table{width:100%;border-collapse:collapse;min-width:980px;font-size:12.5px}\n    th{\n      text-align:left;padding:11px 14px;font-family:var(--mono);font-size:10px;letter-spacing:.11em;\n      text-transform:uppercase;color:var(--muted);border-bottom:1px solid var(--line);\n      background:rgba(18,22,28,.75);white-space:nowrap;\n    }\n    td{\n      padding:13px 14px;border-bottom:1px solid var(--line-soft);vertical-align:middle;\n      font-variant-numeric:tabular-nums;\n    }\n    tbody tr:hover{background:rgba(255,255,255,.02)}\n    .mkt-title{font-weight:600;color:var(--text);line-height:1.38;max-width:300px}\n    .mkt-meta{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:5px;font-family:var(--mono);font-size:10px;color:var(--muted)}\n    .badge{\n      display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;\n      font-family:var(--mono);font-size:9.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;\n    }\n    .badge.net{background:rgba(52,245,166,.16);color:var(--mint);border:1px solid rgba(52,245,166,.38)}\n    .badge.gross{background:rgba(251,191,36,.15);color:var(--gold);border:1px solid rgba(251,191,36,.38)}\n    .badge.div{background:rgba(96,165,250,.15);color:var(--azure);border:1px solid rgba(96,165,250,.38)}\n    .badge.track{background:rgba(148,156,168,.12);color:var(--muted);border:1px solid rgba(148,156,168,.25)}\n    .badge.cat{background:rgba(255,255,255,.04);color:#b9c2cf;border:1px solid var(--line)}\n    .dir-cell{font-family:var(--mono);font-size:11px;line-height:1.45;white-space:nowrap}\n    .mono{font-family:var(--mono)}\n    .num-pos{color:var(--mint);font-weight:700}\n    .num-warn{color:var(--gold);font-weight:700}\n    .num-neg{color:var(--muted)}\n    .num-div{color:var(--azure);font-weight:700}\n    .sub-num{display:block;font-size:10.5px;color:var(--muted);margin-top:3px}\n    .conf-pill{\n      display:inline-flex;align-items:center;padding:3px 8px;border-radius:6px;\n      background:rgba(52,245,166,.10);border:1px solid rgba(52,245,166,.26);\n      color:var(--mint);font-family:var(--mono);font-size:11px;font-weight:700;\n    }\n    .links-cell{display:flex;flex-wrap:wrap;gap:6px;white-space:nowrap}\n    .vlink{\n      display:inline-flex;align-items:center;gap:4px;padding:5px 9px;border-radius:7px;\n      border:1px solid var(--line);background:var(--panel-2);text-decoration:none;\n      font-family:var(--mono);font-size:10.5px;color:var(--text);transition:border-color .15s,color .15s;\n    }\n    .vlink:hover{border-color:var(--mint);color:var(--mint)}\n    .vlink.sharp{\n      border-color:rgba(52,245,166,.4);background:rgba(52,245,166,.10);\n      color:var(--mint);font-weight:700;\n    }\n    .vlink.sharp:hover{background:rgba(52,245,166,.18);border-color:var(--mint)}\n    .empty-row{padding:36px 20px;text-align:center;color:var(--muted);font-family:var(--mono);font-size:12px}\n\n    .risk-note{\n      padding:12px 18px;border-top:1px solid var(--line-soft);background:rgba(251,191,36,.04);\n      color:#c9bfa4;font-size:12px;line-height:1.5;display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;align-items:center;\n    }\n\n    /* Sections */\n    .section{margin-top:44px}\n    .sec-head{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:12px;margin-bottom:18px}\n    .sec-title{font-family:var(--serif);font-size:32px;font-weight:400;margin:0;letter-spacing:-.02em}\n    .sec-sub{color:var(--muted);font-size:13.5px;margin:6px 0 0}\n    .two-col{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}\n    .card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:22px;min-width:0}\n    .card h3{margin:0 0 8px;font-family:var(--serif);font-size:22px;font-weight:400}\n    .card p{margin:0 0 14px;color:var(--muted);font-size:13.5px;line-height:1.6}\n    pre{\n      margin:0;padding:13px 14px;border-radius:10px;background:#080a0d;border:1px solid var(--line);\n      font-family:var(--mono);font-size:11.5px;color:#d6dde8;overflow-x:auto;max-width:100%;line-height:1.55;\n    }\n\n    /* Alerts Form */\n    .form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}\n    .field{display:flex;flex-direction:column;gap:6px}\n    .field.full{grid-column:1 / -1}\n    .field label{font-family:var(--mono);font-size:10px;letter-spacing:.11em;text-transform:uppercase;color:var(--muted)}\n    .check-row{display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--text);margin-top:4px}\n    .status-msg{margin-top:12px;font-family:var(--mono);font-size:11.5px;min-height:18px}\n    .status-msg.ok{color:var(--mint)}\n    .status-msg.err{color:var(--red)}\n\n    /* Pricing cards */\n    .plan-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}\n    .plan-card{\n      background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:22px;\n      display:flex;flex-direction:column;justify-content:space-between;gap:14px;\n    }\n    .plan-card.featured{border-color:rgba(52,245,166,.45);background:linear-gradient(180deg,rgba(52,245,166,.06),var(--panel))}\n    .price{font-family:var(--mono);font-size:32px;font-weight:800;color:var(--text)}\n    .price span{font-size:13px;font-weight:400;color:var(--muted)}\n    .plan-list{margin:0;padding-left:18px;color:#c3cbd6;font-size:13px;line-height:1.7}\n\n    /* Modal */\n    .modal-bg{\n      position:fixed;inset:0;z-index:100;background:rgba(4,6,8,.78);backdrop-filter:blur(8px);\n      display:grid;place-items:center;padding:18px;\n    }\n    .modal{\n      width:100%;max-width:560px;max-height:92vh;overflow-y:auto;\n      background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:22px;\n    }\n    .modal-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px}\n    .modal-head h2{margin:0;font-family:var(--serif);font-size:26px;font-weight:400}\n    .chain-tabs{display:flex;gap:8px;margin:12px 0}\n    .addr-box{\n      display:flex;align-items:center;justify-content:space-between;gap:10px;\n      padding:10px 12px;border-radius:9px;background:#080a0d;border:1px solid var(--line);\n      font-family:var(--mono);font-size:11.5px;word-break:break-all;\n    }\n\n    /* Footer */\n    footer{\n      margin-top:64px;border-top:1px solid var(--line-soft);padding:28px 0 42px;\n      color:var(--muted);font-size:12px;\n    }\n    .foot-in{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:14px}\n    .foot-links{display:flex;flex-wrap:wrap;gap:16px;font-family:var(--mono);font-size:11px}\n    .foot-links a{text-decoration:none;color:var(--muted);transition:color .15s}\n    .foot-links a:hover{color:var(--mint)}\n    .step-tag{display:inline-block;margin-right:6px;padding:2px 6px;border-radius:4px;background:rgba(46,230,166,.12);color:var(--mint);font-family:var(--mono);font-size:10px;font-weight:700;text-transform:uppercase}\n    .checkout-panel{margin:12px 0;padding:12px;border:1px solid rgba(46,230,166,.35);border-radius:10px;background:rgba(46,230,166,.05)}\n    .checkout-panel[hidden]{display:none}\n    .exact-amount-val{font-family:var(--mono);font-size:18px;font-weight:700;color:var(--mint)}\n\n    /* Responsive (Mobile 390px & Tablet) */\n    @media (max-width: 960px){\n      .stats-grid{grid-template-columns:repeat(2,minmax(0,1fr))}\n      .two-col,.plan-grid,.form-grid{grid-template-columns:minmax(0,1fr)}\n      .nav{display:none}\n    }\n    @media (max-width: 560px){\n      .wrap,.topbar-in{padding-left:14px;padding-right:14px}\n      .hero{padding:36px 0 22px}\n      .live-pill{display:none}\n      .stats-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}\n      .stat-v{font-size:20px}\n      .input.search{width:100%}\n      .filters{width:100%}\n      .controls{padding:13px}\n      .hero-actions .btn{white-space:normal;max-width:100%;text-align:center}\n    }\n  </style>\n</head>\n<body>\n  <header class=\"topbar\">\n    <div class=\"topbar-in\">\n      <a class=\"brand\" href=\"/\">\n        <span class=\"brand-mark\">A</span>\n        <span>CROSSARB</span>\n      </a>\n      <nav class=\"nav\" aria-label=\"Primary\">\n        <a href=\"#scanner\">Scanner</a>\n        <a href=\"#alerts\">Push Alerts</a>\n        <a href=\"#mcp\">MCP &amp; API</a>\n        <a href=\"#pricing\">Pro USDC</a>\n      </nav>\n      <div class=\"top-right\">\n        <span class=\"live-pill\"><span class=\"dot\"></span>LIVE FEED</span>\n        <span id=\"pro-chip\" class=\"pro-chip\">PRO ACTIVE</span>\n        <button id=\"signout-btn\" class=\"btn ghost sm\" data-action=\"signout\" hidden>Sign out</button>\n        <button class=\"btn primary sm\" data-action=\"open-pro\">Unlock Pro</button>\n      </div>\n    </div>\n  </header>\n\n  <main class=\"wrap\">\n    <section class=\"hero\">\n      <div class=\"eyebrow\">Polymarket &times; Kalshi &times; Limitless Base &middot; Live Cross-Venue Desk</div>\n      <h1>Spot <em>exact</em> cross-venue prediction arbs before fees eat the spread.</h1>\n      <p class=\"lede\">\n        <strong>CrossArb</strong> pairs identical Polymarket and Kalshi contracts using strict entity, date, and Fed/team/candidate bucket matching &mdash; never fuzzy noise. Every row calculates exact Dutch-book cost (<code>YES_ask + NO_ask</code>), Kalshi&rsquo;s dynamic taker fee (<code>ceil(0.07&middot;P&middot;(1-P))</code>), annualized APR, and &ge;2% probability divergences.\n      </p>\n      <div class=\"hero-actions\">\n        <a class=\"btn primary\" href=\"#scanner\">Explore Live Spreads</a>\n        <button class=\"btn ghost\" data-action=\"open-pro\">Activate Pro ($7/7d &middot; $19/30d USDC)</button>\n        <a class=\"btn ghost\" href=\"#mcp\">Free MCP Server</a>\n      </div>\n    </section>\n\n    <section class=\"stats-grid\" aria-label=\"Live summary metrics\">\n      <div class=\"stat-card\">\n        <div class=\"stat-k\">Matched Pairs</div>\n        <div id=\"st-matched\" class=\"stat-v\">&mdash;</div>\n        <div id=\"st-scanned\" class=\"stat-sub\">Scanning venues&hellip;</div>\n      </div>\n      <div class=\"stat-card\">\n        <div class=\"stat-k\">Net Arbs (Post-Fee)</div>\n        <div id=\"st-net\" class=\"stat-v mint\">&mdash;</div>\n        <div id=\"st-best-net\" class=\"stat-sub\">Net cost &lt; $1.00</div>\n      </div>\n      <div class=\"stat-card\">\n        <div class=\"stat-k\">Pure Arbs (&lt; $1)</div>\n        <div id=\"st-pure\" class=\"stat-v gold\">&mdash;</div>\n        <div id=\"st-best-gross\" class=\"stat-sub\">Gross cost &lt; $1.00</div>\n      </div>\n      <div class=\"stat-card\">\n        <div class=\"stat-k\">Divergences (&ge; 2%)</div>\n        <div id=\"st-div\" class=\"stat-v azure\">&mdash;</div>\n        <div id=\"st-max-mid\" class=\"stat-sub\">Mid-price spread</div>\n      </div>\n      <div class=\"stat-card\">\n        <div class=\"stat-k\">Tier &amp; Refresh</div>\n        <div id=\"st-tier\" class=\"stat-v\">FREE</div>\n        <div id=\"st-updated\" class=\"stat-sub\">Top 10 preview</div>\n      </div>\n    </section>\n\n    <div class=\"venue-bar\">\n      <div class=\"venue-chips\">\n        <span id=\"vc-poly\" class=\"vchip\"><span class=\"vdot\"></span>Polymarket: &mdash;</span>\n        <span id=\"vc-kalshi\" class=\"vchip\"><span class=\"vdot\"></span>Kalshi: &mdash;</span>\n        <span id=\"vc-limitless\" class=\"vchip\"><span class=\"vdot\"></span>Limitless Base: &mdash;</span>\n      </div>\n      <div>Strict matcher threshold: <strong>&ge; 65% confidence</strong> &middot; Auto-refresh 45s</div>\n    </div>\n\n    <section id=\"scanner\" class=\"panel\" aria-label=\"Live arbitrage scanner\">\n      <div class=\"controls\">\n        <div class=\"tabs\" role=\"tablist\">\n          <button class=\"tab active\" data-tab=\"all\" role=\"tab\" aria-selected=\"true\">All Matched</button>\n          <button class=\"tab\" data-tab=\"arb\" role=\"tab\" aria-selected=\"false\">Pure Arbs &lt; $1</button>\n          <button class=\"tab\" data-tab=\"divergence\" role=\"tab\" aria-selected=\"false\">Divergences &ge; 2%</button>\n        </div>\n        <div class=\"filters\">\n          <input id=\"f-query\" class=\"input search\" type=\"search\" placeholder=\"Filter Fed, Rubio, NBA, 49ers…\">\n          <select id=\"f-cat\" class=\"select\" aria-label=\"Category filter\">\n            <option value=\"\">All Categories (Pro)</option>\n            <option value=\"macro\">Macro</option>\n            <option value=\"politics\">Politics</option>\n            <option value=\"sports\">Sports</option>\n            <option value=\"crypto\">Crypto</option>\n          </select>\n          <button class=\"btn ghost sm\" data-action=\"refresh\">Refresh</button>\n          <button id=\"csv-btn\" class=\"btn ghost sm\" data-action=\"download-csv\">CSV (Pro)</button>\n        </div>\n      </div>\n\n      <div class=\"table-wrap\">\n        <table>\n          <thead>\n            <tr>\n              <th>Market</th>\n              <th>Direction</th>\n              <th>Poly Ask</th>\n              <th>Kalshi Ask</th>\n              <th>Combined Cost</th>\n              <th>Gross / Net Edge</th>\n              <th>Confidence</th>\n              <th>Close</th>\n              <th>Direct Links</th>\n            </tr>\n          </thead>\n          <tbody id=\"spreads-body\">\n            <tr><td colspan=\"9\" class=\"empty-row\">Loading live Polymarket &amp; Kalshi orderbooks&hellip;</td></tr>\n          </tbody>\n        </table>\n      </div>\n\n      <div class=\"risk-note\">\n        <span><strong>Resolution-Rule Notice:</strong> Polymarket settles via UMA Optimistic Oracle; Kalshi settles via CFTC contract rules. Always confirm identical resolution dates &amp; sources before executing both legs.</span>\n        <span id=\"tier-banner\" class=\"mono\">Showing Free Top 10 &middot; <a href=\"#pricing\" style=\"color:var(--mint)\">Unlock 100 pairs &rarr;</a></span>\n      </div>\n    </section>\n\n    <section id=\"alerts\" class=\"section\">\n      <div class=\"sec-head\">\n        <div>\n          <h2 class=\"sec-title\">Real-Time Discord &amp; Telegram Push Alerts</h2>\n          <p class=\"sec-sub\">Cron scanner runs every 3 minutes (<code>*/3 * * * *</code>) with 6-hour deduplication per pair.</p>\n        </div>\n      </div>\n      <div class=\"card\">\n        <div id=\"alerts-locked\">\n          <h3>Pro Push Alerts Desk</h3>\n          <p>Receive instant Discord Embed or Telegram alerts whenever a matched Polymarket &times; Kalshi pair crosses your gross edge or mid-spread threshold. Activate a $7/7d or $19/30d USDC pass to configure webhooks.</p>\n          <button class=\"btn primary\" data-action=\"open-pro\">Unlock Pro Alerts ($7 USDC)</button>\n        </div>\n        <form id=\"alerts-form\" hidden>\n          <div class=\"form-grid\">\n            <div class=\"field full\">\n              <label for=\"a-discord\">Discord Webhook URL</label>\n              <input id=\"a-discord\" class=\"input\" type=\"url\" placeholder=\"https://discord.com/api/webhooks/123456789/token\">\n            </div>\n            <div class=\"field\">\n              <label for=\"a-tg\">Telegram Chat ID or @channel</label>\n              <input id=\"a-tg\" class=\"input\" type=\"text\" placeholder=\"-1001234567890 or @my_desk\">\n            </div>\n            <div class=\"field\">\n              <label for=\"a-query\">Optional Keyword Filter</label>\n              <input id=\"a-query\" class=\"input\" type=\"text\" placeholder=\"e.g. Fed, NBA, recession\">\n            </div>\n            <div class=\"field\">\n              <label for=\"a-edge\">Min Gross Edge % (Arbs)</label>\n              <input id=\"a-edge\" class=\"input\" type=\"number\" step=\"0.1\" value=\"0.5\">\n            </div>\n            <div class=\"field\">\n              <label for=\"a-spread\">Min Mid Spread % (Divergences)</label>\n              <input id=\"a-spread\" class=\"input\" type=\"number\" step=\"0.1\" value=\"2.0\">\n            </div>\n            <div class=\"field\">\n              <label for=\"a-conf\">Min Match Confidence (65-100)</label>\n              <input id=\"a-conf\" class=\"input\" type=\"number\" min=\"65\" max=\"100\" value=\"80\">\n            </div>\n            <div class=\"field\" style=\"justify-content:flex-end\">\n              <label class=\"check-row\"><input id=\"a-only-arbs\" type=\"checkbox\"> Alert on Pure Arbs (&lt; $1) only</label>\n            </div>\n          </div>\n          <div class=\"hero-actions\" style=\"margin-top:18px\">\n            <button type=\"submit\" class=\"btn primary sm\">Save Alert Rule</button>\n            <button type=\"button\" class=\"btn ghost sm\" data-action=\"test-alert\">Send Test Alert</button>\n            <button type=\"button\" class=\"btn danger sm\" data-action=\"delete-alert\">Delete Rule</button>\n          </div>\n          <div id=\"alerts-status\" class=\"status-msg\"></div>\n        </form>\n      </div>\n    </section>\n\n    <section id=\"mcp\" class=\"section\">\n      <div class=\"sec-head\">\n        <div>\n          <h2 class=\"sec-title\">Free Streamable HTTP MCP &amp; REST API</h2>\n          <p class=\"sec-sub\">Connect Claude Desktop, Cursor, Windsurf, or Codex directly to live Polymarket &times; Kalshi spreads.</p>\n        </div>\n      </div>\n      <div class=\"two-col\">\n        <div class=\"card\">\n          <h3>Streamable HTTP MCP (3 Tools)</h3>\n          <p><code>get_cross_venue_arbs</code> (free top 10), <code>search_matched_markets</code> (free keyword search), and <code>get_pro_cross_venue_arbs</code> (up to 100 pairs + filters).</p>\n<pre>{\n  \"mcpServers\": {\n    \"crossarb\": {\n      \"url\": \"https://arb.monis.dpdns.org/mcp\"\n    }\n  }\n}</pre>\n        </div>\n        <div class=\"card\">\n          <h3>Zero-Auth REST Quickstart</h3>\n          <p>Query live matched spreads or search by topic directly from any script or trading bot.</p>\n<pre>curl -sS \"https://arb.monis.dpdns.org/api/spreads?tab=arb\"\n\n# Pro API (up to 100 pairs, filters &amp; CSV):\ncurl -sS \"https://arb.monis.dpdns.org/api/pro/spreads?format=csv\" \\\n  -H \"Authorization: Bearer arb_...\"</pre>\n        </div>\n      </div>\n    </section>\n\n    <section id=\"pricing\" class=\"section\">\n      <div class=\"sec-head\">\n        <div>\n          <h2 class=\"sec-title\">Self-Serve Base &amp; Solana USDC Passes</h2>\n          <p class=\"sec-sub\">No account or recurring subscription required. On-chain USDC verification activates your Pro API key immediately.</p>\n        </div>\n      </div>\n      <div class=\"plan-grid\">\n        <div class=\"plan-card\">\n          <div>\n            <div class=\"eyebrow\" style=\"margin-bottom:8px\">7-Day Pass</div>\n            <div class=\"price\">$7 <span>USDC / 7 days</span></div>\n            <ul class=\"plan-list\" style=\"margin-top:14px\">\n              <li>Up to 100 live matched Polymarket &times; Kalshi pairs</li>\n              <li>Full category, edge, confidence &amp; spread filters + CSV export</li>\n              <li>Real-time Discord Webhook &amp; Telegram push alerts (every 3 min)</li>\n              <li>Pro MCP tool <code>get_pro_cross_venue_arbs</code></li>\n            </ul>\n          </div>\n          <button class=\"btn ghost\" data-action=\"open-pro\" data-plan-pick=\"pass7\">Activate 7-Day Pass ($7 USDC)</button>\n        </div>\n        <div class=\"plan-card featured\">\n          <div>\n            <div class=\"eyebrow\" style=\"margin-bottom:8px;color:var(--mint)\">Pro 30 &middot; Best Value</div>\n            <div class=\"price\">$19 <span>USDC / 30 days</span></div>\n            <ul class=\"plan-list\" style=\"margin-top:14px\">\n              <li>Everything in 7-Day Pass for a full 30-day trading cycle</li>\n              <li>Covers FOMC meetings, macro releases, sports &amp; election cycles</li>\n              <li>Stateless <code>arb_...</code> Bearer key with idempotent KV replay protection</li>\n              <li>Pay on Base or Solana USDC &mdash; instant self-service verification</li>\n            </ul>\n          </div>\n          <button class=\"btn primary\" data-action=\"open-pro\" data-plan-pick=\"pro30\">Activate Pro 30 ($19 USDC)</button>\n        </div>\n      </div>\n      <div class=\"card\" style=\"margin-top:16px\">\n        <h3>Automated Agent Billing (x402)</h3>\n        <p style=\"margin:0\">AI agents and scripts can discover per-call access at <a href=\"/.well-known/x402\"><code>GET /.well-known/x402</code></a> and fetch the full Pro dataset for <code>$0.01 USDC</code> per call via <a href=\"/api/x402/arbs\"><code>GET /api/x402/arbs</code></a> on Base or Solana — no account required.</p>\n      </div>\n      <div class=\"card\" id=\"agentroute-exec\" style=\"margin-top:16px\">\n        <h3>1-Click Cross-Chain Rebalance (AgentRoute)</h3>\n        <p style=\"margin:0 0 10px\">Move USDC between Base, Polygon (Polymarket), Arbitrum &amp; Solana with zero signup. Non-custodial unsigned tx, 0.25% transparent route fee.</p>\n        <div style=\"display:flex;flex-wrap:wrap;gap:8px\">\n          <a class=\"btn primary sm\" href=\"https://sharp.monis.dpdns.org/?src=crossarb\" target=\"_blank\" rel=\"noopener\">&#9889; Trade Poly Leg (Sharp CLOB V2) &rarr;</a>\n          <a class=\"btn ghost sm\" href=\"https://route.monis.dpdns.org/?mode=bridge&amp;fromChain=base&amp;toChain=polygon&amp;tokenIn=USDC&amp;amount=250&amp;src=crossarb\" target=\"_blank\" rel=\"noopener\">Bridge Base &rarr; Polygon USDC &rarr;</a>\n          <a class=\"btn ghost sm\" href=\"https://route.monis.dpdns.org/?mode=bridge&amp;fromChain=arbitrum&amp;toChain=base&amp;tokenIn=USDC&amp;amount=250&amp;src=crossarb\" target=\"_blank\" rel=\"noopener\">Bridge Arb &rarr; Base USDC &rarr;</a>\n          <a class=\"btn ghost sm\" href=\"https://route.monis.dpdns.org/?chain=solana&amp;tokenIn=SOL&amp;tokenOut=USDC&amp;amount=1&amp;src=crossarb\" target=\"_blank\" rel=\"noopener\">Swap SOL &rarr; USDC &rarr;</a>\n        </div>\n        <p style=\"margin:10px 0 0;font-size:12px\">Terminal &amp; Agent CLI for the Polymarket leg (non-custodial local EIP-712, transparent 15/5 bps builder fee): <code>npx @moni73/sharp-poly-cli</code></p>\n      </div>\n    </section>\n  </main>\n\n  <footer>\n    <div class=\"wrap foot-in\">\n      <div class=\"mono\">CrossArb v1.0.0 &middot; Read-only cross-venue analytics, not financial advice.</div>\n      <div class=\"foot-links\">\n        <a href=\"https://glama.ai/mcp/connectors/io.github.adityawirawan002/crossarb\" rel=\"noopener\">Glama MCP</a>\n        <a href=\"/.well-known/mcp.json\">MCP</a>\n        <a href=\"https://route.monis.dpdns.org\" rel=\"noopener\">AgentRoute</a>\n        <a href=\"https://sharp.monis.dpdns.org/\" target=\"_blank\" rel=\"noopener\">&#9889; Sharp CLOB V2</a>\n        <a href=\"https://github.com/adityawirawan002/sharp-poly-cli\" target=\"_blank\" rel=\"noopener\">npx @moni73/sharp-poly-cli</a>\n        <a href=\"https://funding.monis.dpdns.org\" rel=\"noopener\">FundingRadar</a>\n        <a href=\"https://tools.monis.dpdns.org/polymarket-calc\" rel=\"noopener\">MoniTools</a>\n        <a href=\"/polymarket-vs-kalshi-arbitrage\">Polymarket vs Kalshi Arb</a>\n        <a href=\"/openapi.json\">OpenAPI</a>\n        <a href=\"/llms.txt\">llms.txt</a>\n        <a href=\"/server.json\">server.json</a>\n      </div>\n    </div>\n  </footer>\n\n  <div id=\"modal\" class=\"modal-bg\" hidden>\n    <div class=\"modal\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"modal-title\">\n      <div class=\"modal-head\">\n        <h2 id=\"modal-title\">Activate CrossArb Pro</h2>\n        <button class=\"btn ghost sm\" data-action=\"close-modal\">Close</button>\n      </div>\n      <p style=\"margin:0 0 12px;color:var(--muted);font-size:13px;line-height:1.55\">\n        1. Generate your unique exact 6-decimal USDC checkout amount. 2. Send that exact amount on Base or Solana and paste the transaction hash below to mint your <code>arb_...</code> key.\n      </p>\n      <div class=\"chain-tabs\" style=\"margin-bottom:8px\">\n        <button class=\"tab\" data-plan=\"pass7\">7-Day Pass ($7)</button>\n        <button class=\"tab active\" data-plan=\"pro30\">Pro 30 ($19)</button>\n      </div>\n      <div class=\"chain-tabs\">\n        <button class=\"tab active\" data-chain=\"base\">Base USDC</button>\n        <button class=\"tab\" data-chain=\"solana\">Solana USDC</button>\n      </div>\n      <div class=\"field\" style=\"margin-bottom:10px\">\n        <label for=\"payer-input\"><span class=\"step-tag\">Step 1</span>Optional sender wallet (locks intent to your wallet)</label>\n        <input id=\"payer-input\" class=\"input\" type=\"text\" placeholder=\"Optional: 0x... (Base) or Solana pubkey\">\n      </div>\n      <div class=\"hero-actions\" style=\"margin:0 0 12px\">\n        <button id=\"checkout-btn\" class=\"btn primary sm\" data-action=\"checkout\">1. Generate Exact Checkout Amount</button>\n      </div>\n      <div id=\"checkout-panel\" class=\"checkout-panel\" hidden>\n        <div style=\"font-size:11px;color:var(--muted);margin-bottom:6px;text-transform:uppercase;letter-spacing:.08em\">Send Exact 6-Decimal USDC Amount</div>\n        <div class=\"addr-box\" style=\"margin-bottom:6px\">\n          <span id=\"exact-amt-display\" class=\"exact-amount-val\">19.000000 USDC</span>\n          <button class=\"btn ghost sm\" data-action=\"copy-amount\">Copy Amount</button>\n        </div>\n        <div id=\"checkout-meta\" style=\"font-size:11px;color:var(--muted)\"></div>\n        <div style=\"display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center\">\n          <button id=\"wallet-pay-btn\" class=\"btn primary sm\" type=\"button\" data-action=\"wallet-pay\" style=\"flex:1 1 auto\">Pay Exact USDC with Wallet (1-Click)</button>\n          <a id=\"wallet-deeplink\" class=\"btn ghost sm\" href=\"#\" rel=\"noopener\" style=\"text-decoration:none\">Mobile Wallet</a>\n        </div>\n      </div>\n      <div class=\"field\" style=\"margin-bottom:12px\">\n        <label id=\"pay-label\">Send Base USDC to</label>\n        <div class=\"addr-box\">\n          <span id=\"pay-addr\">0x9FEBfE0faE405d8A150E4734bf65B02565B28D3C</span>\n          <button class=\"btn ghost sm\" data-action=\"copy-addr\">Copy</button>\n        </div>\n      </div>\n      <div class=\"field\" style=\"margin-bottom:12px\">\n        <label for=\"tx-input\"><span class=\"step-tag\">Step 2</span>Paste Exact-Amount Transaction Hash / Signature</label>\n        <input id=\"tx-input\" class=\"input\" type=\"text\" placeholder=\"0x... (Base) or base58 signature (Solana)\">\n      </div>\n      <div class=\"hero-actions\" style=\"margin-top:10px\">\n        <button id=\"activate-btn\" class=\"btn primary sm\" data-action=\"activate\">2. Verify On-Chain &amp; Activate</button>\n      </div>\n      <div id=\"activate-status\" class=\"status-msg\"></div>\n\n      <hr style=\"border:0;border-top:1px solid var(--line-soft);margin:18px 0\">\n      <div class=\"field\">\n        <label for=\"existing-key\">Already have an arb_... Pro key?</label>\n        <div style=\"display:flex;gap:8px\">\n          <input id=\"existing-key\" class=\"input\" style=\"flex:1\" type=\"text\" placeholder=\"arb_...\">\n          <button class=\"btn ghost sm\" data-action=\"use-key\">Apply Key</button>\n        </div>\n      </div>\n    </div>\n  </div>\n\n  <script>\n    (() => {\n      const $ = (s) => document.querySelector(s);\n      const $$ = (s) => [...document.querySelectorAll(s)];\n      const STORAGE_KEY = \"crossarb_pro_key_v1\";\n      const CHECKOUT_KEY = \"crossarb_checkout_v1\";\n      const PAY = {\n        base: {\n          label: \"Send Base USDC (0x8335…2913) to\",\n          addr: \"0x9FEBfE0faE405d8A150E4734bf65B02565B28D3C\"\n        },\n        solana: {\n          label: \"Send Solana USDC (EPjF…TDt1v) to\",\n          addr: \"AWLoj1kvKdq5BGWVa4BVhUyyp7RUpwYDBS6sfUdHa8DA\"\n        }\n      };\n\n      function readStoredCheckout() {\n        try {\n          const raw = localStorage.getItem(CHECKOUT_KEY);\n          if (!raw) return null;\n          const parsed = JSON.parse(raw);\n          if (!parsed || !parsed.checkoutToken || !parsed.expiresAtUnix) return null;\n          if (Math.floor(Date.now() / 1000) > Number(parsed.expiresAtUnix)) {\n            localStorage.removeItem(CHECKOUT_KEY);\n            return null;\n          }\n          return parsed;\n        } catch {\n          return null;\n        }\n      }\n\n      function saveStoredCheckout(checkout) {\n        try { localStorage.setItem(CHECKOUT_KEY, JSON.stringify(checkout)); } catch { /* ignore */ }\n      }\n\n      function clearStoredCheckout() {\n        try { localStorage.removeItem(CHECKOUT_KEY); } catch { /* ignore */ }\n      }\n\n      const state = {\n        key: localStorage.getItem(STORAGE_KEY) || \"\",\n        tab: \"all\",\n        chain: \"base\",\n        plan: \"pro30\",\n        checkout: readStoredCheckout(),\n        query: \"\",\n        category: \"\",\n        timer: null\n      };\n\n      function esc(str) {\n        return String(str ?? \"\")\n          .replace(/&/g, \"&amp;\")\n          .replace(/</g, \"&lt;\")\n          .replace(/>/g, \"&gt;\")\n          .replace(/\"/g, \"&quot;\");\n      }\n\n      function fmtPct(v, signed = false) {\n        const n = Number(v);\n        if (!Number.isFinite(n)) return \"—\";\n        return `${signed && n > 0 ? \"+\" : \"\"}${n.toFixed(2)}%`;\n      }\n\n      function fmtPrice(v) {\n        const n = Number(v);\n        if (!Number.isFinite(n)) return \"—\";\n        return `$${n.toFixed(3)}`;\n      }\n\n      function fmtDays(d) {\n        if (d === null || d === undefined || !Number.isFinite(Number(d))) return \"—\";\n        const n = Number(d);\n        return n >= 100 ? `${Math.round(n)}d` : `${n.toFixed(1)}d`;\n      }\n\n      function badgeFor(o) {\n        if (o.opportunityType === \"ARB_NET\") return '<span class=\"badge net\">NET ARB</span>';\n        if (o.opportunityType === \"ARB_GROSS\") return '<span class=\"badge gross\">GROSS ARB</span>';\n        if (o.opportunityType === \"DIVERGENCE\") return '<span class=\"badge div\">DIVERGENCE</span>';\n        return '<span class=\"badge track\">MATCHED</span>';\n      }\n\n      function renderRows(opps) {\n        const tbody = $(\"#spreads-body\");\n        if (!opps.length) {\n          tbody.innerHTML = '<tr><td colspan=\"9\" class=\"empty-row\">No matched markets fit this filter right now. Try \"All Matched\" or clear your search.</td></tr>';\n          return;\n        }\n        tbody.innerHTML = opps.map((o) => {\n          const grossCls = o.grossEdgePct > 0 ? (o.netEdgePct > 0 ? \"num-pos\" : \"num-warn\") : \"num-neg\";\n          const netCls = o.netEdgePct > 0 ? \"num-pos\" : \"num-neg\";\n          const apr = o.annualizedApr != null ? `${o.annualizedApr.toFixed(1)}% APR` : \"—\";\n          const sharpHref = o.polymarket?.slug\n            ? `https://sharp.monis.dpdns.org/?src=crossarb&slug=${encodeURIComponent(o.polymarket.slug)}`\n            : \"https://sharp.monis.dpdns.org/?src=crossarb\";\n          return `<tr>\n            <td>\n              <div class=\"mkt-title\">${esc(o.title)}</div>\n              <div class=\"mkt-meta\">\n                ${badgeFor(o)}\n                <span class=\"badge cat\">${esc(o.category)}</span>\n                <span>${esc(o.kalshi?.ticker || \"\")}</span>\n              </div>\n            </td>\n            <td class=\"dir-cell\">\n              <div>${esc(o.directionLabel)}</div>\n              <span class=\"sub-num\">Mid spread: <span class=\"${o.midSpreadPct >= 2 ? \"num-div\" : \"\"}\">${o.midSpreadPct.toFixed(2)}%</span></span>\n            </td>\n            <td class=\"mono\">\n              <strong>${fmtPrice(o.polyLegPrice)}</strong>\n              <span class=\"sub-num\">${esc(o.polyLegOutcome)} ask (mid ${fmtPrice(o.polymarket?.yesMid)})</span>\n            </td>\n            <td class=\"mono\">\n              <strong>${fmtPrice(o.kalshiLegPrice)}</strong>\n              <span class=\"sub-num\">${esc(o.kalshiLegOutcome)} ask (mid ${fmtPrice(o.kalshi?.yesMid)})</span>\n            </td>\n            <td class=\"mono\">\n              <strong class=\"${o.bestCost < 1 ? \"num-pos\" : \"\"}\">${fmtPrice(o.bestCost)}</strong>\n              <span class=\"sub-num\">Fee $${Number(o.estimatedFee || 0).toFixed(2)} &rarr; net ${fmtPrice(o.netCost)}</span>\n            </td>\n            <td class=\"mono\">\n              <span class=\"${grossCls}\">${fmtPct(o.grossEdgePct, true)}</span> / <span class=\"${netCls}\">${fmtPct(o.netEdgePct, true)}</span>\n              <span class=\"sub-num\">${esc(apr)}</span>\n            </td>\n            <td>\n              <span class=\"conf-pill\">${o.matchConfidence}%</span>\n              <span class=\"sub-num mono\">${esc(o.matchedBy)}</span>\n            </td>\n            <td class=\"mono\">${fmtDays(o.daysToClose)}</td>\n            <td>\n              <div class=\"links-cell\">\n                <a class=\"vlink sharp\" href=\"${esc(sharpHref)}\" target=\"_blank\" rel=\"noopener\" title=\"Non-custodial Polymarket CLOB V2 quick trade (15/5 bps builder) or CLI: npx @moni73/sharp-poly-cli\">&#9889; Trade Poly Leg (Sharp CLOB V2)</a>\n                <a class=\"vlink\" href=\"${esc(o.polymarket?.url || \"#\")}\" target=\"_blank\" rel=\"noopener\">Poly &#8599;</a>\n                <a class=\"vlink\" href=\"${esc(o.kalshi?.url || \"#\")}\" target=\"_blank\" rel=\"noopener\">Kalshi &#8599;</a>\n              </div>\n            </td>\n          </tr>`;\n        }).join(\"\");\n      }\n\n      function syncAuthUi() {\n        const isPro = Boolean(state.key);\n        $(\"#pro-chip\").classList.toggle(\"on\", isPro);\n        $(\"#signout-btn\").hidden = !isPro;\n        $(\"#alerts-locked\").hidden = isPro;\n        $(\"#alerts-form\").hidden = !isPro;\n        $(\"#st-tier\").textContent = isPro ? \"PRO\" : \"FREE\";\n        $(\"#st-tier\").className = isPro ? \"stat-v mint\" : \"stat-v\";\n      }\n\n      async function load() {\n        const isPro = Boolean(state.key);\n        const params = new URLSearchParams();\n        if (state.tab !== \"all\") params.set(isPro ? \"type\" : \"tab\", state.tab);\n        if (state.query) params.set(\"query\", state.query);\n        if (isPro && state.category) params.set(\"category\", state.category);\n        const endpoint = isPro ? `/api/pro/spreads?${params}` : `/api/spreads?${params}`;\n        const headers = isPro ? { authorization: `Bearer ${state.key}` } : {};\n\n        try {\n          const res = await fetch(endpoint, { headers });\n          const data = await res.json();\n          if (!res.ok) {\n            if (isPro && res.status === 401) {\n              state.key = \"\";\n              localStorage.removeItem(STORAGE_KEY);\n              syncAuthUi();\n              return load();\n            }\n            throw new Error(data?.error?.message || `HTTP ${res.status}`);\n          }\n          const st = data.stats || {};\n          $(\"#st-matched\").textContent = st.matchedPairs ?? 0;\n          $(\"#st-scanned\").textContent = `${st.polymarketMarkets ?? 0} Poly × ${st.kalshiMarkets ?? 0} Kalshi`;\n          $(\"#st-net\").textContent = st.netArbs ?? 0;\n          $(\"#st-best-net\").textContent = `Best net: ${fmtPct(st.bestNetEdgePct, true)}`;\n          $(\"#st-pure\").textContent = st.pureArbs ?? 0;\n          $(\"#st-best-gross\").textContent = `Best gross: ${fmtPct(st.bestGrossEdgePct, true)}`;\n          $(\"#st-div\").textContent = st.divergences ?? 0;\n          $(\"#st-max-mid\").textContent = `Max spread: ${Number(st.maxMidSpreadPct || 0).toFixed(2)}%`;\n          $(\"#st-updated\").textContent = `${data.count}/${st.matched ?? data.count} shown · ${data.elapsedMs ?? 0}ms`;\n\n          const src = data.sources || {};\n          $(\"#vc-poly\").innerHTML = `<span class=\"vdot\"></span>Polymarket: ${src.polymarket?.markets ?? 0}`;\n          $(\"#vc-kalshi\").innerHTML = `<span class=\"vdot\"></span>Kalshi: ${src.kalshi?.markets ?? 0}`;\n          const limOk = src.limitless?.ok;\n          $(\"#vc-limitless\").className = limOk ? \"vchip\" : \"vchip warn\";\n          $(\"#vc-limitless\").innerHTML = `<span class=\"vdot\"></span>Limitless Base: ${limOk ? (src.limitless.markets ?? 0) : \"standby\"}`;\n\n          $(\"#tier-banner\").innerHTML = isPro\n            ? `Pro active · showing ${data.count} of ${st.matched ?? data.count} matched pairs`\n            : `Showing Free Top ${data.count} of ${st.matchedPairs ?? data.count} matched · <a href=\"#pricing\" style=\"color:var(--mint)\">Unlock 100 pairs &rarr;</a>`;\n\n          renderRows(data.opportunities || []);\n        } catch (err) {\n          $(\"#spreads-body\").innerHTML = `<tr><td colspan=\"9\" class=\"empty-row\">Feed temporarily unavailable: ${esc(err.message)}</td></tr>`;\n        }\n      }\n\n      async function loadAlerts() {\n        if (!state.key) return;\n        try {\n          const res = await fetch(\"/api/pro/alerts\", { headers: { authorization: `Bearer ${state.key}` } });\n          const data = await res.json();\n          if (!res.ok || !data.alert) return;\n          const a = data.alert;\n          $(\"#a-discord\").value = a.discordWebhookUrl || \"\";\n          $(\"#a-tg\").value = a.telegramChatId || \"\";\n          $(\"#a-query\").value = a.query || \"\";\n          $(\"#a-edge\").value = a.minGrossEdgePct ?? 0.5;\n          $(\"#a-spread\").value = a.minMidSpreadPct ?? 2.0;\n          $(\"#a-conf\").value = a.minConfidence ?? 80;\n          $(\"#a-only-arbs\").checked = Boolean(a.onlyArbs);\n        } catch { /* ignore */ }\n      }\n\n      async function saveAlerts(e) {\n        e.preventDefault();\n        const msg = $(\"#alerts-status\");\n        msg.className = \"status-msg\";\n        msg.textContent = \"Saving alert configuration…\";\n        try {\n          const res = await fetch(\"/api/pro/alerts\", {\n            method: \"POST\",\n            headers: { \"content-type\": \"application/json\", authorization: `Bearer ${state.key}` },\n            body: JSON.stringify({\n              discordWebhookUrl: $(\"#a-discord\").value.trim() || null,\n              telegramChatId: $(\"#a-tg\").value.trim() || null,\n              query: $(\"#a-query\").value.trim(),\n              minGrossEdgePct: Number($(\"#a-edge\").value),\n              minMidSpreadPct: Number($(\"#a-spread\").value),\n              minConfidence: Number($(\"#a-conf\").value),\n              onlyArbs: $(\"#a-only-arbs\").checked,\n              enabled: true\n            })\n          });\n          const data = await res.json();\n          if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);\n          msg.className = \"status-msg ok\";\n          msg.textContent = `Saved (${data.storage}). Cron checks every 3 minutes with 6h dedup.`;\n        } catch (err) {\n          msg.className = \"status-msg err\";\n          msg.textContent = err.message;\n        }\n      }\n\n      async function testAlert() {\n        const msg = $(\"#alerts-status\");\n        msg.className = \"status-msg\";\n        msg.textContent = \"Sending test alert…\";\n        try {\n          const res = await fetch(\"/api/pro/alerts/test\", {\n            method: \"POST\",\n            headers: { authorization: `Bearer ${state.key}` }\n          });\n          const data = await res.json();\n          if (!res.ok || !data.delivered) throw new Error(data?.error?.message || \"Test delivery failed\");\n          msg.className = \"status-msg ok\";\n          msg.textContent = `Test alert delivered (HTTP ${data.httpStatus ?? 200}).`;\n        } catch (err) {\n          msg.className = \"status-msg err\";\n          msg.textContent = err.message;\n        }\n      }\n\n      async function deleteAlert() {\n        const msg = $(\"#alerts-status\");\n        try {\n          const res = await fetch(\"/api/pro/alerts\", {\n            method: \"DELETE\",\n            headers: { authorization: `Bearer ${state.key}` }\n          });\n          if (!res.ok) throw new Error(`HTTP ${res.status}`);\n          $(\"#a-discord\").value = \"\";\n          $(\"#a-tg\").value = \"\";\n          msg.className = \"status-msg ok\";\n          msg.textContent = \"Alert rule deleted.\";\n        } catch (err) {\n          msg.className = \"status-msg err\";\n          msg.textContent = err.message;\n        }\n      }\n\n      const BASE_USDC_CONTRACT = \"0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913\";\n      const SOLANA_USDC_MINT = \"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v\";\n      const EVM_USDC_CONFIG = {\n        base: {\n          chainId: \"0x2105\",\n          eip681ChainId: 8453,\n          chainName: \"Base\",\n          usdcContract: BASE_USDC_CONTRACT,\n          rpcUrls: [\"https://mainnet.base.org\"],\n          blockExplorerUrls: [\"https://basescan.org\"],\n          label: \"Send Base USDC (0x8335…2913) to\"\n        },\n        arbitrum: {\n          chainId: \"0xa4b1\",\n          eip681ChainId: 42161,\n          chainName: \"Arbitrum One\",\n          usdcContract: \"0xaf88d065e77c8cC2239327C5EDb3A432268e5831\",\n          rpcUrls: [\"https://arb1.arbitrum.io/rpc\"],\n          blockExplorerUrls: [\"https://arbiscan.io\"],\n          label: \"Send Arbitrum One USDC (0xaf88…5831) to\"\n        }\n      };\n      const CONFIGURED_RECEIVERS = {\n        base: PAY.base.addr,\n        arbitrum: PAY.base.addr,\n        solana: PAY.solana.addr\n      };\n      function encodeErc20Transfer(toAddr, amountMicros) {\n        const cleanTo = String(toAddr || \"\").replace(/^0x/i, \"\").toLowerCase().padStart(64, \"0\");\n        const amtHex = BigInt(amountMicros).toString(16).padStart(64, \"0\");\n        return \"0xa9059cbb\" + cleanTo + amtHex;\n      }\n      function buildWalletDeepLink(c) {\n        const receiver = c?.receiver || c?.receiverAddress || CONFIGURED_RECEIVERS[c?.chain] || \"\";\n        if (!c || !receiver) return \"#\";\n        const evm = EVM_USDC_CONFIG[c.chain];\n        if (evm && c.exactAmountMicros) {\n          return `ethereum:${c.usdcContract || evm.usdcContract}@${evm.eip681ChainId}/transfer?address=${encodeURIComponent(receiver)}&uint256=${encodeURIComponent(String(c.exactAmountMicros))}`;\n        }\n        if (c.chain === \"solana\" && c.exactAmountUsdc) {\n          return `solana:${encodeURIComponent(receiver)}?amount=${encodeURIComponent(String(c.exactAmountUsdc))}&spl-token=${SOLANA_USDC_MINT}&label=CrossArb%20Pro`;\n        }\n        return \"#\";\n      }\n\n      const SOLANA_TOKEN_PROGRAM = \"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA\";\n      const SOLANA_PREP_ENDPOINT = \"https://monitor.monis.dpdns.org/api/solana/pay-prep\";\n      const B58_ALPHA = \"123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz\";\n      const B58_IDX = {};\n      for (let i = 0; i < B58_ALPHA.length; i++) B58_IDX[B58_ALPHA[i]] = i;\n      function b58Decode(str, expectedLen) {\n        const bytes = [0];\n        for (let idx = 0; idx < str.length; idx++) {\n          const val = B58_IDX[str[idx]];\n          if (val === undefined) throw new Error(\"Invalid base58 address.\");\n          let carry = val;\n          for (let j = 0; j < bytes.length; j++) {\n            carry += bytes[j] * 58;\n            bytes[j] = carry & 255;\n            carry >>= 8;\n          }\n          while (carry > 0) { bytes.push(carry & 255); carry >>= 8; }\n        }\n        for (let idx = 0; idx < str.length && str[idx] === \"1\"; idx++) bytes.push(0);\n        bytes.reverse();\n        const out = new Uint8Array(bytes);\n        if (expectedLen && out.length !== expectedLen) {\n          if (out.length < expectedLen) {\n            const padded = new Uint8Array(expectedLen);\n            padded.set(out, expectedLen - out.length);\n            return padded;\n          }\n          throw new Error(\"Invalid Solana key length.\");\n        }\n        return out;\n      }\n      function b58Encode(bytes) {\n        const digits = [0];\n        for (let i = 0; i < bytes.length; i++) {\n          let carry = bytes[i];\n          for (let j = 0; j < digits.length; j++) {\n            carry += digits[j] << 8;\n            digits[j] = carry % 58;\n            carry = Math.floor(carry / 58);\n          }\n          while (carry > 0) { digits.push(carry % 58); carry = Math.floor(carry / 58); }\n        }\n        let out = \"\";\n        for (let i = 0; i < bytes.length && bytes[i] === 0; i++) out += \"1\";\n        for (let j = digits.length - 1; j >= 0; j--) out += B58_ALPHA[digits[j]];\n        return out;\n      }\n      function buildSolanaUsdcTx(payer, payerAta, receiverAta, blockhash, amountMicros) {\n        const amt = BigInt(amountMicros);\n        const data = new Uint8Array(10);\n        data[0] = 12;\n        for (let i = 0; i < 8; i++) data[1 + i] = Number((amt >> BigInt(i * 8)) & 255n);\n        data[9] = 6;\n        const keyList = [\n          { key: payer, writable: true, signer: true },\n          { key: payerAta, writable: true, signer: false },\n          { key: receiverAta, writable: true, signer: false },\n          { key: SOLANA_USDC_MINT, writable: false, signer: false },\n          { key: SOLANA_TOKEN_PROGRAM, writable: false, signer: false }\n        ];\n        const uniq = [];\n        const idxMap = {};\n        for (let i = 0; i < keyList.length; i++) {\n          const k = keyList[i];\n          if (idxMap[k.key] === undefined) { idxMap[k.key] = uniq.length; uniq.push(k); }\n        }\n        let numRoUnsigned = 0;\n        for (let i = 0; i < uniq.length; i++) if (!uniq[i].signer && !uniq[i].writable) numRoUnsigned++;\n        const parts = [\n          new Uint8Array([1]),\n          new Uint8Array(64),\n          new Uint8Array([1, 0, numRoUnsigned]),\n          new Uint8Array([uniq.length])\n        ];\n        for (let i = 0; i < uniq.length; i++) parts.push(b58Decode(uniq[i].key, 32));\n        parts.push(b58Decode(blockhash, 32));\n        parts.push(new Uint8Array([1]));\n        parts.push(new Uint8Array([idxMap[SOLANA_TOKEN_PROGRAM]]));\n        parts.push(new Uint8Array([4, idxMap[payerAta], idxMap[SOLANA_USDC_MINT], idxMap[receiverAta], idxMap[payer]]));\n        parts.push(new Uint8Array([10]));\n        parts.push(data);\n        let total = 0;\n        for (let i = 0; i < parts.length; i++) total += parts[i].length;\n        const tx = new Uint8Array(total);\n        let off = 0;\n        for (let i = 0; i < parts.length; i++) { tx.set(parts[i], off); off += parts[i].length; }\n        return tx;\n      }\n      function getSolanaProvider() {\n        if (window.phantom && window.phantom.solana && window.phantom.solana.isPhantom) return window.phantom.solana;\n        if (window.solflare && window.solflare.isSolflare) return window.solflare;\n        if (window.backpack && window.backpack.solana) return window.backpack.solana;\n        if (window.solana && (window.solana.isPhantom || typeof window.solana.connect === \"function\")) return window.solana;\n        return null;\n      }\n      async function sendSolanaUsdcCheckout(c, setStatus) {\n        const provider = getSolanaProvider();\n        if (!provider) {\n          setStatus(\"No injected Solana wallet detected (Phantom / Solflare / Backpack). Use Open in Mobile Wallet or send manually and paste the signature below.\", true);\n          return;\n        }\n        const btn = $(\"#wallet-pay-btn\");\n        btn.disabled = true;\n        setStatus(\"Connecting Solana wallet…\", false);\n        try {\n          const conn = await provider.connect();\n          const pk = (conn && conn.publicKey) || provider.publicKey;\n          const payer = pk && typeof pk.toString === \"function\" ? pk.toString() : String(pk || \"\");\n          if (!payer) throw new Error(\"No Solana wallet account selected.\");\n          setStatus(\"Preparing exact \" + c.exactAmountUsdc + \" SPL USDC transfer…\", false);\n          const prepRes = await fetch(SOLANA_PREP_ENDPOINT + \"?payer=\" + encodeURIComponent(payer));\n          const prep = await prepRes.json();\n          if (!prepRes.ok || !prep.ok) throw new Error(prep.message || \"Failed to prepare Solana transaction.\");\n          if (!prep.payerAta || BigInt(prep.payerBalanceMicros || \"0\") < BigInt(c.exactAmountMicros)) {\n            const haveUsdc = (Number(prep.payerBalanceMicros || \"0\") / 1e6).toFixed(6);\n            throw new Error(\"Insufficient Solana USDC balance (\" + haveUsdc + \" USDC found; need \" + c.exactAmountUsdc + \" USDC).\");\n          }\n          const txBytes = buildSolanaUsdcTx(payer, prep.payerAta, prep.receiverAta, prep.blockhash, c.exactAmountMicros);\n          const b58Tx = b58Encode(txBytes);\n          setStatus(\"Confirm the exact \" + c.exactAmountUsdc + \" USDC transfer in Phantom / Solflare…\", false);\n          let sendRes;\n          if (typeof provider.request === \"function\") {\n            sendRes = await provider.request({ method: \"signAndSendTransaction\", params: { message: b58Tx } });\n          } else if (typeof provider.signAndSendTransaction === \"function\") {\n            sendRes = await provider.signAndSendTransaction({ serialize: () => txBytes });\n          } else {\n            throw new Error(\"Connected Solana wallet does not support signAndSendTransaction.\");\n          }\n          const sig = typeof sendRes === \"string\" ? sendRes : String((sendRes && sendRes.signature) || \"\");\n          if (!sig) throw new Error(\"Solana transaction signature was not returned.\");\n          $(\"#tx-input\").value = sig;\n          if (c.externalHandoff || !c.checkoutToken) {\n            setStatus(\"Solana USDC transfer sent (\" + sig + \")! Copy this signature and paste it back into your IDE extension to activate Pro.\", false);\n            try { await navigator.clipboard.writeText(sig); } catch {}\n          } else {\n            setStatus(\"Solana transfer broadcast (\" + sig.slice(0, 14) + \"…). Waiting ~5s for confirmation to auto-activate…\", false);\n            await new Promise((r) => setTimeout(r, 5000));\n            await activate();\n          }\n        } catch (err) {\n          setStatus(err && err.message ? err.message : String(err), true);\n        } finally {\n          btn.disabled = false;\n        }\n      }\n\n      async function payWithWallet() {\n        const c = state.checkout;\n        const msg = $(\"#activate-status\");\n        if (c && c.chain === \"solana\") {\n          return sendSolanaUsdcCheckout(c, (text, isErr) => { msg.className = isErr ? \"status-msg err\" : \"status-msg ok\"; msg.textContent = text; });\n        }\n        const evm = c ? EVM_USDC_CONFIG[c.chain] : null;\n        if (!c || !evm) return;\n        const eth = window.ethereum;\n        if (!eth || typeof eth.request !== \"function\") {\n          msg.className = \"status-msg err\";\n          msg.textContent = \"No injected EVM wallet found (MetaMask / Rabby / Coinbase Wallet). Use Mobile Wallet or send manually and paste the txHash below.\";\n          return;\n        }\n        const btn = $(\"#wallet-pay-btn\");\n        btn.disabled = true;\n        msg.className = \"status-msg\";\n        msg.textContent = `Connecting wallet and switching to ${evm.chainName}…`;\n        try {\n          const accounts = await eth.request({ method: \"eth_requestAccounts\" });\n          const from = accounts && accounts[0];\n          if (!from) throw new Error(\"No wallet account selected.\");\n          try {\n            await eth.request({ method: \"wallet_switchEthereumChain\", params: [{ chainId: evm.chainId }] });\n          } catch (swErr) {\n            if (swErr && (swErr.code === 4902 || String(swErr.message || \"\").includes(\"Unrecognized chain\"))) {\n              await eth.request({\n                method: \"wallet_addEthereumChain\",\n                params: [{ chainId: evm.chainId, chainName: evm.chainName, rpcUrls: evm.rpcUrls, blockExplorerUrls: evm.blockExplorerUrls, nativeCurrency: { name: \"Ether\", symbol: \"ETH\", decimals: 18 } }]\n              });\n            } else throw swErr;\n          }\n          const receiver = c.receiver || c.receiverAddress || CONFIGURED_RECEIVERS[c.chain];\n          const dataHex = encodeErc20Transfer(receiver, c.exactAmountMicros);\n          msg.textContent = `Confirm the exact ${c.exactAmountUsdc} USDC transfer in your wallet…`;\n          const txHash = await eth.request({\n            method: \"eth_sendTransaction\",\n            params: [{ from, to: c.usdcContract || evm.usdcContract, data: dataHex, value: \"0x0\" }]\n          });\n          if (!txHash) throw new Error(\"Transaction hash was not returned.\");\n          $(\"#tx-input\").value = txHash;\n          msg.textContent = c.externalHandoff\n            ? `Transfer broadcast (${txHash.slice(0, 12)}…). Waiting for confirmation…`\n            : `Transfer broadcast (${txHash.slice(0, 12)}…). Waiting for confirmation to auto-activate…`;\n          const deadline = Date.now() + 45000;\n          while (Date.now() < deadline) {\n            const receipt = await eth.request({ method: \"eth_getTransactionReceipt\", params: [txHash] });\n            if (receipt && receipt.blockNumber) {\n              if (receipt.status === \"0x0\") throw new Error(`USDC transfer reverted on ${evm.chainName}.`);\n              break;\n            }\n            await new Promise((r) => setTimeout(r, 2000));\n          }\n          if (c.externalHandoff || !c.checkoutToken) {\n            msg.className = \"status-msg ok\";\n            msg.textContent = `Transfer sent (${txHash})! Copy this txHash and paste it back into your IDE extension to activate Pro.`;\n          } else {\n            await activate();\n          }\n        } catch (err) {\n          msg.className = \"status-msg err\";\n          msg.textContent = err?.message || String(err);\n        } finally {\n          btn.disabled = false;\n        }\n      }\n      function renderCheckout() {\n        const panel = $(\"#checkout-panel\");\n        const c = state.checkout;\n        if (!c || Math.floor(Date.now() / 1000) > Number(c.expiresAtUnix || 0)) {\n          if (c) {\n            state.checkout = null;\n            clearStoredCheckout();\n          }\n          panel.hidden = true;\n          return;\n        }\n        panel.hidden = false;\n        $(\"#exact-amt-display\").textContent = `${c.exactAmountUsdc} USDC`;\n        const receiver = c.receiver || c.receiverAddress || CONFIGURED_RECEIVERS[c.chain] || \"\";\n        if (receiver) $(\"#pay-addr\").textContent = receiver;\n        if (EVM_USDC_CONFIG[c.chain]) $(\"#pay-label\").textContent = EVM_USDC_CONFIG[c.chain].label;\n        else if (PAY[c.chain]) $(\"#pay-label\").textContent = PAY[c.chain].label;\n        const minsLeft = Math.max(1, Math.ceil((Number(c.expiresAtUnix) - Math.floor(Date.now() / 1000)) / 60));\n        const payerInfo = c.payerAddress ? ` · payer ${c.payerAddress.slice(0, 8)}…` : \"\";\n        $(\"#checkout-meta\").textContent = c.externalHandoff\n          ? `Intent ${c.intentId} · ${c.chain} · ${c.plan} · Active IDE quote`\n          : `Intent ${c.intentId} · ${c.chain} · ${c.plan} · ~${minsLeft}m left${payerInfo}`;\n        const wBtn = $(\"#wallet-pay-btn\");\n        if (wBtn) {\n          const evm = EVM_USDC_CONFIG[c.chain];\n          const isSol = c.chain === \"solana\";\n          wBtn.hidden = !evm && !isSol;\n          if (evm) wBtn.textContent = `Pay ${c.exactAmountUsdc} USDC via Wallet (${evm.chainName})`;\n          else if (isSol) wBtn.textContent = `Pay ${c.exactAmountUsdc} USDC via Phantom / Solflare (Solana)`;\n        }\n        const dl = $(\"#wallet-deeplink\");\n        if (dl) {\n          const href = buildWalletDeepLink(c);\n          dl.href = href;\n          dl.hidden = href === \"#\";\n        }\n      }\n\n      function openModal(planPick = null) {\n        const active = state.checkout?.externalHandoff ? state.checkout : readStoredCheckout();\n        state.checkout = active;\n        if (planPick && (planPick === \"pass7\" || planPick === \"pro30\")) {\n          setPlan(planPick, true);\n        } else if (active) {\n          const uiPlan = active.plan === \"pass7\" || active.plan === \"7d\" ? \"pass7\" : \"pro30\";\n          setPlan(uiPlan, false);\n          if (active.chain === \"base\" || active.chain === \"solana\") setChain(active.chain, false);\n        }\n        renderCheckout();\n        $(\"#modal\").hidden = false;\n      }\n\n      function applyIdeCheckoutHandoff() {\n        try {\n          const qp = new URLSearchParams(window.location.search);\n          const qChain = (qp.get(\"payChain\") || \"\").trim().toLowerCase();\n          const rawMicros = (qp.get(\"payMicros\") || \"\").trim();\n          if (!qChain || !rawMicros) return;\n          if (qChain !== \"base\" && qChain !== \"arbitrum\" && qChain !== \"solana\") return;\n          if (!/^\\d+$/.test(rawMicros)) return;\n          const qMicros = Number(rawMicros);\n          if (!Number.isSafeInteger(qMicros) || qMicros <= 0 || qMicros > 1000000000000) return;\n          const expectedReceiver = CONFIGURED_RECEIVERS[qChain];\n          const qTo = (qp.get(\"payTo\") || \"\").trim();\n          if (qTo) {\n            const match = qChain === \"solana\"\n              ? qTo === expectedReceiver\n              : qTo.toLowerCase() === expectedReceiver.toLowerCase();\n            if (!match) return;\n          }\n          const rawAmount = (qp.get(\"payAmount\") || \"\").trim();\n          const derivedAmount = (qMicros / 1e6).toFixed(6);\n          const exactAmountUsdc = /^\\d+(?:\\.\\d{1,6})?$/.test(rawAmount) && Math.abs(Number(rawAmount) - qMicros / 1e6) < 1e-7\n            ? rawAmount\n            : derivedAmount;\n          const qPlan = (qp.get(\"payPlan\") || \"7d\").trim().slice(0, 32) || \"7d\";\n          const qIntent = (qp.get(\"payIntent\") || \"ide_handoff\").trim().slice(0, 64) || \"ide_handoff\";\n          const uiPlan = qPlan === \"pass7\" || qPlan === \"7d\" ? \"pass7\" : \"pro30\";\n          state.checkout = {\n            intentId: qIntent,\n            checkoutToken: \"\",\n            chain: qChain,\n            plan: qPlan,\n            receiver: expectedReceiver,\n            receiverAddress: expectedReceiver,\n            usdcContract: EVM_USDC_CONFIG[qChain]?.usdcContract || \"\",\n            exactAmountMicros: qMicros,\n            exactAmountUsdc,\n            expiresAt: \"Active IDE quote\",\n            expiresAtUnix: Math.floor(Date.now() / 1000) + 1800,\n            externalHandoff: true\n          };\n          setPlan(uiPlan, false);\n          if (qChain === \"base\" || qChain === \"solana\") setChain(qChain, false);\n          renderCheckout();\n          $(\"#modal\").hidden = false;\n          const msg = $(\"#activate-status\");\n          if (msg) {\n            msg.className = \"status-msg ok\";\n            msg.textContent = \"IDE quote loaded! Click 'Pay Exact USDC via Wallet' above, then paste the resulting txHash back into your IDE extension to activate.\";\n          }\n          setTimeout(() => $(\"#checkout-panel\")?.scrollIntoView({ behavior: \"smooth\", block: \"center\" }), 60);\n        } catch {\n          /* ignore malformed handoff params */\n        }\n      }\n\n      async function createCheckout() {\n        const msg = $(\"#activate-status\");\n        msg.className = \"status-msg\";\n        msg.textContent = \"Generating exact checkout amount…\";\n        $(\"#checkout-btn\").disabled = true;\n        try {\n          const payload = { chain: state.chain, plan: state.plan };\n          const payerAddress = ($(\"#payer-input\")?.value || \"\").trim();\n          if (payerAddress) payload.payerAddress = payerAddress;\n          const res = await fetch(\"/api/checkout\", {\n            method: \"POST\",\n            headers: { \"content-type\": \"application/json\" },\n            body: JSON.stringify(payload)\n          });\n          const data = await res.json();\n          if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);\n          state.checkout = data;\n          saveStoredCheckout(data);\n          renderCheckout();\n          msg.className = \"status-msg ok\";\n          msg.textContent = `Exact amount ready: send ${data.exactAmountUsdc} USDC on ${data.chain}, then paste the txHash below.`;\n        } catch (err) {\n          msg.className = \"status-msg err\";\n          msg.textContent = err.message;\n        } finally {\n          $(\"#checkout-btn\").disabled = false;\n        }\n      }\n\n      async function activate() {\n        const msg = $(\"#activate-status\");\n        const txHash = $(\"#tx-input\").value.trim();\n        if (!state.checkout || !state.checkout.checkoutToken) {\n          msg.className = \"status-msg err\";\n          msg.textContent = \"Step 1 required: generate your exact checkout amount first.\";\n          return;\n        }\n        if (Math.floor(Date.now() / 1000) > Number(state.checkout.expiresAtUnix || 0)) {\n          state.checkout = null;\n          clearStoredCheckout();\n          renderCheckout();\n          msg.className = \"status-msg err\";\n          msg.textContent = \"Checkout intent expired. Generate a fresh exact amount in Step 1.\";\n          return;\n        }\n        if (!txHash) {\n          msg.className = \"status-msg err\";\n          msg.textContent = \"Paste your Base or Solana USDC transaction hash first.\";\n          return;\n        }\n        $(\"#activate-btn\").disabled = true;\n        msg.className = \"status-msg\";\n        msg.textContent = `Verifying exact ${state.checkout.exactAmountUsdc} USDC on ${state.checkout.chain}…`;\n        try {\n          const res = await fetch(\"/api/activate\", {\n            method: \"POST\",\n            headers: { \"content-type\": \"application/json\" },\n            body: JSON.stringify({\n              checkoutToken: state.checkout.checkoutToken,\n              chain: state.checkout.chain,\n              txHash\n            })\n          });\n          const data = await res.json();\n          if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);\n          state.key = data.apiKey;\n          localStorage.setItem(STORAGE_KEY, data.apiKey);\n          state.checkout = null;\n          clearStoredCheckout();\n          renderCheckout();\n          syncAuthUi();\n          msg.className = \"status-msg ok\";\n          msg.textContent = `Activated ${data.plan}! Key saved locally (${data.apiKey.slice(0, 18)}…).`;\n          load();\n          loadAlerts();\n        } catch (err) {\n          msg.className = \"status-msg err\";\n          msg.textContent = err.message;\n        } finally {\n          $(\"#activate-btn\").disabled = false;\n        }\n      }\n\n      function setPlan(plan, resetCheckout = true) {\n        state.plan = plan === \"pass7\" ? \"pass7\" : \"pro30\";\n        $$(\"[data-plan]\").forEach((el) => el.classList.toggle(\"active\", el.dataset.plan === state.plan));\n        if (resetCheckout && state.checkout && state.checkout.plan !== state.plan) {\n          state.checkout = null;\n          clearStoredCheckout();\n          renderCheckout();\n        }\n      }\n\n      function setChain(chain, resetCheckout = true) {\n        state.chain = chain === \"solana\" ? \"solana\" : \"base\";\n        $$(\"[data-chain]\").forEach((el) => el.classList.toggle(\"active\", el.dataset.chain === state.chain));\n        $(\"#pay-label\").textContent = PAY[state.chain].label;\n        $(\"#pay-addr\").textContent = PAY[state.chain].addr;\n        if (resetCheckout && state.checkout && state.checkout.chain !== state.chain) {\n          state.checkout = null;\n          clearStoredCheckout();\n          renderCheckout();\n        }\n      }\n\n      async function downloadCsv() {\n        if (!state.key) {\n          $(\"#modal\").hidden = false;\n          return;\n        }\n        const params = new URLSearchParams({ format: \"csv\" });\n        if (state.tab !== \"all\") params.set(\"type\", state.tab);\n        if (state.query) params.set(\"query\", state.query);\n        if (state.category) params.set(\"category\", state.category);\n        const res = await fetch(`/api/pro/spreads?${params}`, {\n          headers: { authorization: `Bearer ${state.key}` }\n        });\n        if (!res.ok) return;\n        const blob = await res.blob();\n        const url = URL.createObjectURL(blob);\n        const a = document.createElement(\"a\");\n        a.href = url;\n        a.download = `crossarb-spreads-${new Date().toISOString().slice(0, 10)}.csv`;\n        a.click();\n        URL.revokeObjectURL(url);\n      }\n\n      document.addEventListener(\"click\", (e) => {\n        const t = e.target.closest(\"[data-action], [data-tab], [data-chain], [data-plan]\");\n        if (!t) return;\n        if (t.dataset.tab) {\n          state.tab = t.dataset.tab;\n          $$(\"[data-tab]\").forEach((b) => {\n            const on = b === t;\n            b.classList.toggle(\"active\", on);\n            b.setAttribute(\"aria-selected\", String(on));\n          });\n          load();\n          return;\n        }\n        if (t.dataset.plan) {\n          setPlan(t.dataset.plan);\n          return;\n        }\n        if (t.dataset.chain) {\n          setChain(t.dataset.chain);\n          return;\n        }\n        const act = t.dataset.action;\n        if (act === \"open-pro\") openModal(t.dataset.planPick || null);\n        else if (act === \"close-modal\") $(\"#modal\").hidden = true;\n        else if (act === \"refresh\") load();\n        else if (act === \"checkout\") createCheckout();\n        else if (act === \"wallet-pay\") payWithWallet();\n        else if (act === \"activate\") activate();\n        else if (act === \"download-csv\") downloadCsv();\n        else if (act === \"test-alert\") testAlert();\n        else if (act === \"delete-alert\") deleteAlert();\n        else if (act === \"copy-addr\") {\n          navigator.clipboard?.writeText(PAY[state.chain].addr).catch(() => {});\n        } else if (act === \"copy-amount\") {\n          if (state.checkout?.exactAmountUsdc) {\n            navigator.clipboard?.writeText(state.checkout.exactAmountUsdc).catch(() => {});\n          }\n        } else if (act === \"use-key\") {\n          const k = $(\"#existing-key\").value.trim();\n          if (k.startsWith(\"arb_\")) {\n            state.key = k;\n            localStorage.setItem(STORAGE_KEY, k);\n            syncAuthUi();\n            $(\"#modal\").hidden = true;\n            load();\n            loadAlerts();\n          }\n        } else if (act === \"signout\") {\n          state.key = \"\";\n          localStorage.removeItem(STORAGE_KEY);\n          syncAuthUi();\n          load();\n        }\n      });\n\n      let searchTimer = null;\n      $(\"#f-query\").addEventListener(\"input\", (e) => {\n        clearTimeout(searchTimer);\n        searchTimer = setTimeout(() => {\n          state.query = e.target.value.trim();\n          load();\n        }, 320);\n      });\n\n      $(\"#f-cat\").addEventListener(\"change\", (e) => {\n        if (!state.key && e.target.value) {\n          e.target.value = \"\";\n          $(\"#modal\").hidden = false;\n          return;\n        }\n        state.category = e.target.value;\n        load();\n      });\n\n      $(\"#alerts-form\").addEventListener(\"submit\", saveAlerts);\n      $(\"#modal\").addEventListener(\"click\", (e) => {\n        if (e.target === $(\"#modal\")) $(\"#modal\").hidden = true;\n      });\n      document.addEventListener(\"keydown\", (e) => {\n        if (e.key === \"Escape\" && !$(\"#modal\").hidden) $(\"#modal\").hidden = true;\n      });\n\n      syncAuthUi();\n      applyIdeCheckoutHandoff();\n      load();\n      if (state.key) loadAlerts();\n      state.timer = setInterval(() => {\n        if (document.visibilityState === \"visible\") load();\n      }, 45000);\n    })();\n  </script>\n</body>\n</html>\n";

export async function fetch(request, env = {}, ctx = {}) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }

  try {
    if (path === "/" || path === "/index.html") {
      if (request.method === "POST" && path === "/" && (await isRootJsonRpcPost(request))) {
        return await handleMcp(request, env, ctx);
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for the dashboard.");
      }
      return new Response(PAGE_HTML, { status: 200, headers: HTML_HEADERS });
    }

    if (path === "/polymarket-vs-kalshi-arbitrage") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for this page.");
      }
      let snapshot = null;
      try {
        snapshot = await getSnapshot(env, ctx);
      } catch {
        snapshot = null;
      }
      const baseUrl = (env?.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      const html = renderPolymarketKalshiSeoPage(snapshot, baseUrl);
      return new Response(request.method === "HEAD" ? null : html, {
        status: 200,
        headers: HTML_HEADERS
      });
    }

    if (path.startsWith("/compare/")) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for this page.");
      }
      const rawSlug = path.slice("/compare/".length);
      let decodedSlug = rawSlug;
      try {
        decodedSlug = decodeURIComponent(rawSlug);
      } catch {
        decodedSlug = rawSlug;
      }
      const baseUrl = (env?.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      const vertical = !decodedSlug.includes("/") ? COMPARE_VERTICAL_MAP[decodedSlug.toLowerCase()] : null;
      if (!vertical) {
        const html404 = renderCompareNotFoundPage(decodedSlug, baseUrl);
        return new Response(request.method === "HEAD" ? null : html404, {
          status: 404,
          headers: HTML_HEADERS
        });
      }
      let snapshot = null;
      try {
        snapshot = await getSnapshot(env, ctx);
      } catch {
        snapshot = null;
      }
      const html = renderCompareVerticalPage(vertical, snapshot, baseUrl);
      return new Response(request.method === "HEAD" ? null : html, {
        status: 200,
        headers: HTML_HEADERS
      });
    }

    if (path === "/og/default.svg") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for OpenGraph cards.");
      }
      return new Response(request.method === "HEAD" ? null : renderOgDefaultSvg(), {
        status: 200,
        headers: OG_SVG_HEADERS
      });
    }

    const ogCompareMatch = path.match(/^\/og\/compare\/([^/]+)\.svg$/);
    if (ogCompareMatch) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for OpenGraph cards.");
      }
      let rawSlug = ogCompareMatch[1];
      try {
        rawSlug = decodeURIComponent(ogCompareMatch[1]);
      } catch {
        rawSlug = ogCompareMatch[1];
      }
      return new Response(request.method === "HEAD" ? null : renderOgCompareSvg(rawSlug), {
        status: 200,
        headers: OG_SVG_HEADERS
      });
    }

    if (path === "/feed.xml") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for the RSS feed.");
      }
      if (request.method === "HEAD") {
        return new Response(null, { status: 200, headers: RSS_FEED_HEADERS });
      }
      let snapshot = null;
      try {
        snapshot = await getSnapshot(env, ctx);
      } catch {
        snapshot = null;
      }
      const baseUrl = (env?.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      return new Response(renderCrossArbRssXml(snapshot, baseUrl), {
        status: 200,
        headers: RSS_FEED_HEADERS
      });
    }

    if (path === "/feed.json") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for the JSON feed.");
      }
      if (request.method === "HEAD") {
        return new Response(null, { status: 200, headers: JSON_FEED_HEADERS });
      }
      let snapshot = null;
      try {
        snapshot = await getSnapshot(env, ctx);
      } catch {
        snapshot = null;
      }
      const baseUrl = (env?.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
      return new Response(JSON.stringify(renderCrossArbJsonFeed(snapshot, baseUrl), null, 2), {
        status: 200,
        headers: JSON_FEED_HEADERS
      });
    }

    if (path === "/api" || path === "/api/") {
      return jsonResponse({
        ok: true,
        service: SERVICE,
        version: VERSION,
        endpoints: {
          health: "/api/health",
          freeSpreads: "/api/spreads",
          proSpreads: "/api/pro/spreads",
          proAlerts: "/api/pro/alerts",
          proAlertsTest: "POST /api/pro/alerts/test",
          checkout: "POST /api/checkout",
          activate: "POST /api/activate",
          x402Discovery: "/.well-known/x402",
          x402Arbs: "GET /api/x402/arbs",
          mcp: "POST /mcp",
          openapi: "/openapi.json",
          llms: "/llms.txt",
          serverJson: "/server.json"
        }
      });
    }

    if (path === "/api/health" || path === "/health") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET or HEAD for health.");
      }
      if (request.method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8", ...CORS }
        });
      }
      const kvBound = isKvBound(env);
      return jsonResponse({
        ok: true,
        service: SERVICE,
        version: VERSION,
        now: new Date().toISOString(),
        signingSecret: Boolean(getCheckoutSecret(env)),
        replayProtection: kvBound,
        storage: storageMode(env),
        alerts: {
          enabled: true,
          cron: "*/3 * * * *",
          telegramConfigured: Boolean(env.CROSSARB_TG_BOT_TOKEN),
          publicChannelConfigured: Boolean(env.CROSSARB_TG_BOT_TOKEN && env.PUBLIC_TG_CHANNEL_ID)
        },
        snapshotTtlSeconds: Number(env.SNAPSHOT_TTL_SECONDS || 45),
        upstreams: {
          polymarket: POLY_MARKETS_URL,
          kalshi: KALSHI_BASE_URL,
          limitless: LIMITLESS_ACTIVE_URL,
          baseRpc: BASE_RPCS[0],
          solanaRpc: SOL_RPCS[0]
        },
        pricing: PLANS,
        disclosure:
          "Public read-only cross-venue prediction-market analytics. Not financial advice. No custody or execution."
      });
    }

    if (path === "/api/spreads") {
      if (request.method !== "GET") {
        return errorResponse(405, "method_not_allowed", "Use GET for spreads.");
      }
      return await handleSpreads(request, env, { pro: false, ctx });
    }

    if (path === "/api/pro/spreads") {
      if (request.method !== "GET") {
        return errorResponse(405, "method_not_allowed", "Use GET for Pro spreads.");
      }
      return await handleSpreads(request, env, { pro: true, ctx });
    }

    if (path === "/api/pro/alerts") {
      if (request.method === "GET") return await handleGetProAlerts(request, env);
      if (request.method === "POST") return await handleSaveProAlerts(request, env);
      if (request.method === "DELETE") return await handleDeleteProAlerts(request, env);
      return errorResponse(405, "method_not_allowed", "Use GET, POST, or DELETE for alerts.");
    }

    if (path === "/api/pro/alerts/test") {
      if (request.method !== "POST") {
        return errorResponse(405, "method_not_allowed", "Use POST to send a test alert.");
      }
      return await handleTestProAlerts(request, env);
    }

    if (path === "/api/checkout") {
      if (request.method !== "POST") {
        return errorResponse(405, "method_not_allowed", "Use POST to create a checkout intent.");
      }
      return await handleCheckout(request, env);
    }

    if (path === "/api/activate") {
      if (request.method !== "POST") {
        return errorResponse(405, "method_not_allowed", "Use POST to activate a pass.");
      }
      return await handleActivate(request, env);
    }

    if (path === "/.well-known/x402") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for x402 discovery.");
      }
      return await handleX402Discovery(request, env);
    }

    if (path === "/api/x402/arbs") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET or HEAD for the x402 arbitrage feed.");
      }
      return await handleX402Arbs(request, env, ctx);
    }

    if (path === "/mcp") {
      if (request.method === "DELETE") {
        return new Response(null, { status: 204, headers: CORS });
      }
      if (request.method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: { ...CORS, "content-type": "application/json; charset=utf-8" }
        });
      }
      if (request.method === "GET") {
        const baseUrl = String(env.PUBLIC_BASE_URL || BASE_URL).replace(/\/+$/, "");
        return jsonResponse(
          {
            ok: true,
            protocol: "mcp-jsonrpc-2.0",
            protocolVersion: "2025-03-26",
            transport: "streamable-http",
            endpoint: `${baseUrl}/mcp`,
            method: "POST",
            discovery: `${baseUrl}/.well-known/mcp.json`,
            serverInfo: { name: SERVICE, version: VERSION },
            auth: "none",
            toolsCount: MCP_TOOLS.length,
            tools: MCP_TOOLS.map((t) => t.name),
            usage: `Send JSON-RPC 2.0 POST requests to ${baseUrl}/mcp (initialize, tools/list, tools/call).`
          },
          200,
          { "cache-control": "public, max-age=300" }
        );
      }
      if (request.method !== "POST") {
        return errorResponse(405, "method_not_allowed", "Use POST for MCP JSON-RPC or GET for discovery.");
      }
      return await handleMcp(request, env, ctx);
    }

    if (path === "/openapi.json") {
      return jsonResponse(OPENAPI, 200, { "cache-control": "public, max-age=300" });
    }
    if (path === "/llms.txt") {
      return textResponse(
        LLMS_TXT +
        "\n## Agent Discovery\n- Official MCP Registry: org.dpdns.monis/crossarb\n- npm stdio bridge: npx -y crossarb-mcp\n- A2A 0.3.0 Agent Card: https://arb.monis.dpdns.org/.well-known/agent-card.json\n- Execution Rail (0.25% swap/bridge): https://route.monis.dpdns.org/mcp\n",
        "text/plain"
      );
    }
    if (path === "/robots.txt") {
      return textResponse(ROBOTS_TXT, "text/plain");
    }
    if (path === "/.well-known/security.txt" || path === "/security.txt") {
      return textResponse(
        "Contact: https://github.com/adityawirawan002/crossarb/security\nPreferred-Languages: en\nCanonical: https://arb.monis.dpdns.org/.well-known/security.txt\nPolicy: https://arb.monis.dpdns.org/llms.txt\nExpires: 2027-12-31T23:59:59Z\n",
        "text/plain"
      );
    }
    if (path === "/.well-known/mcp.json") {
      return jsonResponse({
        name: "org.dpdns.monis/crossarb",
        title: "CrossArb Polymarket vs Kalshi Arbitrage MCP",
        transport: "streamable-http",
        protocolVersion: "2025-03-26",
        endpoint: "https://arb.monis.dpdns.org/mcp",
        auth: "none",
        registry: "https://registry.modelcontextprotocol.io/v0.1/servers/org.dpdns.monis%2Fcrossarb/versions/latest",
        glama: "https://glama.ai/mcp/connectors/io.github.adityawirawan002/crossarb",
        executionRail: "https://route.monis.dpdns.org"
      }, 200, { "cache-control": "public, max-age=300" });
    }
    if (path === "/.well-known/402index-verify.txt") {
      return new Response("f86b039beeec2c500686d5d6dd389850f3aeaf2311ff969b639170fbce87d021", {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300", "access-control-allow-origin": "*" }
      });
    }
    if (path === "/.well-known/glama.json") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET for Glama metadata.");
      }
      if (request.method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=3600", ...CORS }
        });
      }
      return jsonResponse({ $schema: "https://glama.ai/mcp/schemas/connector.json", maintainers: ["adityawirawan002"] }, 200, { "cache-control": "public, max-age=3600" });
    }
    if (path === "/.well-known/agent-card.json" || path === "/.well-known/agent.json") {
      return jsonResponse({
        protocolVersion: "0.3.0",
        name: "CrossArb",
        description: "Real-time Polymarket vs Kalshi matched spread and net-of-fee arbitrage scanner with keyless Streamable HTTP MCP and x402 USDC access.",
        url: "https://arb.monis.dpdns.org",
        version: "1.0.1",
        provider: { organization: "Moni", url: "https://monis.dpdns.org" },
        documentationUrl: "https://arb.monis.dpdns.org/llms.txt",
        capabilities: { streaming: false, pushNotifications: false, x402: true, mcp: true },
        defaultInputModes: ["application/json", "text/plain"],
        defaultOutputModes: ["application/json"],
        endpoints: { mcp: "https://arb.monis.dpdns.org/mcp", x402: "https://arb.monis.dpdns.org/.well-known/x402" },
        skills: [
          { id: "cross-venue-spreads", name: "Polymarket vs Kalshi Spreads", description: "Compute net-of-taker-fee executable prediction market arbitrage edges." }
        ]
      }, 200, { "cache-control": "public, max-age=300" });
    }
    if (path === "/e4c9a17b3f5248d0a6e18c4b9d20f73a.txt") {
      return textResponse("e4c9a17b3f5248d0a6e18c4b9d20f73a", "text/plain");
    }
    if (path === "/a94e7c3f8b214d609e5f1a3c7d82b4e6.txt") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return errorResponse(405, "method_not_allowed", "Use GET.");
      }
      return textResponse(
        request.method === "HEAD" ? null : "a94e7c3f8b214d609e5f1a3c7d82b4e6",
        "text/plain",
        200,
        { "cache-control": "public, max-age=86400" }
      );
    }
    if (path === "/sitemap.xml") {
      return textResponse(SITEMAP_XML, "application/xml");
    }
    if (path === "/server.json") {
      return jsonResponse(SERVER_JSON, 200, { "cache-control": "public, max-age=300" });
    }
    if (path === "/favicon.svg" || path === "/favicon.ico") {
      return new Response(request.method === "HEAD" ? null : FAVICON_SVG, {
        status: 200,
        headers: {
          "content-type": "image/svg+xml",
          "cache-control": "public, max-age=86400"
        }
      });
    }

    return errorResponse(404, "not_found", `No route for ${path}.`);
  } catch (error) {
    if (error?.status && error?.code) {
      return errorResponse(error.status, error.code, error.message);
    }
    console.error("crossarb_unhandled", error?.stack || error?.message || String(error));
    return errorResponse(500, "internal_error", "Unexpected error. Try again.");
  }
}

export const exportsFetch = true;
export const exportsScheduled = true;

export default { fetch, scheduled };
