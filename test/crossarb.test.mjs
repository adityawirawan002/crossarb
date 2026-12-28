import test from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { PassThrough } from "node:stream";
import worker, {
  fetch as workerFetch,
  scheduled as workerScheduled,
  signKey,
  verifyKey,
  signCheckoutToken,
  verifyCheckoutToken,
  verifyBasePayment,
  verifySolanaPayment,
  kalshiTakerFee,
  computeOpportunity,
  scorePairMatch,
  matchMarkets,
  normalizePersonName,
  escHtml,
  escapeXml,
  renderCrossArbRssXml,
  renderCrossArbJsonFeed,
  __resetMemoryStore,
  __resetSnapshotCache,
  resetX402FeePayerCache
} from "../dist/worker.mjs";
import {
  parseCliArgs,
  formatHelp,
  startStdioBridge,
  runCli
} from "../bin/crossarb-mcp.mjs";

const TEST_SECRET = "test-crossarb-hmac-secret-2026";
const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const PAY_BASE = "0x9FEBfE0faE405d8A150E4734bf65B02565B28D3C";
const USDC_SOL = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const PAY_SOL = "AWLoj1kvKdq5BGWVa4BVhUyyp7RUpwYDBS6sfUdHa8DA";

function createMockKv() {
  const store = new Map();
  return {
    _store: store,
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, value) {
      store.set(key, String(value));
    },
    async delete(key) {
      store.delete(key);
    },
    async list({ prefix = "" } = {}) {
      const keys = [...store.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((name) => ({ name }));
      return { keys, list_complete: true };
    }
  };
}

function makePolyMarket(overrides = {}) {
  return {
    venue: "polymarket",
    id: overrides.id || "poly-1",
    slug: overrides.slug || "poly-slug",
    eventTitle: overrides.eventTitle || "",
    question: overrides.question || "Will the Fed increase interest rates by 25 bps after the January 2027 meeting?",
    subTitle: overrides.subTitle || "",
    category: overrides.category || "macro",
    yesBid: overrides.yesBid ?? 0.75,
    yesAsk: overrides.yesAsk ?? 0.76,
    noBid: overrides.noBid ?? 0.24,
    noAsk: overrides.noAsk ?? 0.25,
    yesMid: overrides.yesMid ?? 0.755,
    volumeUsd: overrides.volumeUsd ?? 250000,
    liquidityUsd: overrides.liquidityUsd ?? 100000,
    endDate: overrides.endDate || "2027-01-28T04:59:00Z",
    endTs: overrides.endTs ?? Math.floor(Date.parse(overrides.endDate || "2027-01-28T04:59:00Z") / 1000),
    url: overrides.url || "https://polymarket.com/event/fed-jan-2027"
  };
}

function makeKalshiMarket(overrides = {}) {
  return {
    venue: "kalshi",
    id: overrides.id || "KXFEDDECISION-27JAN-H25",
    eventTicker: overrides.eventTicker || "KXFEDDECISION-27JAN",
    seriesTicker: overrides.seriesTicker || "KXFEDDECISION",
    eventTitle: overrides.eventTitle || "",
    question: overrides.question || "Will the Federal Reserve Hike rates by 25bps at their January 2027 meeting?",
    subTitle: overrides.subTitle || "Hike 25bps",
    category: overrides.category || "macro",
    yesBid: overrides.yesBid ?? 0.73,
    yesAsk: overrides.yesAsk ?? 0.74,
    noBid: overrides.noBid ?? 0.26,
    noAsk: overrides.noAsk ?? 0.27,
    yesMid: overrides.yesMid ?? 0.735,
    volumeUsd: overrides.volumeUsd ?? 1000000,
    liquidityUsd: overrides.liquidityUsd ?? 300000,
    endDate: overrides.endDate || "2027-01-27T18:59:00Z",
    endTs: overrides.endTs ?? Math.floor(Date.parse(overrides.endDate || "2027-01-27T18:59:00Z") / 1000),
    url: overrides.url || "https://kalshi.com/markets/kxfeddecision"
  };
}

