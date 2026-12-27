# CrossArb — Polymarket vs Kalshi Cross-Platform Arbitrage & Spread Scanner

> **Agent Discovery:** Official MCP Registry [`org.dpdns.monis/crossarb`](https://registry.modelcontextprotocol.io/v0.1/servers/org.dpdns.monis%2Fcrossarb/versions/latest) · `npx -y crossarb-mcp` · [A2A 0.3.0 Agent Card](https://arb.monis.dpdns.org/.well-known/agent-card.json) · [Glama Connector](https://glama.ai/mcp/connectors/io.github.adityawirawan002/crossarb) · [x402 Manifest](https://arb.monis.dpdns.org/.well-known/x402) · [AgentRoute](https://route.monis.dpdns.org/)

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-adityawirawan002-crossarb-0dcdadc4/badge.svg)](https://www.tensorblock.co/mcp/servers/github-adityawirawan002-crossarb-0dcdadc4)

> **Official MCP Registry:** [`org.dpdns.monis/crossarb`](https://registry.modelcontextprotocol.io/v0.1/servers/org.dpdns.monis%2Fcrossarb/versions/latest) · **Remote MCP (Streamable HTTP):** `https://arb.monis.dpdns.org/mcp` · **Glama:** [Connector](https://glama.ai/mcp/connectors/io.github.adityawirawan002/crossarb)
> **Quick Install (stdio):** `npx -y crossarb-mcp`
> **1-Click Execution:** Need to rebalance USDC across Base, Polygon & Solana? Route non-custodially via [AgentRoute](https://route.monis.dpdns.org/?mode=bridge&fromChain=base&toChain=polygon&tokenIn=USDC&amount=250&src=crossarb-gh) (`org.dpdns.monis/agentroute`).

[![crossarb MCP server](https://glama.ai/mcp/servers/adityawirawan002/crossarb/badges/score.svg)](https://glama.ai/mcp/servers/adityawirawan002/crossarb)

[![Glama MCP](https://glama.ai/mcp/servers/adityawirawan002/crossarb/badge)](https://glama.ai/mcp/servers/adityawirawan002/crossarb)
[![M8ven Trust](https://m8ven.ai/badge/mcp/adityawirawan002/crossarb)](https://m8ven.ai/mcp/adityawirawan002/crossarb?s=readme)
[![M8ven Score](https://m8ven.ai/badge/mcp/adityawirawan002-crossarb-vaqsym?v=445ebd0362d5ba8948a02a104e08185c)](https://m8ven.ai/mcp/adityawirawan002-crossarb-vaqsym?s=readme)

Real-time **Polymarket vs Kalshi (+ Limitless Base)** cross-venue arbitrage & probability divergence scanner, Discord/Telegram push alert engine, and Streamable HTTP MCP server (`2025-03-26`). Zero runtime dependencies. Zero KYC. Zero Stripe.

- **Live Dashboard:** https://arb.monis.dpdns.org
- **MCP Endpoint:** `POST https://arb.monis.dpdns.org/mcp`
- **OpenAPI 3.1:** https://arb.monis.dpdns.org/openapi.json
- **MCP Server Registry:** `io.github.adityawirawan002/crossarb` (`/server.json`)

## Why CrossArb?

Naive fuzzy text matchers produce dangerous false positives (e.g., matching a January FOMC contract against a March FOMC contract, or an AFC Conference Championship against the Super Bowl). CrossArb implements a **strict, structured matcher** with domain isolation and explicit confidence scoring (`0–100`, filtering out `< 65`):

1. **`exact_fed_bucket` (98%)**: Aligns exact FOMC meeting `(year, month)` and rate-change bucket (`H26`, `H25`, `H0`, `C25`, `C26`).
2. **`exact_election_candidate` (95%)**: Aligns exact election race (`pres_winner`, `pres_nom_dem`, `pres_nom_rep`) + `year` + normalized candidate name while strictly excluding VP nominees, state races, and odds-leader meta markets.
3. **`exact_championship_team` (94%)**: Aligns NBA Finals (`KXNBA`) & NFL/Super Bowl (`KXSB`) exact `year` + canonical team mapping while excluding AFC/NFC conference/division contracts.
4. **`exact_macro_recession` (92%)**: Aligns US recession contracts by exact target year.
5. **`exact_crypto_threshold` (90%)**: Aligns BTC/ETH/SOL exact direction (`above`/`below`), USD threshold (`<=0.15%` tolerance), and exact expiry window.
6. **`entity_date_overlap` (65–89%)**: Weighted IDF/Jaccard + named-entity overlap guarded by strict year, month, direction, numeric-threshold, and `<=14d` close-date proximity checks.

## Exact Dutch-Book & Kalshi Taker Fee Math

For every matched pair:

- **Strategy A:** `costA = polyYesAsk + kalshiNoAsk`, `feeA = ceil_cent(0.07 * kalshiNoAsk * (1 - kalshiNoAsk))`
- **Strategy B:** `costB = kalshiYesAsk + polyNoAsk`, `feeB = ceil_cent(0.07 * kalshiYesAsk * (1 - kalshiYesAsk))`
- **Best Combined Cost:** `bestCost = min(costA, costB)`
- **Gross Edge %:** `(1 - bestCost) / bestCost * 100`
- **Net Edge % (Post-Fee):** `(1 - (bestCost + estimatedFee)) / (bestCost + estimatedFee) * 100`
- **Mid-Price Divergence:** `|polyMid - kalshiMid| * 100` (`>= 2.0%` flagged as `DIVERGENCE`)

## API Endpoints

| Route | Auth | Description |
|---|---|---|
| `GET /` | Public | Responsive dark-precision live dashboard (1440px & 390px) |
| `GET /api/health` | Public | Health, storage mode, cron & upstream metadata |
| `GET /api/spreads` | Public | Free top-10 matched opportunities (`tab=all\|arb\|divergence`, `query`) |
| `GET /api/pro/spreads` | Bearer `arb_...` | Up to 100 matched pairs, full filters (`type`, `category`, `minConfidence`, `minGrossEdge`, `minNetEdge`, `minMidSpread`, `query`) & `format=csv` |
| `POST /api/activate` | Public | Self-serve Base or Solana USDC verification (`$7/7d`, `$19/30d`) with `CROSSARB_KV` replay protection |
| `GET/POST/DELETE /api/pro/alerts` | Bearer `arb_...` | Manage Discord Webhook & Telegram push alerts (`*/3 * * * *` cron, 6h dedup) |
| `POST /api/pro/alerts/test` | Bearer `arb_...` | Deliver a live formatted test alert |
| `POST /mcp` | Public / Pro | Streamable HTTP MCP 2025-03-26 server (`get_cross_venue_arbs`, `search_matched_markets`, `get_pro_cross_venue_arbs`) |

## MCP Quickstart

### Streamable HTTP (Claude, Cursor, Windsurf, Codex)

```json
{
  "mcpServers": {
    "crossarb": {
      "url": "https://arb.monis.dpdns.org/mcp"
    }
  }
}
```

### Embedded Stdio Bridge & CLI

```bash
# Start stdio MCP bridge
node bin/crossarb-mcp.mjs

# Fetch top live spreads from CLI
node bin/crossarb-mcp.mjs --spreads --tab arb

# Search matched markets by keyword
node bin/crossarb-mcp.mjs --search "Fed"
```

## Self-Serve Pro Passes (Zero KYC, Zero Stripe)

- **7-Day Pass:** `7 USDC`
- **Pro 30:** `19 USDC`
- **Base USDC** (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`): `0x9FEBfE0faE405d8A150E4734bf65B02565B28D3C`
- **Solana USDC** (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`): `AWLoj1kvKdq5BGWVa4BVhUyyp7RUpwYDBS6sfUdHa8DA`

## Build & Test

```bash
npm run build
npm test
```

## Ecosystem

- [Glama MCP Listing](https://glama.ai/mcp/connectors/io.github.adityawirawan002/crossarb)
- [Sharp — Polymarket Whale & Cluster Radar](https://sharp.monis.dpdns.org)
- [FundingRadar — Cross-Venue Perp Funding Scanner](https://funding.monis.dpdns.org)
- [MoniTools — Polymarket Calculator](https://tools.monis.dpdns.org/polymarket-calc)

## License

MIT — see [LICENSE](./LICENSE). Public read-only analytics only; not financial advice.

## Native In-Band MCP x402 Settlement ($0.01 USDC/call)

Autonomous AI agents can call `get_pro_cross_venue_arbs` on `https://arb.monis.dpdns.org/mcp` without an API key by passing `payWithX402: true` (to receive the Coinbase x402 v2 challenge in `_meta["x402/error"]`) and retrying with `params._meta["x402/payment"]` (or HTTP `PAYMENT-SIGNATURE`) settled atomically on Base or Solana USDC (also available directly over HTTP at `https://arb.monis.dpdns.org/api/x402/arbs`).
