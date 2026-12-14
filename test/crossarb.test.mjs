import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import worker, {
  fetch as workerFetch,
  scheduled as workerScheduled,
  signKey,
  verifyKey,
  kalshiTakerFee,
  computeOpportunity,
  scorePairMatch,
  normalizePersonName,
  __resetMemoryStore,
  __resetSnapshotCache
} from "../dist/worker.mjs";
import {
  parseCliArgs,
  formatHelp,
  startStdioBridge,
  runCli
} from "../bin/crossarb-mcp.mjs";

const TEST_SECRET = "test-crossarb-hmac-secret-2026";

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

test("POST /api/activate: Base USDC $7/$19 verification, insufficient 402, & KV idempotent replay", async () => {
  const kv = createMockKv();
  const env = { SIGNING_SECRET: TEST_SECRET, CROSSARB_KV: kv };
  const txHash7 = "0x" + "a".repeat(64);
  const txHash19 = "0x" + "b".repeat(64);
  const txHash5 = "0x" + "c".repeat(64);
  const nowHex = "0x" + Math.floor(Date.now() / 1000).toString(16);

  const makeReceipt = (rawHex) => ({
    status: "0x1",
    blockNumber: "0x100",
    logs: [
      {
        address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        topics: [
          "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
          "0x" + "0".repeat(24) + "1".repeat(40),
          "0x" + "0".repeat(24) + "9FEBfE0faE405d8A150E4734bf65B02565B28D3C".toLowerCase()
        ],
        data: rawHex
      }
    ]
  });

  await withMockFetch(async (_url, init) => {
    const rpc = JSON.parse(init.body);
    if (rpc.method === "eth_getBlockByNumber") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { timestamp: nowHex } }));
    }
    const h = rpc.params[0];
    if (h === txHash7) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: makeReceipt("0x" + (7_000_000n).toString(16)) }));
    }
    if (h === txHash19) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: makeReceipt("0x" + (19_000_000n).toString(16)) }));
    }
    if (h === txHash5) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: makeReceipt("0x" + (5_000_000n).toString(16)) }));
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: null }));
  }, async () => {
    // 1) Insufficient ($5 < $7) -> 402
    const rLow = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/activate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain: "base", txHash: txHash5 })
      }),
      env
    );
    assert.equal(rLow.status, 402);

    // 2) $7 USDC -> 7-day pass
    const r7 = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/activate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain: "base", txHash: txHash7 })
      }),
      env
    );
    assert.equal(r7.status, 200);
    const d7 = await r7.json();
    assert.equal(d7.ok, true);
    assert.equal(d7.tier, "pass");
    assert.equal(d7.expiresInDays, 7);
    assert.equal(d7.replayed, false);
    assert.ok(d7.apiKey.startsWith("arb_"));

    // 3) Replay same tx -> idempotent return of same key
    const r7Replay = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/activate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain: "base", txHash: txHash7 })
      }),
      env
    );
    assert.equal(r7Replay.status, 200);
    const d7Replay = await r7Replay.json();
    assert.equal(d7Replay.replayed, true);
    assert.equal(d7Replay.apiKey, d7.apiKey);

    // 4) $19 USDC -> 30-day pro
    const r19 = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/activate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain: "base", txHash: txHash19 })
      }),
      env
    );
    assert.equal(r19.status, 200);
    const d19 = await r19.json();
    assert.equal(d19.tier, "pro");
    assert.equal(d19.expiresInDays, 30);

    // 5) Expired replay record -> 409 tx_already_used
    kv._store.set(
      `tx:base:${txHash19}`,
      JSON.stringify({ apiKey: d19.apiKey, exp: 1000, tier: "pro" })
    );
    const rExpiredReplay = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/activate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain: "base", txHash: txHash19 })
      }),
      env
    );
    assert.equal(rExpiredReplay.status, 409);
  });
});

test("POST /api/activate: Solana USDC $19 verification & wrong recipient rejection", async () => {
  const kv = createMockKv();
  const env = { SIGNING_SECRET: TEST_SECRET, CROSSARB_KV: kv };
  const sigGood = "5" + "A".repeat(86);
  const sigWrong = "4" + "B".repeat(86);
  const now = Math.floor(Date.now() / 1000);

  await withMockFetch(async (_url, init) => {
    const rpc = JSON.parse(init.body);
    const sig = rpc.params[0];
    if (sig === sigGood) {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: {
          slot: 123456,
          blockTime: now - 30,
          meta: {
            err: null,
            preTokenBalances: [{
              mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
              owner: "AWLoj1kvKdq5BGWVa4BVhUyyp7RUpwYDBS6sfUdHa8DA",
              uiTokenAmount: { amount: "1000000" }
            }],
            postTokenBalances: [{
              mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
              owner: "AWLoj1kvKdq5BGWVa4BVhUyyp7RUpwYDBS6sfUdHa8DA",
              uiTokenAmount: { amount: "20000000" }
            }]
          }
        }
      }));
    }
    return new Response(JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      result: {
        slot: 123457,
        blockTime: now - 30,
        meta: { err: null, preTokenBalances: [], postTokenBalances: [] }
      }
    }));
  }, async () => {
    const rOk = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/activate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain: "solana", txHash: sigGood })
      }),
      env
    );
    assert.equal(rOk.status, 200);
    const dOk = await rOk.json();
    assert.equal(dOk.tier, "pro");
    assert.equal(dOk.amountUsdc, 19);

    const rWrong = await workerFetch(
      new Request("https://arb.monis.dpdns.org/api/activate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chain: "solana", txHash: sigWrong })
      }),
      env
    );
    assert.equal(rWrong.status, 422);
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