async function withMockFetch(handler, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

/* ------------------------------------------------------------------ */
/* 1. Strict Event & Outcome Matcher (Positive + Negative Guards)      */
/* ------------------------------------------------------------------ */

test("strict matcher: Fed exact month & bucket matches, Jan 2027 does NOT match Mar 2027 or wrong bucket", () => {
  const polyJanH25 = makePolyMarket({
    id: "poly-jan-h25",
    question: "Will the Fed increase interest rates by 25 bps after the January 2027 meeting?",
    subTitle: "25 bps increase",
    endDate: "2027-01-28T04:59:00Z"
  });
  const kalshiJanH25 = makeKalshiMarket({
    id: "KXFEDDECISION-27JAN-H25",
    question: "Will the Federal Reserve Hike rates by 25bps at their January 2027 meeting?",
    subTitle: "Hike 25bps",
    endDate: "2027-01-27T18:59:00Z"
  });
  const kalshiMarH25 = makeKalshiMarket({
    id: "KXFEDDECISION-27MAR-H25",
    question: "Will the Federal Reserve Hike rates by 25bps at their March 2027 meeting?",
    subTitle: "Hike 25bps",
    endDate: "2027-03-17T18:59:00Z"
  });
  const kalshiJanH0 = makeKalshiMarket({
    id: "KXFEDDECISION-27JAN-H0",
    question: "Will the Federal Reserve Hike rates by 0bps at their January 2027 meeting?",
    subTitle: "Fed maintains rate",
    endDate: "2027-01-27T18:59:00Z"
  });

  const good = scorePairMatch(polyJanH25, kalshiJanH25);
  assert.ok(good, "Exact Jan 2027 H25 pair must match");
  assert.equal(good.matchedBy, "exact_fed_bucket");
  assert.equal(good.matchConfidence, 98);

  const wrongMonth = scorePairMatch(polyJanH25, kalshiMarH25);
  assert.equal(wrongMonth, null, "Jan 2027 MUST NOT match Mar 2027");

  const wrongBucket = scorePairMatch(polyJanH25, kalshiJanH0);
  assert.equal(wrongBucket, null, "H25 hike MUST NOT match H0 hold");
});

test("strict matcher: blocks VP nominee vs Presidential nominee & AFC/NFC Conference vs Super Bowl", () => {
  const polyVp = makePolyMarket({
    id: "poly-vp-kelly",
    question: "Will Mark Kelly be the 2028 Democratic Vice-Presidential nominee?",
    subTitle: "Mark Kelly",
    category: "politics",
    endDate: "2028-11-08T04:59:00Z"
  });
  const kalshiPresNom = makeKalshiMarket({
    id: "KXPRESNOMD-28-MK",
    seriesTicker: "KXPRESNOMD",
    question: "Will Mark Kelly be the Democratic Presidential nominee in 2028?",
    subTitle: "Mark Kelly",
    category: "politics",
    endDate: "2028-11-07T15:00:00Z"
  });
  assert.equal(scorePairMatch(polyVp, kalshiPresNom), null, "VP nominee must never match Presidential nominee");

  const polyAfc = makePolyMarket({
    id: "poly-afc-buf",
    question: "Will Buffalo Bills win the 2027 NFL AFC Championship?",
    subTitle: "Buffalo Bills",
    category: "sports",
    endDate: "2027-01-25T04:59:00Z"
  });
  const kalshiSb = makeKalshiMarket({
    id: "KXSB-27-BUF",
    seriesTicker: "KXSB",
    question: "Will Buffalo win the 2027 Pro Football Championship?",
    subTitle: "Buffalo",
    category: "sports",
    endDate: "2027-02-14T23:30:00Z"
  });
  assert.equal(scorePairMatch(polyAfc, kalshiSb), null, "AFC Championship must never match Super Bowl");

  const polySb = makePolyMarket({
    id: "poly-sb-buf",
    question: "Will the Buffalo Bills win the 2027 NFL league championship?",
    subTitle: "Buffalo Bills",
    category: "sports",
    endDate: "2027-02-14T23:30:00Z"
  });
  const matchedSb = scorePairMatch(polySb, kalshiSb);
  assert.ok(matchedSb, "True Super Bowl 2027 team pair should match");
  assert.equal(matchedSb.matchedBy, "exact_championship_team");
  assert.equal(matchedSb.matchConfidence, 94);
});

test("strict matcher: general entity/date overlap rejects Jan 2027 vs Mar 2027, opposite directions, and mismatched prices", () => {
  const polyJan = makePolyMarket({
    id: "poly-gen-jan",
    question: "Will SpaceX Starship complete orbital refueling in January 2027?",
    category: "other",
    endDate: "2027-01-31T23:59:00Z"
  });
  const kalshiMar = makeKalshiMarket({
    id: "KXSPACEX-27MAR",
    seriesTicker: "KXSPACEX",
    question: "Will SpaceX Starship complete orbital refueling in March 2027?",
    subTitle: "",
    category: "other",
    endDate: "2027-03-31T23:59:00Z"
  });
  assert.equal(scorePairMatch(polyJan, kalshiMar), null, "General Jan 2027 must NOT match Mar 2027");

  const kalshiJan = makeKalshiMarket({
    id: "KXSPACEX-27JAN",
    seriesTicker: "KXSPACEX",
    question: "Will SpaceX Starship complete orbital refueling in January 2027?",
    subTitle: "",
    category: "other",
    endDate: "2027-01-31T23:59:00Z"
  });
  const matchedGen = scorePairMatch(polyJan, kalshiJan);
  assert.ok(matchedGen, "Exact same entity + Jan 2027 general event should match");
  assert.equal(matchedGen.matchedBy, "entity_date_overlap");
  assert.ok(matchedGen.matchConfidence >= 65);

  // Crypto direction & strike threshold guard
  const polyBtcAbove100 = makePolyMarket({
    id: "poly-btc-above-100",
    question: "Will Bitcoin be above $100,000 by December 31, 2026?",
    category: "crypto",
    endDate: "2026-12-31T23:59:00Z"
  });
  const kalshiBtcBelow100 = makeKalshiMarket({
    id: "KXBTCMINY-26DEC31-100000",
    seriesTicker: "KXBTCMINY",
    question: "Will Bitcoin be below $100,000 by Dec 31, 2026?",
    subTitle: "Below $100,000",
    category: "crypto",
    endDate: "2026-12-31T23:59:00Z"
  });
  const kalshiBtcAbove150 = makeKalshiMarket({
    id: "KXBTCMAXY-26DEC31-150000",
    seriesTicker: "KXBTCMAXY",
    question: "Will Bitcoin be above $150,000 by Dec 31, 2026?",
    subTitle: "Above $150,000",
    category: "crypto",
    endDate: "2026-12-31T23:59:00Z"
  });
  const kalshiBtcAbove100 = makeKalshiMarket({
    id: "KXBTCMAXY-26DEC31-99999.99",
    seriesTicker: "KXBTCMAXY",
    question: "Will Bitcoin be above $99,999.99 by Dec 31, 2026?",
    subTitle: "Above $99,999.99",
    category: "crypto",
    endDate: "2027-01-01T04:59:00Z"
  });

  assert.equal(scorePairMatch(polyBtcAbove100, kalshiBtcBelow100), null, "Above must NOT match below");
  assert.equal(scorePairMatch(polyBtcAbove100, kalshiBtcAbove150), null, "$100k must NOT match $150k");
  const btcMatch = scorePairMatch(polyBtcAbove100, kalshiBtcAbove100);
  assert.ok(btcMatch, "$100,000 should match $99,999.99 boundary");
  assert.equal(btcMatch.matchedBy, "exact_crypto_threshold");
});

test("strict matcher: person name normalization aligns initials & middle names", () => {
  assert.equal(normalizePersonName("J.D. Vance"), "jd vance");
  assert.equal(normalizePersonName("JD Vance"), "jd vance");
  assert.equal(normalizePersonName("J.B. Pritzker"), "jb pritzker");
  assert.equal(normalizePersonName("John N. Kennedy"), "john kennedy");
  assert.equal(normalizePersonName("Other"), "");
});

/* ------------------------------------------------------------------ */
/* 2. Exact Dutch-Book Cost, Kalshi Fee, APR & Divergence Math         */
/* ------------------------------------------------------------------ */

test("arbitrage & Kalshi fee math: exact ceil_cent(0.07*P*(1-P)), net/gross edges, APR & divergence", () => {
  assert.equal(kalshiTakerFee(0.74), 0.02); // 0.07 * 0.74 * 0.26 = 0.013468 -> 0.02
  assert.equal(kalshiTakerFee(0.16), 0.01); // 0.07 * 0.16 * 0.84 = 0.009408 -> 0.01
  assert.equal(kalshiTakerFee(0.5), 0.02);  // 0.07 * 0.25 = 0.0175 -> 0.02
  assert.equal(kalshiTakerFee(0), 0);
  assert.equal(kalshiTakerFee(1), 0);

  const now = Math.floor(Date.parse("2026-12-13T15:00:00Z") / 1000);

  // Gross arb eaten by Kalshi $0.02 fee (Fed Jan 2027 example)
  const polyGross = makePolyMarket({
    yesBid: 0.75,
    yesAsk: 0.76,
    noAsk: 0.25,
    yesMid: 0.755,
    endDate: "2027-01-28T04:59:00Z"
  });
  const kalshiGross = makeKalshiMarket({
    yesBid: 0.73,
    yesAsk: 0.74,
    noAsk: 0.27,
    yesMid: 0.735,
    endDate: "2027-01-27T18:59:00Z"
  });
  const oppGross = computeOpportunity(
    polyGross,
    kalshiGross,
    { matchConfidence: 98, matchedBy: "exact_fed_bucket", reason: "FOMC 2027-01 H25" },
    now
  );
  assert.equal(oppGross.direction, "KALSHI_YES_POLY_NO");
  assert.equal(oppGross.bestCost, 0.99);
  assert.equal(oppGross.estimatedFee, 0.02);
  assert.equal(oppGross.netCost, 1.01);
  assert.equal(oppGross.grossEdgePct, 1.01);
  assert.equal(oppGross.netEdgePct, -0.99);
  assert.equal(oppGross.isPureArb, true);
  assert.equal(oppGross.isNetArb, false);
  assert.equal(oppGross.midSpreadPct, 2);
  assert.equal(oppGross.isDivergence, true);
  assert.equal(oppGross.opportunityType, "ARB_GROSS");
  assert.ok(oppGross.annualizedApr > 7 && oppGross.annualizedApr < 10);

  // Net-positive arb after Kalshi fee
  const polyNet = makePolyMarket({
    yesBid: 0.10,
    yesAsk: 0.11,
    noAsk: 0.90,
    yesMid: 0.105,
    endDate: "2027-04-28T04:59:00Z"
  });
  const kalshiNet = makeKalshiMarket({
    yesBid: 0.13,
    yesAsk: 0.14,
    noAsk: 0.87,
    yesMid: 0.135,
    endDate: "2027-04-28T18:59:00Z"
  });
  const oppNet = computeOpportunity(
    polyNet,
    kalshiNet,
    { matchConfidence: 98, matchedBy: "exact_fed_bucket", reason: "FOMC 2027-04 C25" },
    now
  );
  assert.equal(oppNet.direction, "POLY_YES_KALSHI_NO");
  assert.equal(oppNet.bestCost, 0.98);
  assert.equal(oppNet.estimatedFee, 0.01); // 0.07 * 0.87 * 0.13 = 0.007917 -> 0.01
  assert.equal(oppNet.netCost, 0.99);
  assert.equal(oppNet.isNetArb, true);
  assert.equal(oppNet.opportunityType, "ARB_NET");
  assert.equal(oppNet.netEdgePct, 1.01);

  // Pure divergence (cost >= 1.00 on both sides, midSpreadPct >= 2.0%)
  const polyDiv = makePolyMarket({ yesBid: 0.54, yesAsk: 0.59, noAsk: 0.46, yesMid: 0.565 });
  const kalshiDiv = makeKalshiMarket({ yesBid: 0.51, yesAsk: 0.56, noAsk: 0.49, yesMid: 0.535 });
  const oppDiv = computeOpportunity(
    polyDiv,
    kalshiDiv,
    { matchConfidence: 92, matchedBy: "exact_macro_recession", reason: "US recession 2027" },
    now
  );
  assert.equal(oppDiv.isPureArb, false);
  assert.equal(oppDiv.isDivergence, true);
  assert.equal(oppDiv.midSpreadPct, 3);
  assert.equal(oppDiv.opportunityType, "DIVERGENCE");
});

/* ------------------------------------------------------------------ */
/* 3. Pro Auth (arb_...), /api/activate (Base & Solana) & KV Replay    */
/* ------------------------------------------------------------------ */

test("HMAC auth: signKey & verifyKey with arb_ prefix, tamper & expiry checks", async () => {
  const now = Math.floor(Date.now() / 1000);
  const key = await signKey({ v: 1, t: "pro", exp: now + 3600, iat: now }, TEST_SECRET);
  assert.ok(key.startsWith("arb_"));

  const ok = await verifyKey(key, TEST_SECRET, now);
  assert.equal(ok.ok, true);
  assert.equal(ok.payload.t, "pro");

  const tampered = `${key.slice(0, -2)}aa`;
  assert.equal((await verifyKey(tampered, TEST_SECRET, now)).ok, false);

  const expired = await verifyKey(key, TEST_SECRET, now + 7200);
  assert.equal(expired.ok, false);
  assert.equal(expired.reason, "expired");

  const wrongPrefix = key.replace(/^arb_/, "sharp_");
  assert.equal((await verifyKey(wrongPrefix, TEST_SECRET, now)).ok, false);
});

async function postJson(path, body, env) {
  const res = await workerFetch(
    new Request(`https://arb.monis.dpdns.org${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    }),
    env
  );
  const data = await res.json();
  return { res, data };
}

test("POST /api/checkout: stateless signed checkout intent with 0 KV writes & strict validation", async () => {
  let kvReads = 0;
  let kvWrites = 0;
  const env = {
    PRO_HMAC_SECRET: TEST_SECRET,
    CROSSARB_KV: {
      async get() {
        kvReads += 1;
        return null;
      },
      async put() {
        kvWrites += 1;
      }
    }
  };

  const { res, data } = await postJson(
    "/api/checkout",
    { chain: "base", plan: "pass7", payerAddress: "0xAbCdEf0123456789aBcDeF0123456789AbCdEf01" },
    env
  );
  assert.equal(res.status, 201);
  assert.equal(data.ok, true);
  assert.equal(kvReads, 0, "POST /api/checkout must do 0 KV reads");
  assert.equal(kvWrites, 0, "POST /api/checkout must do 0 KV writes");
  assert.match(data.intentId, /^pi_[0-9a-f]{16}$/);
  assert.equal(data.plan, "pass7");
  assert.equal(data.payerAddress, "0xabcdef0123456789abcdef0123456789abcdef01");
  assert.ok(data.exactAmountMicros >= 7_000_001 && data.exactAmountMicros <= 7_009_999);
  assert.match(data.exactAmountUsdc, /^7\.00\d{4}$/);

  const verified = await verifyCheckoutToken(data.checkoutToken, TEST_SECRET);
  assert.equal(verified.ok, true);
  assert.equal(verified.payload.exactAmountMicros, data.exactAmountMicros);

  const badChain = await postJson("/api/checkout", { chain: "polygon" }, env);
  assert.equal(badChain.res.status, 400);
  assert.equal(badChain.data.error.code, "invalid_chain");

  const badPlan = await postJson("/api/checkout", { chain: "base", plan: "free" }, env);
  assert.equal(badPlan.res.status, 400);
  assert.equal(badPlan.data.error.code, "invalid_plan");

  const badPayer = await postJson("/api/checkout", { chain: "solana", payerAddress: "0x123" }, env);
  assert.equal(badPayer.res.status, 400);
  assert.equal(badPayer.data.error.code, "invalid_payer_address");

  const noSecret = await postJson("/api/checkout", { chain: "base" }, {});
  assert.equal(noSecret.res.status, 503);
  assert.equal(noSecret.data.error.code, "signing_secret_missing");
});

test("Security: /api/activate rejects unbound calls, tampered tokens, wrong secret, and expired intents", async () => {
  const env = { SIGNING_SECRET: TEST_SECRET };
  const txHash = "0x" + "1".repeat(64);

  // 1) Missing checkoutToken -> 400 checkout_intent_required
  const unbound = await postJson("/api/activate", { chain: "base", txHash }, env);
  assert.equal(unbound.res.status, 400);
  assert.equal(unbound.data.error.code, "checkout_intent_required");

  // 2) Tampered checkoutToken -> 403 invalid_checkout_token
  const { data: chk } = await postJson("/api/checkout", { chain: "base", plan: "pro30" }, env);
  const [pB64, sB64] = chk.checkoutToken.split(".");
  const tampered = `${pB64}.${sB64.slice(0, -2)}${sB64.endsWith("AA") ? "BB" : "AA"}`;
  const rTampered = await postJson("/api/activate", { checkoutToken: tampered, txHash }, env);
  assert.equal(rTampered.res.status, 403);
  assert.equal(rTampered.data.error.code, "invalid_checkout_token");

  // 3) Wrong secret -> 403 invalid_checkout_token
  const now = Math.floor(Date.now() / 1000);
  const wrongSecret = await signCheckoutToken(
    {
      v: 1,
      id: "pi_1122334455667788",
      chain: "base",
      plan: "pass7",
      exactAmountMicros: 7_001_234,
      payerAddress: null,
      iat: now - 5,
      exp: now + 1795,
      n: "8877665544332211"
    },
    "wrong-secret"
  );
  const rWrong = await postJson("/api/activate", { checkoutToken: wrongSecret, txHash }, env);
  assert.equal(rWrong.res.status, 403);
  assert.equal(rWrong.data.error.code, "invalid_checkout_token");

  // 4) Expired checkoutToken -> 410 intent_expired
  const expiredToken = await signCheckoutToken(
    {
      v: 1,
      id: "pi_9988776655443322",
      chain: "base",
      plan: "pass7",
      exactAmountMicros: 7_001_234,
      payerAddress: null,
      iat: now - 3600,
      exp: now - 10,
      n: "2233445566778899"
    },
    TEST_SECRET
  );
  const rExpired = await postJson("/api/activate", { checkoutToken: expiredToken, txHash }, env);
  assert.equal(rExpired.res.status, 410);
  assert.equal(rExpired.data.error.code, "intent_expired");
});

test("POST /api/activate: Base 2-step checkout ($7/$19), exact amount, payer, timestamp & non-leaking 409 KV replay", async () => {
  __resetMemoryStore();
  const kv = createMockKv();
  const env = { SIGNING_SECRET: TEST_SECRET, CROSSARB_KV: kv };
  const txHash7 = "0x" + "a".repeat(64);
  const txHash19 = "0x" + "b".repeat(64);
  const txHashRound = "0x" + "c".repeat(64);
  const txHashOld = "0x" + "d".repeat(64);
  const txHashWrongPayer = "0x" + "e".repeat(64);
  const txHashNoBlock = "0x" + "f".repeat(64);
  const payerGood = "0x1111111111111111111111111111111111111111";
  const payerBad = "0x2222222222222222222222222222222222222222";
  const now = Math.floor(Date.now() / 1000);

  const { res: c7Res, data: chk7 } = await postJson(
    "/api/checkout",
    { chain: "base", plan: "pass7", payerAddress: payerGood },
    env
  );
  assert.equal(c7Res.status, 201);
  const { res: c19Res, data: chk19 } = await postJson(
    "/api/checkout",
    { chain: "base", plan: "pro30" },
    env
  );
  assert.equal(c19Res.status, 201);
  assert.equal(kv._store.size, 0, "checkout must write 0 KV keys");

  const makeReceipt = (rawMicros, from = payerGood, blockNumber = "0x100") => ({
    status: "0x1",
    blockNumber,
    logs: [
      {
        address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        topics: [
          "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
          "0x" + "0".repeat(24) + from.slice(2).toLowerCase(),
          "0x" + "0".repeat(24) + "9FEBfE0faE405d8A150E4734bf65B02565B28D3C".toLowerCase()
        ],
        data: "0x" + BigInt(rawMicros).toString(16)
      }
    ]
  });

  await withMockFetch(async (_url, init) => {
    const rpc = JSON.parse(init.body);
    if (rpc.method === "eth_getBlockByNumber") {
      const blk = rpc.params[0];
      if (blk === "0x101") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { timestamp: "0x" + (now - 300).toString(16) } }));
      }
      if (blk === "0x102") {
        return new Response("block rpc down", { status: 503 });
      }
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { timestamp: "0x" + now.toString(16) } }));
    }
    const h = rpc.params[0];
    if (h === txHash7) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: makeReceipt(chk7.exactAmountMicros, payerGood) }));
    }
    if (h === txHash19) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: makeReceipt(chk19.exactAmountMicros, payerBad) }));
    }
    if (h === txHashRound) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: makeReceipt(7_000_000, payerGood) }));
    }
    if (h === txHashOld) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: makeReceipt(chk7.exactAmountMicros, payerGood, "0x101") }));
    }
    if (h === txHashWrongPayer) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: makeReceipt(chk7.exactAmountMicros, payerBad) }));
    }
    if (h === txHashNoBlock) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: makeReceipt(chk7.exactAmountMicros, payerGood, "0x102") }));
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: null }));
  }, async () => {
    // 1) Round $7.000000 instead of exact $7.00xxxx -> 422 exact_amount_mismatch
    const rRound = await postJson("/api/activate", { checkoutToken: chk7.checkoutToken, txHash: txHashRound }, env);
    assert.equal(rRound.res.status, 422);
    assert.equal(rRound.data.error.code, "exact_amount_mismatch");

    // 2) Historical tx predating checkout -> 422 tx_predates_checkout
    const rOld = await postJson("/api/activate", { checkoutToken: chk7.checkoutToken, txHash: txHashOld }, env);
    assert.equal(rOld.res.status, 422);
    assert.equal(rOld.data.error.code, "tx_predates_checkout");

    // 3) Wrong payerAddress -> 422 payer_mismatch
    const rBadPayer = await postJson("/api/activate", { checkoutToken: chk7.checkoutToken, txHash: txHashWrongPayer }, env);
    assert.equal(rBadPayer.res.status, 422);
    assert.equal(rBadPayer.data.error.code, "payer_mismatch");

    // 4) Block timestamp lookup failure fails closed -> 502 block_timestamp_unavailable
    const rNoBlock = await postJson("/api/activate", { checkoutToken: chk7.checkoutToken, txHash: txHashNoBlock }, env);
    assert.equal(rNoBlock.res.status, 502);
    assert.equal(rNoBlock.data.error.code, "block_timestamp_unavailable");

    // 5) Valid exact $7.00xxxx USDC -> 7-day pass
    const { res: r7, data: d7 } = await postJson("/api/activate", { checkoutToken: chk7.checkoutToken, txHash: txHash7 }, env);
    assert.equal(r7.status, 200);
    assert.equal(d7.ok, true);
    assert.equal(d7.tier, "pass");
    assert.equal(d7.expiresInDays, 7);
    assert.equal(d7.exactAmountMicros, chk7.exactAmountMicros);
    assert.equal(d7.replayed, false);
    assert.ok(d7.apiKey.startsWith("arb_"));
    assert.ok(!kv._store.get(`tx:base:${txHash7}`).includes(d7.apiKey));

    // 6) Replay same tx -> 409 tx_already_used and NEVER leaks apiKey!
    const { res: r7Replay, data: d7Replay } = await postJson(
      "/api/activate",
      { checkoutToken: chk7.checkoutToken, txHash: txHash7 },
      env
    );
    assert.equal(r7Replay.status, 409);
    assert.equal(d7Replay.ok, false);
    assert.equal(d7Replay.error.code, "tx_already_used");
    assert.equal(d7Replay.apiKey, undefined);
    assert.ok(!JSON.stringify(d7Replay).includes(d7.apiKey));

    // 7) Valid exact $19.00xxxx USDC -> 30-day pro
    const { res: r19, data: d19 } = await postJson("/api/activate", { checkoutToken: chk19.checkoutToken, txHash: txHash19 }, env);
    assert.equal(r19.status, 200);
    assert.equal(d19.tier, "pro");
    assert.equal(d19.expiresInDays, 30);
    assert.equal(d19.exactAmountMicros, chk19.exactAmountMicros);
  });
});

test("POST /api/activate: Solana 2-step checkout ($19), exact amount, payer, historical tx, missing blockTime & wrong recipient", async () => {
  __resetMemoryStore();
  const kv = createMockKv();
  const env = { SIGNING_SECRET: TEST_SECRET, CROSSARB_KV: kv };
  const sigGood = "5" + "A".repeat(86);
  const sigWrong = "4" + "B".repeat(86);
  const sigRound = "3" + "C".repeat(86);
  const sigOld = "2" + "D".repeat(86);
  const sigWrongPayer = "6" + "E".repeat(86);
  const sigNoTime = "7" + "F".repeat(86);
  const solPayer = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
  const solOther = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
  const now = Math.floor(Date.now() / 1000);

  const { res: cRes, data: chk } = await postJson(
    "/api/checkout",
    { chain: "solana", plan: "pro30", payerAddress: solPayer },
    env
  );
  assert.equal(cRes.status, 201);

  const makeSolTx = ({ delta, blockTime = now, payer = solPayer, feePayer = null }) => ({
    slot: 123456,
    blockTime,
    meta: {
      err: null,
      preTokenBalances: [
        {
          mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          owner: "AWLoj1kvKdq5BGWVa4BVhUyyp7RUpwYDBS6sfUdHa8DA",
          uiTokenAmount: { amount: "1000000" }
        },
        ...(payer
          ? [{
              mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
              owner: payer,
              uiTokenAmount: { amount: String(delta + 1_000_000) }
            }]
          : [])
      ],
      postTokenBalances: [
        {
          mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          owner: "AWLoj1kvKdq5BGWVa4BVhUyyp7RUpwYDBS6sfUdHa8DA",
          uiTokenAmount: { amount: String(1_000_000 + delta) }
        },
        ...(payer
          ? [{
              mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
              owner: payer,
              uiTokenAmount: { amount: "1000000" }
            }]
          : [])
      ]
    },
    transaction: feePayer ? { message: { accountKeys: [{ pubkey: feePayer, signer: true }] } } : {}
  });

  await withMockFetch(async (_url, init) => {
    const rpc = JSON.parse(init.body);
    const sig = rpc.params[0];
    if (sig === sigGood) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: makeSolTx({ delta: chk.exactAmountMicros }) }));
    }
    if (sig === sigRound) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: makeSolTx({ delta: 19_000_000 }) }));
    }
    if (sig === sigOld) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: makeSolTx({ delta: chk.exactAmountMicros, blockTime: now - 300 }) }));
    }
    if (sig === sigWrongPayer) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: makeSolTx({ delta: chk.exactAmountMicros, payer: solOther }) }));
    }
    if (sig === sigNoTime) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: makeSolTx({ delta: chk.exactAmountMicros, blockTime: null }) }));
    }
    return new Response(JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      result: {
        slot: 123457,
        blockTime: now,
        meta: { err: null, preTokenBalances: [], postTokenBalances: [] }
      }
    }));
  }, async () => {
    const rWrong = await postJson("/api/activate", { checkoutToken: chk.checkoutToken, txHash: sigWrong }, env);
    assert.equal(rWrong.res.status, 422);
    assert.equal(rWrong.data.error.code, "wrong_recipient");

    const rRound = await postJson("/api/activate", { checkoutToken: chk.checkoutToken, txHash: sigRound }, env);
    assert.equal(rRound.res.status, 422);
    assert.equal(rRound.data.error.code, "exact_amount_mismatch");

    const rOld = await postJson("/api/activate", { checkoutToken: chk.checkoutToken, txHash: sigOld }, env);
    assert.equal(rOld.res.status, 422);
    assert.equal(rOld.data.error.code, "tx_predates_checkout");

    const rPayer = await postJson("/api/activate", { checkoutToken: chk.checkoutToken, txHash: sigWrongPayer }, env);
    assert.equal(rPayer.res.status, 422);
    assert.equal(rPayer.data.error.code, "payer_mismatch");

    const rNoTime = await postJson("/api/activate", { checkoutToken: chk.checkoutToken, txHash: sigNoTime }, env);
    assert.equal(rNoTime.res.status, 422);
    assert.equal(rNoTime.data.error.code, "block_timestamp_unavailable");

    const rOk = await postJson("/api/activate", { checkoutToken: chk.checkoutToken, txHash: sigGood }, env);
    assert.equal(rOk.res.status, 200);
    assert.equal(rOk.data.tier, "pro");
    assert.equal(rOk.data.exactAmountMicros, chk.exactAmountMicros);
    assert.ok(rOk.data.apiKey.startsWith("arb_"));

    // Direct helper verification works with custom fetchImpl too
    const direct = await verifySolanaPayment(sigGood, {
      exactAmountMicros: chk.exactAmountMicros,
      minTimestamp: now - 15,
      maxTimestamp: now + 300,
      payerAddress: solPayer,
      now
    });
    assert.equal(direct.ok, true);
    assert.equal(direct.amountRaw, String(chk.exactAmountMicros));
    assert.equal(typeof verifyBasePayment, "function");
  });
});

/* ------------------------------------------------------------------ */
/* 4. Discord SSRF Protection, Alerts CRUD & scheduled() 6h Dedup      */
/* ------------------------------------------------------------------ */

test("Pro alerts: blocks SSRF webhook URLs and supports save/get/test/delete", async () => {
  __resetMemoryStore();
  const kv = createMockKv();
  const env = { SIGNING_SECRET: TEST_SECRET, CROSSARB_KV: kv };
  const now = Math.floor(Date.now() / 1000);
  const proKey = await signKey({ v: 1, t: "pro", exp: now + 86400, iat: now }, TEST_SECRET);
  const authHeader = { authorization: `Bearer ${proKey}`, "content-type": "application/json" };

  const ssrfUrls = [
    "http://169.254.169.254/latest/meta-data/",
    "http://127.0.0.1:8787/api/webhooks/123/abc",
    "https://evil.com/api/webhooks/123/abc",
    "https://discord.com.evil.com/api/webhooks/123/abc",
    "http://discord.com/api/webhooks/123/abc",
    "https://discord.com/api/webhooks/123/abc?redirect=http://localhost"
  ];
  for (const badUrl of ssrfUrls) {
    const res = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/pro/alerts", {
        method: "POST",
        headers: authHeader,
        body: JSON.stringify({ discordWebhookUrl: badUrl })
      }),
      env
    );
    assert.equal(res.status, 400, `SSRF URL should be rejected: ${badUrl}`);
    const body = await res.json();
    assert.equal(body.error.code, "invalid_webhook_url");
  }

  // Save valid Discord webhook
  const validWebhook = "https://discord.com/api/webhooks/123456789012345678/valid_Token-abc123";
  const saveRes = await workerFetch(
    new Request("https://arb.monis.dpdns.org/api/pro/alerts", {
      method: "POST",
      headers: authHeader,
      body: JSON.stringify({
        discordWebhookUrl: validWebhook,
        minGrossEdgePct: 0.5,
        minMidSpreadPct: 2.0,
        minConfidence: 80
      })
    }),
    env
  );
  assert.equal(saveRes.status, 200);
  const saved = await saveRes.json();
  assert.equal(saved.configured, true);
  assert.equal(saved.storage, "kv");

  // GET config
  const getRes = await workerFetch(
    new Request("https://arb.monis.dpdns.org/api/pro/alerts", {
      headers: { authorization: `Bearer ${proKey}` }
    }),
    env
  );
  assert.equal(getRes.status, 200);
  assert.equal((await getRes.json()).alert.discordWebhookUrl, validWebhook);

  // Test alert delivery
  let deliveredPayload = null;
  await withMockFetch(async (url, init) => {
    assert.equal(url, validWebhook);
    deliveredPayload = JSON.parse(init.body);
    return new Response(null, { status: 204 });
  }, async () => {
    const testRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/pro/alerts/test", {
        method: "POST",
        headers: { authorization: `Bearer ${proKey}` }
      }),
      env
    );
    assert.equal(testRes.status, 200);
    const body = await testRes.json();
    assert.equal(body.delivered, true);
    assert.ok(deliveredPayload?.embeds?.[0]?.title?.includes("[TEST]"));
  });

  // Delete config
  const delRes = await workerFetch(
    new Request("https://arb.monis.dpdns.org/api/pro/alerts", {
      method: "DELETE",
      headers: { authorization: `Bearer ${proKey}` }
    }),
    env
  );
  assert.equal(delRes.status, 200);
  assert.equal((await delRes.json()).deleted, true);
});

test("scheduled() cron: dispatches Discord alerts and deduplicates for 6 hours", async () => {
  __resetSnapshotCache();
  const kv = createMockKv();
  const env = { SIGNING_SECRET: TEST_SECRET, CROSSARB_KV: kv };
  const now = Math.floor(Date.now() / 1000);
  const proKey = await signKey({ v: 1, t: "pro", exp: now + 86400, iat: now }, TEST_SECRET);
  const webhookUrl = "https://discord.com/api/webhooks/999888777666555444/cron_Token-999";

  // Register active subscriber + an expired subscriber
  await workerFetch(
    new Request("https://arb.monis.dpdns.org/api/pro/alerts", {
      method: "POST",
      headers: { authorization: `Bearer ${proKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        discordWebhookUrl: webhookUrl,
        minGrossEdgePct: 0.5,
        minMidSpreadPct: 2.0,
        minConfidence: 80
      })
    }),
    env
  );
  await kv.put(
    "alert:sub:expiredsub000001",
    JSON.stringify({ subId: "expiredsub000001", discordWebhookUrl: webhookUrl, exp: now - 10, enabled: true })
  );

  let webhookCalls = 0;
  await withMockFetch(async (url) => {
    const u = String(url);
    if (u.startsWith("https://gamma-api.polymarket.com/markets")) {
      return new Response(JSON.stringify([{
        conditionId: "0xfedjan27h25",
        slug: "fed-jan-2027-h25",
        question: "Will the Fed increase interest rates by 25 bps after the January 2027 meeting?",
        groupItemTitle: "25 bps increase",
        outcomes: '["Yes", "No"]',
        outcomePrices: '["0.755", "0.245"]',
        bestBid: 0.75,
        bestAsk: 0.76,
        volume24hr: 236000,
        liquidity: 90000,
        endDate: "2027-01-28T04:59:00Z",
        active: true,
        closed: false
      }]));
    }
    if (u.startsWith("https://gamma-api.polymarket.com/public-search")) {
      return new Response(JSON.stringify({ events: [] }));
    }
    if (u.includes("series_ticker=KXFEDDECISION")) {
      return new Response(JSON.stringify({
        markets: [{
          ticker: "KXFEDDECISION-27JAN-H25",
          event_ticker: "KXFEDDECISION-27JAN",
          title: "Will the Federal Reserve Hike rates by 25bps at their January 2027 meeting?",
          yes_sub_title: "Hike 25bps",
          yes_bid_dollars: "0.7300",
          yes_ask_dollars: "0.7400",
          no_bid_dollars: "0.2600",
          no_ask_dollars: "0.2700",
          volume_fp: "1077233.00",
          open_interest_fp: "250000.00",
          close_time: "2027-01-27T18:59:00Z",
          status: "active"
        }]
      }));
    }
    if (u.startsWith("https://api.elections.kalshi.com/")) {
      return new Response(JSON.stringify({ markets: [], events: [] }));
    }
    if (u.startsWith("https://api.limitless.exchange/")) {
      return new Response(JSON.stringify([]));
    }
    if (u === webhookUrl) {
      webhookCalls += 1;
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected fetch URL: ${u}`);
  }, async () => {
    const run1 = await workerScheduled({}, env, {});
    assert.equal(run1.ok, true);
    assert.equal(run1.activeSubscribers, 1);
    assert.equal(run1.expiredSkipped, 1);
    assert.equal(run1.alertsSent, 1);
    assert.equal(webhookCalls, 1);

    const run2 = await workerScheduled({}, env, {});
    assert.equal(run2.ok, true);
    assert.equal(run2.alertsSent, 0);
    assert.equal(run2.duplicatesSkipped, 1);
    assert.equal(webhookCalls, 1);
  });
});

/* ------------------------------------------------------------------ */
/* 5. Discovery Routes, HTML Dashboard & MCP Tools + Stdio Bridge      */
/* ------------------------------------------------------------------ */

test("discovery routes, HTML dashboard backlinks, Pro CSV & MCP 3-tool suite + stdio bridge", async () => {
  __resetSnapshotCache();
  const env = { SIGNING_SECRET: TEST_SECRET };
  const now = Math.floor(Date.now() / 1000);
  const proKey = await signKey({ v: 1, t: "pro", exp: now + 3600, iat: now }, TEST_SECRET);

  // Dashboard HTML checks
  const htmlRes = await workerFetch(new Request("https://arb.monis.dpdns.org/"), env);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.ok(html.includes("https://glama.ai/mcp/connectors/io.github.adityawirawan002/crossarb"));
  assert.ok(html.includes("https://sharp.monis.dpdns.org"));
  assert.ok(html.includes("https://sharp.monis.dpdns.org/"));
  assert.ok(html.includes("Trade Poly Leg (Sharp CLOB V2)"));
  assert.ok(html.includes("npx @moni73/sharp-poly-cli"));
  assert.ok(html.includes("https://funding.monis.dpdns.org"));
  assert.ok(html.includes("https://tools.monis.dpdns.org/polymarket-calc"));
  assert.ok(html.includes("All Matched") && html.includes("Pure Arbs") && html.includes("Divergences"));

  // Discovery documents
  const srvRes = await workerFetch(new Request("https://arb.monis.dpdns.org/server.json"), env);
  assert.equal(srvRes.status, 200);
  const srv = await srvRes.json();
  assert.equal(srv.name, "io.github.adityawirawan002/crossarb");
  assert.ok(srv.description.length <= 100, `server.json description too long: ${srv.description.length}`);

  for (const path of ["/api/health", "/openapi.json", "/llms.txt", "/robots.txt", "/sitemap.xml", "/favicon.svg"]) {
    const r = await workerFetch(new Request(`https://arb.monis.dpdns.org${path}`), env);
    assert.equal(r.status, 200, `${path} should return 200`);
    if (path === "/openapi.json") {
      const spec = await r.json();
      assert.ok(spec.paths["/api/checkout"]);
      assert.ok(spec.paths["/api/activate"]);
    }
    if (path === "/llms.txt") {
      const txt = await r.text();
      assert.ok(txt.includes("/api/checkout"));
    }
  }

  // Mock upstreams for deterministic API + MCP + Stdio Bridge tests
  await withMockFetch(async (url) => {
    const u = String(url);
    if (u.startsWith("https://gamma-api.polymarket.com/markets")) {
      return new Response(JSON.stringify([{
        conditionId: "0xfedapr27c25",
        slug: "fed-apr-2027-c25",
        question: "Will the Fed decrease interest rates by 25 bps after the April 2027 meeting?",
        groupItemTitle: "25 bps decrease",
        outcomes: '["Yes", "No"]',
        outcomePrices: '["0.105", "0.895"]',
        bestBid: 0.10,
        bestAsk: 0.11,
        volume24hr: 185000,
        liquidity: 85000,
        endDate: "2027-04-28T04:59:00Z",
        active: true,
        closed: false
      }]));
    }
    if (u.startsWith("https://gamma-api.polymarket.com/public-search")) {
      return new Response(JSON.stringify({ events: [] }));
    }
    if (u.includes("series_ticker=KXFEDDECISION")) {
      return new Response(JSON.stringify({
        markets: [{
          ticker: "KXFEDDECISION-27APR-C25",
          event_ticker: "KXFEDDECISION-27APR",
          title: "Will the Federal Reserve Cut rates by 25bps at their April 2027 meeting?",
          yes_sub_title: "Cut 25bps",
          yes_bid_dollars: "0.1300",
          yes_ask_dollars: "0.1400",
          no_bid_dollars: "0.8600",
          no_ask_dollars: "0.8700",
          volume_fp: "450000.00",
          open_interest_fp: "110000.00",
          close_time: "2027-04-28T18:59:00Z",
          status: "active"
        }]
      }));
    }
    if (u.startsWith("https://api.elections.kalshi.com/")) {
      return new Response(JSON.stringify({ markets: [], events: [] }));
    }
    if (u.startsWith("https://api.limitless.exchange/")) {
      return new Response(JSON.stringify([]));
    }
    throw new Error(`Unexpected fetch: ${u}`);
  }, async () => {
    // Pro endpoint rejects unauthenticated and returns CSV when authenticated
    const unauth = await workerFetch(new Request("https://arb.monis.dpdns.org/api/pro/spreads"), env);
    assert.equal(unauth.status, 401);

    const csvRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/pro/spreads?format=csv", {
        headers: { authorization: `Bearer ${proKey}` }
      }),
      env
    );
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get("content-type").includes("text/csv"));
    const csv = await csvRes.text();
    assert.ok(csv.includes("KXFEDDECISION-27APR-C25"));

    // MCP initialize + tools/list + all 3 tools
    const mcpCall = async (payload, headers = {}) => {
      const r = await workerFetch(
        new Request("https://arb.monis.dpdns.org/mcp", {
          method: "POST",
          headers: { "content-type": "application/json", ...headers },
          body: JSON.stringify(payload)
        }),
        env
      );
      return await r.json();
    };

    const init = await mcpCall({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    assert.equal(init.result.protocolVersion, "2025-03-26");

    const list = await mcpCall({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const toolNames = list.result.tools.map((t) => t.name);
    assert.deepEqual(toolNames, [
      "get_cross_venue_arbs",
      "search_matched_markets",
      "get_pro_cross_venue_arbs"
    ]);

    const tFree = await mcpCall({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "get_cross_venue_arbs", arguments: { limit: 5 } }
    });
    assert.equal(tFree.result.structuredContent.count, 1);

    const tSearch = await mcpCall({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "search_matched_markets", arguments: { query: "April" } }
    });
    assert.equal(tSearch.result.structuredContent.count, 1);

    const tProDenied = await mcpCall({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "get_pro_cross_venue_arbs", arguments: {} }
    });
    assert.equal(tProDenied.error.code, -32001);

    const tProOk = await mcpCall(
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "get_pro_cross_venue_arbs", arguments: { category: "macro" } }
      },
      { authorization: `Bearer ${proKey}` }
    );
    assert.equal(tProOk.result.structuredContent.count, 1);

    // Embedded Stdio MCP Bridge test
    assert.ok(formatHelp().includes("crossarb-mcp"));
    const parsedArgs = parseCliArgs(["--spreads", "--tab", "arb", "--limit", "5", "--json"], {});
    assert.equal(parsedArgs.tab, "arb");
    assert.equal(parsedArgs.limit, 5);

    const inStream = new PassThrough();
    const outStream = new PassThrough();
    let capturedOut = "";
    outStream.on("data", (chunk) => { capturedOut += chunk.toString("utf8"); });

    const bridge = startStdioBridge({
      input: inStream,
      output: outStream,
      endpoint: "https://arb.monis.dpdns.org/mcp",
      fetchImpl: (url, init) => workerFetch(new Request(url, init), env)
    });
    inStream.write(`${JSON.stringify({ jsonrpc: "2.0", id: 10, method: "tools/list" })}\n`);
    inStream.end();
    await bridge.done;
    const line = JSON.parse(capturedOut.trim());
    assert.equal(line.id, 10);
    assert.equal(line.result.tools.length, 3);

    // CLI --search --json mode
    let cliOut = "";
    const cliStream = new PassThrough();
    cliStream.on("data", (c) => { cliOut += c.toString("utf8"); });
    const code = await runCli(["--search", "Fed", "--json"], {
      output: cliStream,
      fetchImpl: (url, init) => workerFetch(new Request(url, init), env)
    });
    assert.equal(code, 0);
    assert.equal(JSON.parse(cliOut).count, 1);
  });
});

/* ------------------------------------------------------------------ */
/* 5b. x402 v2+v1 Pay-Per-Call Micro-Payment Endpoint & Discovery      */
/* ------------------------------------------------------------------ */

test("x402 v2+v1: discovery, 402 challenge, fail-closed verify/settle, Base & Solana Pro arbs, and replay protection", async () => {
  __resetMemoryStore();
  __resetSnapshotCache();
  resetX402FeePayerCache();

  const liveFeePayer = "LivePayAIFeePayer11111111111111111111111111";
  const baseTx = "0x" + "ab".repeat(32);
  const solSig = "5SolanaX402SettledSig1111111111111111111111111111111";
  const kv = createMockKv();
  let kvWrites = 0;
  let kvReads = 0;
  const origGet = kv.get.bind(kv);
  const origPut = kv.put.bind(kv);
  kv.get = async (key) => {
    kvReads += 1;
    return origGet(key);
  };
  kv.put = async (key, value, opts) => {
    kvWrites += 1;
    return origPut(key, value, opts);
  };
  const env = { PUBLIC_BASE_URL: "https://arb.monis.dpdns.org", CROSSARB_KV: kv };

  const makeJsonRes = (obj, status = 200) =>
    new Response(JSON.stringify(obj), {
      status,
      headers: { "content-type": "application/json" }
    });

  let supportedCalls = 0;
  const verifyCalls = [];
  const settleCalls = [];
  const facilitatorSeq = [];
  let verifyHandler = async () => makeJsonRes({ isValid: true });
  let settleHandler = async () => makeJsonRes({ success: true, transaction: baseTx });

  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    if (u === "https://facilitator.payai.network/supported") {
      supportedCalls += 1;
      return makeJsonRes({
        kinds: [
          {
            x402Version: 2,
            scheme: "exact",
            network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
            extra: { feePayer: liveFeePayer }
          }
        ]
      });
    }
    if (u === "https://facilitator.payai.network/verify") {
      facilitatorSeq.push("verify");
      verifyCalls.push(JSON.parse(String(init.body || "{}")));
      return verifyHandler(init);
    }
    if (u === "https://facilitator.payai.network/settle") {
      facilitatorSeq.push("settle");
      settleCalls.push(JSON.parse(String(init.body || "{}")));
      return settleHandler(init);
    }
    if (u.startsWith("https://gamma-api.polymarket.com/markets")) {
      return makeJsonRes([
        {
          conditionId: "0xfedapr27c25",
          slug: "fed-apr-2027-c25",
          question: "Will the Fed decrease interest rates by 25 bps after the April 2027 meeting?",
          groupItemTitle: "25 bps decrease",
          outcomes: '["Yes", "No"]',
          outcomePrices: '["0.105", "0.895"]',
          bestBid: 0.1,
          bestAsk: 0.11,
          volume24hr: 185000,
          liquidity: 85000,
          endDate: "2027-04-28T04:59:00Z",
          active: true,
          closed: false
        }
      ]);
    }
    if (u.startsWith("https://gamma-api.polymarket.com/public-search")) {
      return makeJsonRes({ events: [] });
    }
    if (u.includes("series_ticker=KXFEDDECISION")) {
      return makeJsonRes({
        markets: [
          {
            ticker: "KXFEDDECISION-27APR-C25",
            event_ticker: "KXFEDDECISION-27APR",
            title: "Will the Federal Reserve Cut rates by 25bps at their April 2027 meeting?",
            yes_sub_title: "Cut 25bps",
            yes_bid_dollars: "0.1300",
            yes_ask_dollars: "0.1400",
            no_bid_dollars: "0.8600",
            no_ask_dollars: "0.8700",
            volume_fp: "450000.00",
            open_interest_fp: "110000.00",
            close_time: "2027-04-28T18:59:00Z",
            status: "active"
          }
        ]
      });
    }
    if (u.startsWith("https://api.elections.kalshi.com/")) {
      return makeJsonRes({ markets: [], events: [] });
    }
    if (u.startsWith("https://api.limitless.exchange/")) {
      return makeJsonRes([]);
    }
    throw new Error(`Unexpected fetch: ${u}`);
  };

  await withMockFetch(mockFetch, async () => {
    // 1) GET /.well-known/x402 discovery (0 KV writes, Cache-Control: public, max-age=300)
    const discRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/.well-known/x402"),
      env
    );
    assert.equal(discRes.status, 200);
    assert.equal(discRes.headers.get("cache-control"), "public, max-age=300");
    assert.equal(discRes.headers.get("access-control-allow-origin"), "*");
    assert.match(
      discRes.headers.get("access-control-expose-headers") || "",
      /PAYMENT-REQUIRED.*PAYMENT-RESPONSE.*X-PAYMENT-RESPONSE/
    );
    assert.equal(kvWrites, 0, "Discovery must perform 0 KV writes");
    assert.equal(supportedCalls, 1);
    const disc = await discRes.json();
    assert.equal(disc.x402Version, 2);
    assert.equal(disc.feePayer, liveFeePayer);
    assert.deepEqual(disc.resources, ["https://arb.monis.dpdns.org/api/x402/arbs"]);
    assert.equal(disc.endpoints.length, 1);
    assert.equal(disc.endpoints[0].method, "GET");
    assert.equal(disc.endpoints[0].price.amountAtomic, "10000");
    assert.equal(disc.endpoints[0].price.amountUsd, "0.01");
    assert.equal(disc.endpoints[0].accepts.length, 2);
    assert.equal(disc.endpoints[0].accepts[0].network, "eip155:8453");
    assert.equal(disc.endpoints[0].accepts[0].asset, USDC_BASE);
    assert.equal(disc.endpoints[0].accepts[0].payTo, PAY_BASE);
    assert.equal(disc.endpoints[0].accepts[0].extra.name, "USD Coin");
    assert.equal(disc.endpoints[0].accepts[0].extra.version, "2");
    assert.equal(
      disc.endpoints[0].accepts[1].network,
      "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp"
    );
    assert.equal(disc.endpoints[0].accepts[1].asset, USDC_SOL);
    assert.equal(disc.endpoints[0].accepts[1].payTo, PAY_SOL);
    assert.equal(disc.endpoints[0].accepts[1].extra.feePayer, liveFeePayer);

    // 2) GET /api/x402/arbs without payment header -> 402 + base64 PAYMENT-REQUIRED
    const chalRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/x402/arbs"),
      env
    );
    assert.equal(chalRes.status, 402);
    const chalHeader = chalRes.headers.get("payment-required");
    assert.ok(chalHeader, "402 response must include PAYMENT-REQUIRED header");
    const decodedHeader = JSON.parse(Buffer.from(chalHeader, "base64").toString("utf8"));
    const chalBody = await chalRes.json();
    assert.equal(chalBody.x402Version, 2);
    assert.equal(chalBody.resource.url, "https://arb.monis.dpdns.org/api/x402/arbs");
    assert.equal(chalBody.accepts.length, 2);
    assert.equal(chalBody.accepts[0].amount, "10000");
    assert.deepEqual(decodedHeader, chalBody);
    assert.equal(kvWrites, 0, "402 challenge must perform 0 KV writes");

    // 3) Malformed base64 & unsupported network -> 402
    const badB64Res = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/x402/arbs", {
        headers: { "PAYMENT-SIGNATURE": "%%%not-base64%%%" }
      }),
      env
    );
    assert.equal(badB64Res.status, 402);
    assert.equal((await badB64Res.json()).error.code, "invalid_payment_payload");

    const badNetHeader = Buffer.from(
      JSON.stringify({ x402Version: 2, network: "eip155:137", payload: {} })
    ).toString("base64");
    const badNetRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/x402/arbs", {
        headers: { "PAYMENT-SIGNATURE": badNetHeader }
      }),
      env
    );
    assert.equal(badNetRes.status, 402);
    assert.equal((await badNetRes.json()).error.code, "unsupported_network");

    // 4) Fail-closed PayAI /verify rejection & network failure -> 402, 0 KV writes
    const baseSigHeader = Buffer.from(
      JSON.stringify({
        x402Version: 2,
        accepted: { network: "eip155:8453", scheme: "exact" },
        payload: {
          signature: "0xdeadbeef",
          payer: "0x2222222222222222222222222222222222222222"
        }
      })
    ).toString("base64");

    verifyHandler = async () =>
      makeJsonRes({ isValid: false, invalidReason: "invalid_signature" });
    const verifyFailRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/x402/arbs", {
        headers: { "PAYMENT-SIGNATURE": baseSigHeader }
      }),
      env
    );
    assert.equal(verifyFailRes.status, 402);
    assert.equal((await verifyFailRes.json()).error.code, "payment_verification_failed");
    assert.equal(kvWrites, 0, "Failed verify must perform 0 KV writes");

    verifyHandler = async () => {
      throw new Error("facilitator offline");
    };
    const verifyNetRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/x402/arbs", {
        headers: { "PAYMENT-SIGNATURE": baseSigHeader }
      }),
      env
    );
    assert.equal(verifyNetRes.status, 402);
    assert.equal((await verifyNetRes.json()).error.code, "payment_verification_failed");

    // 5) PayAI verify OK + settle failure / missing tx -> 402 fail-closed, 0 KV writes
    verifyHandler = async () => makeJsonRes({ isValid: true });
    settleHandler = async () =>
      makeJsonRes({ success: false, errorReason: "insufficient_funds" });
    const settleFailRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/x402/arbs", {
        headers: { "PAYMENT-SIGNATURE": baseSigHeader }
      }),
      env
    );
    assert.equal(settleFailRes.status, 402);
    assert.equal((await settleFailRes.json()).error.code, "payment_settlement_failed");

    settleHandler = async () => makeJsonRes({ success: true });
    const missingTxRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/x402/arbs", {
        headers: { "PAYMENT-SIGNATURE": baseSigHeader }
      }),
      env
    );
    assert.equal(missingTxRes.status, 402);
    assert.equal((await missingTxRes.json()).error.code, "payment_settlement_failed");
    assert.equal(kvWrites, 0, "Failed settle must perform 0 KV writes");

    // 6) Valid Base v2 settlement -> 200 + Pro arb rows + PAYMENT-RESPONSE
    settleHandler = async () =>
      makeJsonRes({
        success: true,
        transaction: baseTx.toUpperCase(),
        payer: "0x2222222222222222222222222222222222222222"
      });
    const baseOkRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/x402/arbs", {
        headers: { "PAYMENT-SIGNATURE": baseSigHeader }
      }),
      env
    );
    assert.equal(baseOkRes.status, 200);
    const baseReceiptHdr = baseOkRes.headers.get("payment-response");
    assert.ok(baseReceiptHdr, "200 response must include PAYMENT-RESPONSE header");
    const baseReceipt = JSON.parse(Buffer.from(baseReceiptHdr, "base64").toString("utf8"));
    assert.equal(baseReceipt.success, true);
    assert.equal(baseReceipt.x402Version, 2);
    assert.equal(baseReceipt.network, "eip155:8453");
    assert.equal(baseReceipt.transaction, baseTx);
    assert.equal(baseReceipt.amount, "10000");
    assert.equal(baseReceipt.asset, USDC_BASE);
    assert.equal(baseReceipt.payTo, PAY_BASE);

    const baseBody = await baseOkRes.json();
    assert.equal(baseBody.ok, true);
    assert.equal(baseBody.tier, "pro");
    assert.equal(baseBody.paymentMethod, "x402");
    assert.equal(baseBody.count, 1);
    assert.equal(baseBody.opportunities.length, 1);
    const opp = baseBody.opportunities[0];
    assert.equal(typeof opp.bestCost, "number");
    assert.equal(typeof opp.estimatedFee, "number");
    assert.equal(typeof opp.netCost, "number");
    assert.equal(typeof opp.annualizedApr, "number");
    assert.equal(typeof opp.isDivergence, "boolean");
    assert.ok(opp.kalshi.ticker.includes("KXFEDDECISION"));
    assert.equal(baseBody.payment.chain, "base");
    assert.equal(baseBody.payment.txHash, baseTx);
    assert.equal(baseBody.payment.amountAtomic, "10000");
    assert.equal(baseBody.payment.amountUsdc, 0.01);
    assert.ok(kvWrites >= 2, "Settlement must persist replay keys to KV");

    assert.deepEqual(facilitatorSeq.slice(-2), ["verify", "settle"]);
    const lastVerify = verifyCalls[verifyCalls.length - 1];
    assert.equal(lastVerify.x402Version, 2);
    assert.equal(lastVerify.paymentRequirements.amount, "10000");
    assert.equal(lastVerify.paymentRequirements.network, "eip155:8453");
    assert.equal(lastVerify.paymentRequirements.asset, USDC_BASE);
    assert.equal(lastVerify.paymentRequirements.payTo, PAY_BASE);
    assert.equal(
      lastVerify.paymentRequirements.extra.resource,
      "https://arb.monis.dpdns.org/api/x402/arbs"
    );
    assert.equal(lastVerify.paymentRequirements.maxTimeoutSeconds, 120);
    const lastSettle = settleCalls[settleCalls.length - 1];
    assert.equal(lastSettle.paymentRequirements.amount, "10000");

    // 7) Replay of exact same Base payment header -> 409 tx_already_used (no new facilitator calls)
    const verifyCountBefore = verifyCalls.length;
    const settleCountBefore = settleCalls.length;
    const replaySameRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/x402/arbs", {
        headers: { "PAYMENT-SIGNATURE": baseSigHeader }
      }),
      env
    );
    assert.equal(replaySameRes.status, 409);
    assert.equal((await replaySameRes.json()).error.code, "tx_already_used");
    assert.equal(verifyCalls.length, verifyCountBefore);
    assert.equal(settleCalls.length, settleCountBefore);

    // Replay of the same settled txHash with a different payment signature -> 409 tx_already_used
    const baseSigHeader2 = Buffer.from(
      JSON.stringify({
        x402Version: 2,
        accepted: { network: "eip155:8453", scheme: "exact" },
        payload: {
          signature: "0xfeedface",
          payer: "0x2222222222222222222222222222222222222222"
        }
      })
    ).toString("base64");
    const replayTxRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/x402/arbs", {
        headers: { "PAYMENT-SIGNATURE": baseSigHeader2 }
      }),
      env
    );
    assert.equal(replayTxRes.status, 409);
    assert.equal((await replayTxRes.json()).error.code, "tx_already_used");

    // 8) Valid Solana v1 (X-PAYMENT) settlement -> 200 + Pro arbs + PAYMENT-RESPONSE + X-PAYMENT-RESPONSE
    const solV1Header = Buffer.from(
      JSON.stringify({
        x402Version: 1,
        network: "solana",
        payload: { transaction: "base64-signed-sol-tx" }
      })
    ).toString("base64");
    settleHandler = async () =>
      makeJsonRes({
        success: true,
        transaction: solSig,
        payer: "SolPayerWallet1111111111111111111111111111"
      });
    const solOkRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/x402/arbs", {
        headers: { "X-PAYMENT": solV1Header }
      }),
      env
    );
    assert.equal(solOkRes.status, 200);
    assert.ok(solOkRes.headers.get("payment-response"));
    assert.ok(solOkRes.headers.get("x-payment-response"));
    const solReceipt = JSON.parse(
      Buffer.from(solOkRes.headers.get("payment-response"), "base64").toString("utf8")
    );
    assert.equal(solReceipt.x402Version, 1);
    assert.equal(solReceipt.network, "solana");
    assert.equal(solReceipt.transaction, solSig);
    assert.equal(solReceipt.asset, USDC_SOL);
    assert.equal(solReceipt.payTo, PAY_SOL);
    const solBody = await solOkRes.json();
    assert.equal(solBody.tier, "pro");
    assert.equal(solBody.paymentMethod, "x402");
    assert.equal(solBody.count, 1);
    assert.equal(solBody.payment.chain, "solana");
    assert.equal(solBody.payment.txHash, solSig);

    const solVerify = verifyCalls[verifyCalls.length - 1];
    assert.equal(solVerify.x402Version, 1);
    assert.equal(solVerify.paymentRequirements.maxAmountRequired, "10000");
    assert.equal(solVerify.paymentRequirements.network, "solana");
    assert.equal(solVerify.paymentRequirements.asset, USDC_SOL);
    assert.equal(solVerify.paymentRequirements.payTo, PAY_SOL);
    assert.equal(solVerify.paymentRequirements.extra.feePayer, liveFeePayer);
    const solSettle = settleCalls[settleCalls.length - 1];
    assert.equal(solSettle.x402Version, 1);
    assert.equal(solSettle.paymentRequirements.maxAmountRequired, "10000");

    // Replay of Solana payment header -> 409 tx_already_used
    const solReplayRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/x402/arbs", {
        headers: { "X-PAYMENT": solV1Header }
      }),
      env
    );
    assert.equal(solReplayRes.status, 409);
    assert.equal((await solReplayRes.json()).error.code, "tx_already_used");
  });
});

/* ------------------------------------------------------------------ */
/* 6. LIVE Read-Only Smoke Test (Real Polymarket + Kalshi Public APIs) */
/* ------------------------------------------------------------------ */

test("LIVE smoke: fetches real Polymarket + Kalshi markets and returns genuine matched spreads", async () => {
  __resetSnapshotCache();
  assert.equal(typeof worker.fetch, "function");
  assert.equal(typeof worker.scheduled, "function");

  const res = await worker.fetch(
    new Request("https://arb.monis.dpdns.org/api/spreads?limit=10"),
    { SNAPSHOT_TTL_SECONDS: "60" }
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.tier, "free");
  assert.ok(data.sources.polymarket.markets >= 50, `Expected >=50 Polymarket markets, got ${data.sources.polymarket.markets}`);
  assert.ok(data.sources.kalshi.markets >= 50, `Expected >=50 Kalshi markets, got ${data.sources.kalshi.markets}`);
  assert.ok(data.stats.matchedPairs >= 10, `Expected >=10 matched pairs, got ${data.stats.matchedPairs}`);
  assert.ok(data.opportunities.length >= 5, `Expected >=5 returned opps, got ${data.opportunities.length}`);

  for (const opp of data.opportunities) {
    assert.ok(opp.matchConfidence >= 65, `Weak confidence slipped through: ${opp.matchConfidence}`);
    assert.ok(opp.polymarket.url.startsWith("https://polymarket.com/"));
    assert.ok(opp.kalshi.url.startsWith("https://kalshi.com/"));
    assert.ok(Number.isFinite(opp.bestCost) && opp.bestCost > 0);
    assert.ok(Number.isFinite(opp.netCost) && opp.netCost >= opp.bestCost);
  }

  // Verify live MCP search_matched_markets hits cached snapshot cleanly
  const mcpRes = await worker.fetch(
    new Request("https://arb.monis.dpdns.org/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 99,
        method: "tools/call",
        params: { name: "search_matched_markets", arguments: { query: "Fed", limit: 5 } }
      })
    }),
    { SNAPSHOT_TTL_SECONDS: "60" }
  );
  assert.equal(mcpRes.status, 200);
  const mcpData = await mcpRes.json();
  assert.ok(mcpData.result.structuredContent.count >= 1, "Expected live Fed matched markets via MCP");

  console.log(
    `[LIVE SMOKE] Polymarket=${data.sources.polymarket.markets} Kalshi=${data.sources.kalshi.markets} Limitless=${data.sources.limitless.markets} | Matched=${data.stats.matchedPairs} NetArbs=${data.stats.netArbs} PureArbs=${data.stats.pureArbs} Divergences=${data.stats.divergences}`
  );
  for (const o of data.opportunities.slice(0, 6)) {
    console.log(
      `  #${o.rank} [${o.opportunityType} ${o.matchConfidence}% ${o.matchedBy}] ${o.title} | ${o.directionLabel} | cost=$${o.bestCost.toFixed(3)} fee=$${o.estimatedFee.toFixed(2)} gross=${o.grossEdgePct}% net=${o.netEdgePct}% mid=${o.midSpreadPct}% (${o.kalshi.ticker})`
    );
  }
});

test("recession matcher blocks compound and negated political-recession markets", () => {
  const kalshiRec = {
    venue: "kalshi",
    id: "KXRECSSNBER-27",
    seriesTicker: "KXRECSSNBER",
    question: "Will there be a recession in 2027?",
    subTitle: "Yes",
    eventTitle: "US Recession 2027"
  };
  const polyCompoundNeg = {
    venue: "polymarket",
    id: "0x7792",
    question:
      "Will the Democrats sweep the House and Senate and the US not enter a recession by the end of 2027?",
    subTitle: "Dem sweep; No recession",
    eventTitle: "Dem sweep and US recession by end of 2027"
  };
  const polyAvoid = {
    venue: "polymarket",
    id: "0x7793",
    question: "Will the US avoid a recession in 2027?",
    subTitle: "",
    eventTitle: ""
  };
  const polyClean = {
    venue: "polymarket",
    id: "0x7794",
    question: "Will the US enter a recession in 2027?",
    subTitle: "",
    eventTitle: "US recession in 2027?"
  };

  assert.equal(scorePairMatch(polyCompoundNeg, kalshiRec), null);
  assert.equal(scorePairMatch(polyAvoid, kalshiRec), null);
  const cleanMatch = scorePairMatch(polyClean, kalshiRec);
  assert.ok(cleanMatch);
  assert.equal(cleanMatch.matchedBy, "exact_macro_recession");
});

test("programmatic SEO landing page, robots.txt, sitemap.xml, canonical/JSON-LD, favicon.ico, and Cloudflare Analytics CSP", async () => {
  __resetSnapshotCache();
  const env = { SIGNING_SECRET: TEST_SECRET };

  // Strict escHtml check
  assert.equal(
    escHtml(`<script>alert("x" & 'y')</script>`),
    "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;"
  );

  // Root page CSP, canonical, inline SVG favicon, and SoftwareApplication JSON-LD
  const rootRes = await workerFetch(new Request("https://arb.monis.dpdns.org/"), env);
  assert.equal(rootRes.status, 200);
  const rootCsp = rootRes.headers.get("content-security-policy") || "";
  assert.match(rootCsp, /script-src[^;]*https:\/\/static\.cloudflareinsights\.com/);
  assert.match(rootCsp, /connect-src[^;]*https:\/\/cloudflareinsights\.com/);
  const rootHtml = await rootRes.text();
  assert.ok(rootHtml.includes('<link rel="canonical" href="https://arb.monis.dpdns.org/">'));
  assert.ok(rootHtml.includes('"@type": "SoftwareApplication"'));
  assert.ok(rootHtml.includes('href="data:image/svg+xml,'));

  // /favicon.ico returns 200 SVG (zero 404s)
  const favIcoRes = await workerFetch(new Request("https://arb.monis.dpdns.org/favicon.ico"), env);
  assert.equal(favIcoRes.status, 200);
  assert.match(favIcoRes.headers.get("content-type") || "", /image\/svg\+xml/);

  // /robots.txt
  const robotsRes = await workerFetch(new Request("https://arb.monis.dpdns.org/robots.txt"), env);
  assert.equal(robotsRes.status, 200);
  const robotsTxt = await robotsRes.text();
  assert.ok(robotsTxt.includes("User-agent: *"));
  assert.ok(robotsTxt.includes("Sitemap: https://arb.monis.dpdns.org/sitemap.xml"));

  // /sitemap.xml
  const sitemapRes = await workerFetch(new Request("https://arb.monis.dpdns.org/sitemap.xml"), env);
  assert.equal(sitemapRes.status, 200);
  assert.match(sitemapRes.headers.get("content-type") || "", /application\/xml/);
  const sitemapXml = await sitemapRes.text();
  assert.ok(sitemapXml.includes('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(sitemapXml.includes("<loc>https://arb.monis.dpdns.org/</loc>"));
  assert.ok(sitemapXml.includes("<loc>https://arb.monis.dpdns.org/polymarket-vs-kalshi-arbitrage</loc>"));
  assert.ok(sitemapXml.includes("<loc>https://arb.monis.dpdns.org/llms.txt</loc>"));

  // /polymarket-vs-kalshi-arbitrage with mocked live spreads + XSS injection attempt
  await withMockFetch(async (url) => {
    const u = String(url);
    if (u.startsWith("https://gamma-api.polymarket.com/markets")) {
      return new Response(JSON.stringify([{
        conditionId: "0xfedseo27",
        slug: "fed-apr-2027-seo-cut",
        question: "Will the Fed decrease interest rates by 25 bps after the April 2027 meeting?",
        groupItemTitle: "25 bps decrease",
        outcomes: '["Yes", "No"]',
        outcomePrices: '["0.10", "0.90"]',
        bestBid: 0.09,
        bestAsk: 0.10,
        volume24hr: 210000,
        liquidity: 95000,
        endDate: "2027-04-28T04:59:00Z",
        active: true,
        closed: false
      }]));
    }
    if (u.startsWith("https://gamma-api.polymarket.com/public-search")) {
      return new Response(JSON.stringify({ events: [] }));
    }
    if (u.includes("series_ticker=KXFEDDECISION")) {
      return new Response(JSON.stringify({
        markets: [{
          ticker: "KXFEDDECISION-27APR-C25",
          event_ticker: "KXFEDDECISION-27APR",
          title: "Will the Federal Reserve Cut rates by 25bps at their April 2027 meeting?",
          yes_sub_title: "Cut 25bps",
          yes_bid_dollars: "0.1300",
          yes_ask_dollars: "0.1400",
          no_bid_dollars: "0.8600",
          no_ask_dollars: "0.8700",
          volume_fp: "450000.00",
          open_interest_fp: "110000.00",
          close_time: "2027-04-28T18:59:00Z",
          status: "active"
        }]
      }));
    }
    if (u.startsWith("https://api.elections.kalshi.com/")) {
      return new Response(JSON.stringify({ markets: [], events: [] }));
    }
    if (u.startsWith("https://api.limitless.exchange/")) {
      return new Response(JSON.stringify([]));
    }
    return new Response(JSON.stringify({ markets: [], events: [] }));
  }, async () => {
    const seoRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/polymarket-vs-kalshi-arbitrage"),
      env
    );
    assert.equal(seoRes.status, 200);
    assert.match(seoRes.headers.get("content-type") || "", /text\/html/);
    const seoCsp = seoRes.headers.get("content-security-policy") || "";
    assert.match(seoCsp, /script-src[^;]*https:\/\/static\.cloudflareinsights\.com/);
    assert.match(seoCsp, /connect-src[^;]*https:\/\/cloudflareinsights\.com/);
    const seoHtml = await seoRes.text();
    assert.ok(seoHtml.includes("<title>Polymarket vs Kalshi Arbitrage Scanner"));
    assert.ok(seoHtml.includes('<meta name="description"'));
    assert.ok(seoHtml.includes('<link rel="canonical" href="https://arb.monis.dpdns.org/polymarket-vs-kalshi-arbitrage">'));
    assert.ok(seoHtml.includes('property="og:title"'));
    assert.ok(seoHtml.includes('"@type":"WebApplication"'));
    assert.ok(seoHtml.includes("https://sharp.monis.dpdns.org/?slug=fed-apr-2027-seo-cut&amp;src=crossarb-seo"));
    assert.ok(seoHtml.includes("Trade Poly Leg on Sharp CLOB V2"));
    assert.ok(seoHtml.includes("npx @moni73/sharp-poly-cli"));
    assert.ok(seoHtml.includes("https://adityawirawan002.github.io/sharp-poly-cli/"));
    assert.ok(seoHtml.includes("KXFEDDECISION-27APR-C25"));
  });

  const getRes = await workerFetch(new Request("https://arb.monis.dpdns.org/a94e7c3f8b214d609e5f1a3c7d82b4e6.txt"), env);
  assert.equal(getRes.status, 200);
  assert.equal(getRes.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(await getRes.text(), "a94e7c3f8b214d609e5f1a3c7d82b4e6");

  const headRes = await workerFetch(new Request("https://arb.monis.dpdns.org/a94e7c3f8b214d609e5f1a3c7d82b4e6.txt", { method: "HEAD" }), env);
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal((await headRes.text()).length, 0);
});

test("Programmatic SEO /compare/<slug> 10 verticals, sitemap (>=13 URLs), 404 noindex & XSS escaping", async () => {
  const env = { SIGNING_SECRET: TEST_SECRET, PUBLIC_BASE_URL: "https://arb.monis.dpdns.org" };
  const expectedSlugs = [
    "politics",
    "elections",
    "crypto",
    "bitcoin",
    "economics",
    "fed-rates",
    "tech-ai",
    "geopolitics",
    "finance",
    "sports"
  ];

  // /sitemap.xml includes >= 13 URLs and all 10 /compare/<slug> pages
  const smRes = await workerFetch(new Request("https://arb.monis.dpdns.org/sitemap.xml"), env);
  assert.equal(smRes.status, 200);
  const smXml = await smRes.text();
  const locs = [...smXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.length >= 13, `Expected >=13 sitemap URLs, got ${locs.length}`);
  for (const slug of expectedSlugs) {
    assert.ok(
      locs.includes(`https://arb.monis.dpdns.org/compare/${slug}`),
      `Missing /compare/${slug} in sitemap.xml`
    );
  }

  await withMockFetch(async (url) => {
    const u = String(url);
    if (u.startsWith("https://gamma-api.polymarket.com/markets")) {
      return new Response(JSON.stringify([{
        conditionId: "0xbtcseo27",
        slug: "btc-150k-2027",
        question: "Will Bitcoin reach $150,000 before June 2027?",
        groupItemTitle: "Bitcoin $150k",
        outcomes: '["Yes", "No"]',
        outcomePrices: '["0.40", "0.60"]',
        bestBid: 0.39,
        bestAsk: 0.40,
        volume24hr: 310000,
        liquidity: 120000,
        endDate: "2027-06-01T00:00:00Z",
        active: true,
        closed: false
      }]));
    }
    if (u.includes("series_ticker=KXBTC")) {
      return new Response(JSON.stringify({
        markets: [{
          ticker: "KXBTC-27JUN-150K",
          event_ticker: "KXBTC-27JUN",
          title: "Will Bitcoin reach $150,000 before June 2027?",
          yes_sub_title: "$150,000",
          yes_bid_dollars: "0.4300",
          yes_ask_dollars: "0.4400",
          no_bid_dollars: "0.5600",
          no_ask_dollars: "0.5700",
          volume_fp: "500000.00",
          open_interest_fp: "95000.00",
          close_time: "2027-06-01T00:00:00Z",
          status: "active"
        }]
      }));
    }
    return new Response(JSON.stringify({ markets: [], events: [] }));
  }, async () => {
    for (const slug of expectedSlugs) {
      const res = await workerFetch(new Request(`https://arb.monis.dpdns.org/compare/${slug}`), env);
      assert.equal(res.status, 200, `Expected 200 for /compare/${slug}`);
      assert.match(res.headers.get("content-type") || "", /text\/html/);
      const csp = res.headers.get("content-security-policy") || "";
      assert.match(csp, /script-src[^;]*https:\/\/static\.cloudflareinsights\.com/);
      const html = await res.text();
      assert.ok(html.includes(`<link rel="canonical" href="https://arb.monis.dpdns.org/compare/${slug}">`));
      assert.ok(html.includes('"@type":"WebPage"'), `${slug} missing WebPage JSON-LD`);
      assert.ok(html.includes('"@type":"FAQPage"'), `${slug} missing FAQPage JSON-LD`);
      assert.ok(html.includes('href="data:image/svg+xml,'), `${slug} missing inline SVG favicon`);
      assert.ok(html.includes("https://sharp.monis.dpdns.org/copy-whales"), `${slug} missing Sharp CLOB V2 CTA`);
      assert.ok(html.includes("https://sharp.monis.dpdns.org/perps"), `${slug} missing Polymarket Perps CTA`);
      assert.ok(html.includes("https://route.monis.dpdns.org/bridge/base-to-polygon"), `${slug} missing Bridge USDC CTA`);
      assert.ok(html.includes('href="/polymarket-vs-kalshi-arbitrage"'), `${slug} missing hub link`);
      for (const other of expectedSlugs) {
        assert.ok(html.includes(`href="/compare/${other}"`), `${slug} missing cross-link to /compare/${other}`);
      }
    }

    // HEAD request on valid vertical
    const headRes = await workerFetch(
      new Request("https://arb.monis.dpdns.org/compare/crypto", { method: "HEAD" }),
      env
    );
    assert.equal(headRes.status, 200);
    assert.equal((await headRes.text()).length, 0);
  });

  // Unknown slug -> 404 HTML with noindex and strict XSS escaping
  const xssSlug = encodeURIComponent(`<script>alert("xss")</script>`);
  const badRes = await workerFetch(new Request(`https://arb.monis.dpdns.org/compare/${xssSlug}`), env);
  assert.equal(badRes.status, 404);
  assert.match(badRes.headers.get("content-type") || "", /text\/html/);
  const badHtml = await badRes.text();
  assert.ok(badHtml.includes('<meta name="robots" content="noindex, nofollow">'));
  assert.ok(!badHtml.includes('<script>alert("xss")</script>'), "Raw XSS script tag leaked into 404 HTML");
  assert.ok(badHtml.includes("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;"));
});

test("Dynamic 1200x630 SVG OpenGraph cards (/og/default.svg & /og/compare/<slug>.svg) and OG/Twitter meta wiring", async () => {
  const env = { PUBLIC_BASE_URL: "https://arb.monis.dpdns.org" };

  // Default OG SVG GET + HEAD + 405
  const defRes = await workerFetch(new Request("https://arb.monis.dpdns.org/og/default.svg"), env);
  assert.equal(defRes.status, 200);
  assert.equal(defRes.headers.get("content-type"), "image/svg+xml; charset=utf-8");
  assert.equal(defRes.headers.get("cache-control"), "public, max-age=300");
  assert.equal(defRes.headers.get("content-security-policy"), "default-src 'none'");
  const defSvg = await defRes.text();
  assert.ok(defSvg.includes('width="1200" height="630" viewBox="0 0 1200 630"'));
  assert.ok(defSvg.includes("CrossArb"));

  const defHead = await workerFetch(new Request("https://arb.monis.dpdns.org/og/default.svg", { method: "HEAD" }), env);
  assert.equal(defHead.status, 200);
  assert.equal(defHead.headers.get("content-type"), "image/svg+xml; charset=utf-8");
  assert.equal(defHead.headers.get("content-security-policy"), "default-src 'none'");
  assert.equal((await defHead.text()).length, 0);

  const defPost = await workerFetch(new Request("https://arb.monis.dpdns.org/og/default.svg", { method: "POST" }), env);
  assert.equal(defPost.status, 405);

  // All 10 /og/compare/<slug>.svg routes
  const slugs = [
    "politics",
    "elections",
    "crypto",
    "bitcoin",
    "economics",
    "fed-rates",
    "tech-ai",
    "geopolitics",
    "finance",
    "sports"
  ];
  for (const slug of slugs) {
    const res = await workerFetch(new Request(`https://arb.monis.dpdns.org/og/compare/${slug}.svg`), env);
    assert.equal(res.status, 200, `${slug} OG status`);
    assert.equal(res.headers.get("content-type"), "image/svg+xml; charset=utf-8");
    assert.equal(res.headers.get("cache-control"), "public, max-age=300");
    assert.equal(res.headers.get("content-security-policy"), "default-src 'none'");
    const svg = await res.text();
    assert.ok(svg.includes('width="1200" height="630" viewBox="0 0 1200 630"'));
    assert.ok(svg.includes(`arb.monis.dpdns.org/compare/${slug}`));
  }

  const cmpHead = await workerFetch(
    new Request("https://arb.monis.dpdns.org/og/compare/crypto.svg", { method: "HEAD" }),
    env
  );
  assert.equal(cmpHead.status, 200);
  assert.equal(cmpHead.headers.get("content-type"), "image/svg+xml; charset=utf-8");
  assert.equal((await cmpHead.text()).length, 0);

  // Strict XSS escaping on arbitrary slug
  const xss = encodeURIComponent(`<script>alert("xss")</script>`);
  const xssRes = await workerFetch(new Request(`https://arb.monis.dpdns.org/og/compare/${xss}.svg`), env);
  assert.equal(xssRes.status, 200);
  assert.equal(xssRes.headers.get("content-security-policy"), "default-src 'none'");
  const xssSvg = await xssRes.text();
  assert.ok(!xssSvg.includes("<script>"), "Raw <script> leaked into compare OG SVG");
  assert.ok(xssSvg.includes("&lt;script&gt;"));

  // Meta tag wiring on /, /polymarket-vs-kalshi-arbitrage, and all 10 /compare/<slug>
  const homeHtml = await (await workerFetch(new Request("https://arb.monis.dpdns.org/"), env)).text();
  assert.ok(homeHtml.includes('<meta property="og:image" content="https://arb.monis.dpdns.org/og/default.svg">'));
  assert.ok(homeHtml.includes('<meta property="og:image:width" content="1200">'));
  assert.ok(homeHtml.includes('<meta property="og:image:height" content="630">'));
  assert.ok(homeHtml.includes('<meta name="twitter:card" content="summary_large_image">'));
  assert.ok(homeHtml.includes('<meta name="twitter:image" content="https://arb.monis.dpdns.org/og/default.svg">'));

  const hubHtml = await (
    await workerFetch(new Request("https://arb.monis.dpdns.org/polymarket-vs-kalshi-arbitrage"), env)
  ).text();
  assert.ok(hubHtml.includes('<meta property="og:image" content="https://arb.monis.dpdns.org/og/default.svg">'));
  assert.ok(hubHtml.includes('<meta property="og:image:width" content="1200">'));
  assert.ok(hubHtml.includes('<meta property="og:image:height" content="630">'));
  assert.ok(hubHtml.includes('<meta name="twitter:card" content="summary_large_image">'));
  assert.ok(hubHtml.includes('<meta name="twitter:image" content="https://arb.monis.dpdns.org/og/default.svg">'));

  for (const slug of slugs) {
    const pageHtml = await (await workerFetch(new Request(`https://arb.monis.dpdns.org/compare/${slug}`), env)).text();
    const expectedImg = `https://arb.monis.dpdns.org/og/compare/${slug}.svg`;
    assert.ok(pageHtml.includes(`<meta property="og:image" content="${expectedImg}">`), `${slug} missing og:image`);
    assert.ok(pageHtml.includes('<meta property="og:image:width" content="1200">'), `${slug} missing og:image:width`);
    assert.ok(pageHtml.includes('<meta property="og:image:height" content="630">'), `${slug} missing og:image:height`);
    assert.ok(pageHtml.includes('<meta name="twitter:card" content="summary_large_image">'), `${slug} missing twitter:card`);
    assert.ok(pageHtml.includes(`<meta name="twitter:image" content="${expectedImg}">`), `${slug} missing twitter:image`);
  }
});

test("POST / JSON-RPC routes to MCP, GET/HEAD /mcp return discovery 200, while non-JSON POST / and PUT /mcp stay 405", async () => {
  const env = { SIGNING_SECRET: TEST_SECRET };
  const initRes = await workerFetch(
    new Request("https://arb.monis.dpdns.org/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })
    }),
    env
  );
  assert.equal(initRes.status, 200);
  const initBody = await initRes.json();
  assert.equal(initBody.jsonrpc, "2.0");
  assert.equal(initBody.id, 1);
  assert.ok(initBody.result?.protocolVersion);

  const listRes = await workerFetch(
    new Request("https://arb.monis.dpdns.org/", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" })
    }),
    env
  );
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.ok(Array.isArray(listBody.result?.tools) && listBody.result.tools.length > 0);

  const nonJsonPost = await workerFetch(
    new Request("https://arb.monis.dpdns.org/", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "a=1"
    }),
    env
  );
  assert.equal(nonJsonPost.status, 405);

  const headMcp = await workerFetch(new Request("https://arb.monis.dpdns.org/mcp", { method: "HEAD" }), env);
  assert.equal(headMcp.status, 200);
  assert.equal(headMcp.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(headMcp.headers.get("access-control-allow-origin"), "*");
  assert.equal(await headMcp.text(), "");

  const getMcp = await workerFetch(new Request("https://arb.monis.dpdns.org/mcp", { method: "GET" }), env);
  assert.equal(getMcp.status, 200);
  assert.equal(getMcp.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(getMcp.headers.get("access-control-allow-origin"), "*");
  const mcpMeta = await getMcp.json();
  assert.equal(mcpMeta.ok, true);
  assert.equal(mcpMeta.protocol, "mcp-jsonrpc-2.0");
  assert.equal(mcpMeta.endpoint, "https://arb.monis.dpdns.org/mcp");
  assert.equal(mcpMeta.method, "POST");
  assert.equal(mcpMeta.serverInfo?.name, "crossarb");
  assert.equal(mcpMeta.toolsCount, 3);
  assert.equal(mcpMeta.tools?.length, 3);

  const putMcp = await workerFetch(new Request("https://arb.monis.dpdns.org/mcp", { method: "PUT" }), env);
  assert.equal(putMcp.status, 405);
});

test("RSS 2.0 (/feed.xml) and JSON Feed 1.1 (/feed.json): headers, strict XML escaping, 25-item cap, fallback, and HTML <link rel=alternate>", async () => {
  // 1. Strict XML entity escaping for all 5 XML entities + control characters
  assert.equal(
    escapeXml(`A & B <tag> "quoted" 'single'\u0007`),
    "A &amp; B &lt;tag&gt; &quot;quoted&quot; &apos;single&apos;"
  );

  // 2. Populated snapshot (>25 items capped to 25, strict XML escaping, /compare/<slug> + Sharp CLOB V2 mention)
  const syntheticOpps = Array.from({ length: 30 }, (_, i) => ({
    id: `opp-${i}`,
    title:
      i === 0
        ? `Will Fed cut <rates> & "hold" '2026'?`
        : i === 1
          ? `Will snowfall exceed 10 inches in Denver?`
          : `Election Market #${i}`,
    category: i === 0 ? "macro" : "other",
    directionLabel: "Buy Kalshi YES + Poly NO",
    isNetArb: i < 5,
    isPureArb: i < 10,
    isDivergence: i >= 10,
    bestCost: 0.962,
    estimatedFee: 0.02,
    grossEdgePct: 3.95,
    netEdgePct: 1.87,
    midSpreadPct: 4.1,
    matchConfidence: 0.95,
    polymarket: {
      id: `poly-${i}`,
      slug: i === 0 ? "fed-rate-cut-2026" : `market-${i}`,
      yesMid: 0.54
    },
    kalshi: {
      ticker: i === 0 ? "KXFED-26" : `KXOTHER-${i}`,
      yesMid: 0.50
    }
  }));
  const syntheticSnapshot = {
    fetchedAt: "2026-12-25T20:00:00.000Z",
    opportunities: syntheticOpps
  };

  const xml = renderCrossArbRssXml(syntheticSnapshot, "https://arb.monis.dpdns.org");
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(xml.includes('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">'));
  assert.ok(
    xml.includes('<atom:link href="https://arb.monis.dpdns.org/feed.xml" rel="self" type="application/rss+xml"/>')
  );
  const itemMatches = xml.match(/<item>/g) || [];
  assert.equal(itemMatches.length, 25, "RSS feed must cap at 25 items");
  assert.ok(xml.includes("Will Fed cut &lt;rates&gt; &amp; &quot;hold&quot; &apos;2026&apos;?"));
  assert.ok(!xml.includes("<rates>"), "Raw unescaped XML tag leaked into RSS");
  assert.ok(xml.includes("https://arb.monis.dpdns.org/compare/fed-rates"));
  assert.ok(xml.includes("https://arb.monis.dpdns.org/polymarket-vs-kalshi-arbitrage"));
  assert.ok(xml.includes("https://sharp.monis.dpdns.org/"));

  const feedJson = renderCrossArbJsonFeed(syntheticSnapshot, "https://arb.monis.dpdns.org");
  assert.equal(feedJson.version, "https://jsonfeed.org/version/1.1");
  assert.equal(feedJson.feed_url, "https://arb.monis.dpdns.org/feed.json");
  assert.equal(feedJson.home_page_url, "https://arb.monis.dpdns.org/");
  assert.equal(feedJson.items.length, 25, "JSON Feed must cap at 25 items");
  assert.ok(feedJson.items[0].content_text.includes("https://sharp.monis.dpdns.org/"));
  assert.equal(feedJson.items[0].url, "https://arb.monis.dpdns.org/compare/fed-rates");

  // 3. HTTP GET, HEAD, 405, and graceful upstream failure fallback (never 500)
  const env = { SIGNING_SECRET: TEST_SECRET };
  const origFetch = globalThis.fetch;
  __resetSnapshotCache();
  globalThis.fetch = async () => {
    throw new Error("Simulated upstream outage");
  };
  try {
    const rssRes = await workerFetch(new Request("https://arb.monis.dpdns.org/feed.xml"), env);
    assert.equal(rssRes.status, 200);
    assert.equal(rssRes.headers.get("content-type"), "application/rss+xml; charset=utf-8");
    assert.equal(rssRes.headers.get("access-control-allow-origin"), "*");
    assert.equal(rssRes.headers.get("cache-control"), "public, max-age=120, s-maxage=120");
    const rssBody = await rssRes.text();
    assert.equal((rssBody.match(/<item>/g) || []).length, 1, "Fallback RSS must still include 1 item");
    assert.ok(rssBody.includes("https://arb.monis.dpdns.org/polymarket-vs-kalshi-arbitrage"));
    assert.ok(rssBody.includes("https://sharp.monis.dpdns.org/"));

    const headRss = await workerFetch(new Request("https://arb.monis.dpdns.org/feed.xml", { method: "HEAD" }), env);
    assert.equal(headRss.status, 200);
    assert.equal(headRss.headers.get("content-type"), "application/rss+xml; charset=utf-8");
    assert.equal(headRss.headers.get("access-control-allow-origin"), "*");
    assert.equal(headRss.headers.get("cache-control"), "public, max-age=120, s-maxage=120");
    assert.equal(await headRss.text(), "");

    const jsonRes = await workerFetch(new Request("https://arb.monis.dpdns.org/feed.json"), env);
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.headers.get("content-type"), "application/feed+json; charset=utf-8");
    assert.equal(jsonRes.headers.get("access-control-allow-origin"), "*");
    assert.equal(jsonRes.headers.get("cache-control"), "public, max-age=120, s-maxage=120");
    const jsonBody = await jsonRes.json();
    assert.equal(jsonBody.version, "https://jsonfeed.org/version/1.1");
    assert.equal(jsonBody.items.length, 1, "Fallback JSON Feed must still include 1 item");
    assert.ok(jsonBody.items[0].content_text.includes("https://sharp.monis.dpdns.org/"));

    const headJson = await workerFetch(new Request("https://arb.monis.dpdns.org/feed.json", { method: "HEAD" }), env);
    assert.equal(headJson.status, 200);
    assert.equal(headJson.headers.get("content-type"), "application/feed+json; charset=utf-8");
    assert.equal(headJson.headers.get("access-control-allow-origin"), "*");
    assert.equal(headJson.headers.get("cache-control"), "public, max-age=120, s-maxage=120");
    assert.equal(await headJson.text(), "");

    const postRss = await workerFetch(new Request("https://arb.monis.dpdns.org/feed.xml", { method: "POST" }), env);
    assert.equal(postRss.status, 405);
    const postJson = await workerFetch(new Request("https://arb.monis.dpdns.org/feed.json", { method: "POST" }), env);
    assert.equal(postJson.status, 405);

    // 4. HTML <link rel="alternate"> discovery tags on /, /polymarket-vs-kalshi-arbitrage, and /compare/<slug>
    for (const route of ["/", "/polymarket-vs-kalshi-arbitrage", "/compare/fed-rates", "/compare/crypto"]) {
      const html = await (await workerFetch(new Request(`https://arb.monis.dpdns.org${route}`), env)).text();
      assert.ok(
        html.includes('rel="alternate" type="application/rss+xml"') &&
          html.includes('href="https://arb.monis.dpdns.org/feed.xml"'),
        `${route} missing RSS alternate link`
      );
      assert.ok(
        html.includes('rel="alternate" type="application/feed+json"') &&
          html.includes('href="https://arb.monis.dpdns.org/feed.json"'),
        `${route} missing JSON Feed alternate link`
      );
    }
  } finally {
    globalThis.fetch = origFetch;
    __resetSnapshotCache();
  }
});

test("Wave 43B MCP actionable deep-links on get_cross_venue_arbs and search_matched_markets", async () => {
  const poly = makePolyMarket({
    id: "pm-43b",
    slug: "fed-rate-cut-july-2027",
    question: "Will the Fed cut rates in July 2027?",
    yesAsk: 0.44,
    noAsk: 0.56
  });
  const kalshi = makeKalshiMarket({
    id: "KXFED-27JUL-CUT",
    question: "Will the Fed cut rates in July 2027?",
    yesAsk: 0.41,
    noAsk: 0.59
  });
  const opp = computeOpportunity(poly, kalshi, { matchConfidence: 95, matchedBy: "fed_exact", reason: "test" });
  const matched = opp ? [opp] : [];
  assert.ok(matched.length >= 1);

  const mockKv = createMockKv();
  await mockKv.put(
    "snapshot:latest:v1",
    JSON.stringify({
      fetchedAt: new Date().toISOString(),
      degraded: false,
      stats: {
        polymarketMarkets: 1,
        kalshiMarkets: 1,
        limitlessMarkets: 0,
        matchedPairs: matched.length,
        pureArbs: 0,
        netArbs: 0,
        divergences: matched.length,
        bestGrossEdgePct: 0,
        bestNetEdgePct: 0,
        maxMidSpreadPct: 3
      },
      sources: { polymarket: { ok: true, markets: 1 }, kalshi: { ok: true, markets: 1 }, limitless: { ok: false, markets: 0 } },
      opportunities: matched
    })
  );

  __resetSnapshotCache();
  const env = { SIGNING_SECRET: TEST_SECRET, CROSSARB_KV: mockKv };
  const callMcp = async (id, name, args) => {
    const res = await workerFetch(
      new Request("https://arb.monis.dpdns.org/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } })
      }),
      env
    );
    assert.equal(res.status, 200);
    return (await res.json()).result.structuredContent;
  };

  try {
    const arbs = await callMcp(431, "get_cross_venue_arbs", { limit: 5 });
    assert.equal(arbs.scannerUrl, "https://arb.monis.dpdns.org/");
    assert.equal(arbs.polymarketTerminalUrl, "https://sharp.monis.dpdns.org/");
    assert.equal(
      arbs.opportunities[0].tradePolymarketUrl,
      "https://sharp.monis.dpdns.org/?slug=fed-rate-cut-july-2027"
    );

    const searched = await callMcp(432, "search_matched_markets", { query: "July" });
    assert.equal(searched.scannerUrl, "https://arb.monis.dpdns.org/");
    assert.equal(searched.polymarketTerminalUrl, "https://sharp.monis.dpdns.org/");
    assert.equal(
      searched.opportunities[0].tradePolymarketUrl,
      "https://sharp.monis.dpdns.org/?slug=fed-rate-cut-july-2027"
    );
  } finally {
    __resetSnapshotCache();
  }
});

test("GET/HEAD /health and /.well-known/glama.json return 200 with CORS parity", async () => {
  const env = { SIGNING_SECRET: TEST_SECRET };

  const getHealth = await workerFetch(new Request("https://arb.monis.dpdns.org/health"), env);
  assert.equal(getHealth.status, 200);
  assert.equal(getHealth.headers.get("access-control-allow-origin"), "*");
  const healthBody = await getHealth.json();
  assert.equal(healthBody.ok, true);
  assert.equal(healthBody.service, "crossarb");

  const headHealth = await workerFetch(new Request("https://arb.monis.dpdns.org/health", { method: "HEAD" }), env);
  assert.equal(headHealth.status, 200);
  assert.equal(headHealth.headers.get("access-control-allow-origin"), "*");
  assert.equal(await headHealth.text(), "");

  const getGlama = await workerFetch(new Request("https://arb.monis.dpdns.org/.well-known/glama.json"), env);
  assert.equal(getGlama.status, 200);
  assert.equal(getGlama.headers.get("access-control-allow-origin"), "*");
  const glamaBody = await getGlama.json();
  assert.deepEqual(glamaBody.maintainers, ["adityawirawan002"]);

  const headGlama = await workerFetch(new Request("https://arb.monis.dpdns.org/.well-known/glama.json", { method: "HEAD" }), env);
  assert.equal(headGlama.status, 200);
  assert.equal(headGlama.headers.get("access-control-allow-origin"), "*");
  assert.equal(await headGlama.text(), "");
});

test("optimized matchMarkets preserves exact semantics under CPU budget and getSnapshot serves warm KV cache without upstream fetch", async () => {
  const poly = [];
  const kalshi = [];
  const candidates = ["JD Vance", "Gavin Newsom", "Pete Buttigieg", "Marco Rubio", "Josh Shapiro", "Gretchen Whitmer"];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    poly.push({
      venue: "polymarket", id: `p-elec-${i}`, question: `Will ${c} win the 2028 US Presidential Election?`,
      subTitle: c, eventTitle: "2028 Election", category: "politics",
      yesBid: 0.14, yesAsk: 0.16, noBid: 0.84, noAsk: 0.86, yesMid: 0.15,
      volumeUsd: 500000, liquidityUsd: 50000, endTs: 1856908800, url: "https://polymarket.com"
    });
    kalshi.push({
      venue: "kalshi", id: `KXPRESPERSON-28-C${i}`, seriesTicker: "KXPRESPERSON",
      question: `Will ${c} win the 2028 US Presidential Election?`, subTitle: c, eventTitle: "2028 Election",
      category: "politics", yesBid: 0.11, yesAsk: 0.13, noBid: 0.87, noAsk: 0.89, yesMid: 0.12,
      volumeUsd: 400000, liquidityUsd: 40000, endTs: 1856908800, url: "https://kalshi.com"
    });
  }
  for (let i = 0; i < 200; i++) {
    poly.push({
      venue: "polymarket", id: `p-gen-${i}`,
      question: `Will SpaceX Starship launch Flight${i % 40} before December 2027?`,
      subTitle: `Flight${i % 40}`, eventTitle: "Space", category: "other",
      yesBid: 0.4, yesAsk: 0.42, noBid: 0.58, noAsk: 0.6, yesMid: 0.41,
      volumeUsd: 50000, liquidityUsd: 5000, endTs: 1829000000, url: "https://polymarket.com"
    });
  }
  for (let i = 0; i < 600; i++) {
    kalshi.push({
      venue: "kalshi", id: `k-gen-${i}`,
      question: `Will SpaceX Starship launch Flight${i % 80} by December 2027?`,
      subTitle: `Flight${i % 80}`, eventTitle: "Space", category: "other",
      yesBid: 0.45, yesAsk: 0.47, noBid: 0.53, noAsk: 0.55, yesMid: 0.46,
      volumeUsd: 45000, liquidityUsd: 4500, endTs: 1829000000, url: "https://kalshi.com"
    });
  }

  const t0 = performance.now();
  const matched = matchMarkets(poly, kalshi, 1798200000);
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 150, `matchMarkets took ${elapsedMs.toFixed(2)}ms (expected <150ms)`);
  const electionMatches = matched.filter((m) => m.matchedBy === "exact_election_candidate");
  assert.equal(electionMatches.length, candidates.length);
  const generalMatches = matched.filter((m) => m.matchedBy === "entity_date_overlap");
  assert.ok(generalMatches.length >= 40, `Expected >=40 general matches, got ${generalMatches.length}`);

  // Verify cold isolate serves warm CROSSARB_KV snapshot with zero upstream HTTP fetches
  const kvMap = new Map();
  const mockKv = {
    async get(k) { return kvMap.get(k) ?? null; },
    async put(k, v) { kvMap.set(k, String(v)); },
    async delete(k) { kvMap.delete(k); },
    async list() { return { keys: [], list_complete: true }; }
  };
  kvMap.set("snapshot:latest:v1", JSON.stringify({
    fetchedAt: new Date().toISOString(),
    elapsedMs: 12,
    stats: {
      generatedAt: new Date().toISOString(),
      polymarketMarkets: 10,
      kalshiMarkets: 10,
      limitlessMarkets: 0,
      matchedPairs: 1,
      pureArbs: 1,
      netArbs: 1,
      divergences: 0,
      bestGrossEdgePct: 2.1,
      bestNetEdgePct: 1.1,
      maxMidSpreadPct: 2.5
    },
    sources: { polymarket: { ok: true, markets: 10 }, kalshi: { ok: true, markets: 10 }, limitless: { ok: false, markets: 0 } },
    opportunities: [electionMatches[0]]
  }));

  const origFetch = globalThis.fetch;
  let upstreamCalls = 0;
  __resetSnapshotCache();
  globalThis.fetch = async () => {
    upstreamCalls += 1;
    throw new Error("Should not hit upstream when KV snapshot is warm");
  };
  try {
    const res = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/spreads"),
      { SIGNING_SECRET: TEST_SECRET, CROSSARB_KV: mockKv }
    );
    assert.equal(res.status, 200);
    assert.equal(upstreamCalls, 0, "Warm KV snapshot must serve with 0 upstream fetches");
    const body = await res.json();
    assert.equal(body.opportunities.length, 1);

    // Also verify a 120s-old cron KV snapshot (within 4m cron window, > 45s mem TTL)
    // does NOT schedule ctx.waitUntil(refreshSnapshotInFlight) on HTTP requests.
    const agedSnap = JSON.parse(kvMap.get("snapshot:latest:v1"));
    agedSnap.fetchedAt = new Date(Date.now() - 120_000).toISOString();
    kvMap.set("snapshot:latest:v1", JSON.stringify(agedSnap));
    __resetSnapshotCache();
    let waitUntilCalls = 0;
    const res2 = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/spreads"),
      { SIGNING_SECRET: TEST_SECRET, CROSSARB_KV: mockKv },
      { waitUntil() { waitUntilCalls += 1; } }
    );
    assert.equal(res2.status, 200);
    assert.equal(waitUntilCalls, 0, "KV snapshot within 4m cron window must not trigger HTTP background refresh");
    assert.equal(upstreamCalls, 0, "KV snapshot within 4m cron window must trigger 0 upstream fetches");
  } finally {
    globalThis.fetch = origFetch;
    __resetSnapshotCache();
  }
});
