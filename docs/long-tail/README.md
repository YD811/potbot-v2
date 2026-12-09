# PotBot × CoinGecko Long Tail · Solana Garden

CoinGecko × Superteam Long Tail Hackathon, track **Analytics, Data & Media**.

**Question it answers:** "Which Solana narratives are blooming right now, and which are drying up?" Each narrative (Memes, AI, DePIN, RWA, Gaming, Payments, LST, DeFi) is a Pot of its top Solana-native tokens, drawn as a plant. Size = the Pot's market cap. Condition = how it moved over 7 and 14 days. Anyone can read the state of a narrative from the picture, without a chart.

Routes: `/portfolios/garden` (the garden; `/garden` redirects), `/long-tail` (hub for judges) · API: `/api/garden` (`?summary=1` for a short view)

Full spec of stages, conditions, Pot building and every CoinGecko call: **[garden.md](garden.md)**.

## Solana Garden in one table

| Plant | Data rule |
|---|---|
| Size, 6 stages | Pot market cap: under $50M, $50M, $250M, $1B, $5B, $25B+. Moves up after 3 daily points above the next floor, down after 3 points 10% below the current one |
| Wilting | 7d market cap change ≤ −10% |
| Rising (blooming) | 7d change ≥ +15% |
| Frozen | 14d change within ±5% (grew to this size and stopped) |
| Healthy | anything else |
| Empty pot | fewer than 3 qualifying tokens |

A Pot = top 20 Solana-native tokens of the narrative's CoinGecko category with market cap over $1M and 24h volume over $50k; stablecoins, SOL and wrapped SOL excluded; each token sits in one Pot only; no token above 40% weight in the change. The Treasury Pot is sized by SOL held by public companies (CoinGecko public treasury data). Recomputed from CoinGecko on every 30-minute refresh; the state is deterministic, no database.

Data modes: live with `COINGECKO_PRO_API_KEY` and `LONG_TAIL_API_ENABLED=true` on the server; otherwise (or if a live refresh fails) a recorded snapshot labelled with its capture time.

Tests: `cd apps/web && npm run test:garden`.

## Also built for Long Tail: Portfolio Lab (`/lab`)

### What was built from December 1, 2026

PotBot existed before the hackathon (BAG on mainnet, POTFolio index-token program on devnet). The Long Tail Engine is a separate feature, started on December 5, 2026 from baseline `1d091d29d3146a9b125dd626d830ffcd5085398c`:

- `apps/web/src/lib/long-tail/`: CoinGecko onchain adapter, pure mapping, pool data-quality checks, exact basket allocation, concentration and liquidity context, per-client rate limiter, recorded snapshot, tests.
- `apps/web/src/app/api/long-tail/`: read-only discovery, status and Jupiter quote endpoints.
- `apps/web/src/components/long-tail/` and `apps/web/src/app/lab/`: the Portfolio Lab UI.

Nothing in this feature touches wallets, custody, the POTFolio program, oracles or transactions.

## User flow

1. Paste a Solana mint address (or pick a token chip).
2. See CoinGecko token data: price, market cap, FDV, 24h volume, total reserve.
3. Compare the token's top pools: pair, DEX, reserve, 24h volume, turnover, age, data-quality checks.
4. Add 2 to 5 unique assets, set a USD budget and weights (two decimals, must total exactly 100%).
5. Get the split per asset, the largest weight, HHI, effective number of assets, and each position's size against the deepest pool without data-quality flags.
6. Check real routes: a read-only Jupiter quote per leg with price impact and the gap to the CoinGecko price.

## How CoinGecko API is used

Server-side only, through `apps/web/src/lib/long-tail/coingecko.server.ts`:

| Endpoint (Pro API, `x-cg-pro-api-key` header) | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/{address}` | name, symbol, decimals, price, market cap, FDV, 24h volume, total reserve |
| `GET /onchain/networks/solana/tokens/{address}/pools?include=dex` | top pools: pair name, DEX name, reserve, 24h volume, creation time |
| `GET /onchain/networks/solana/tokens/{address}/info` | token checks: mint authority, freeze authority, holders count, top-10 holder share, GT Score, honeypot flag |

Handling:
- The three calls run in parallel (the info call is optional: if it fails, market and pool data still show) and are cached for 60 s per path; identical in-flight requests are shared; at most 16 upstream requests in flight per instance.
- Errors map to clear messages: 404 token not found, 429 rate limit (with `Retry-After`), 504 timeout (8 s), 503 missing or rejected key, 502 malformed or mismatched data.
- Missing metrics stay `null` and show as "n/a". Market cap is `null` for unverified tokens per CoinGecko docs and is never replaced with FDV.
- Every data panel shows "Data provided by CoinGecko", the observation time, and a GeckoTerminal link.

### Pool data-quality checks

CoinGecko returns pools as reported onchain. Some carry reserves that do not look like real markets. On the day of the snapshot, four of the five top pools for SOL were `MONERO / SOL` pools less than 3 days old reporting $1.7B to $1.9B reserves with 0.2% daily turnover. Portfolio Lab flags such pools and leaves them out of the liquidity context:

| Flag | Rule |
|---|---|
| New | pool created less than 7 days before the data was observed |
| Thin | reserve below $50,000 |
| Check reserve | reserve of $1M or more with 24h volume below 0.2% of it |

Liquidity context per asset = simulated amount ÷ reserve of the deepest unflagged pool. Fits below 0.5%, Watch from 0.5%, Large vs pool from 2%, Unknown if no unflagged pool exists. This is context, not a quote: reserves are not executable liquidity.

### Token checks

From the info endpoint, Portfolio Lab shows whether mint and freeze authority are still enabled (new supply can be minted, holder accounts can be frozen), holder count, top-10 holder share and GT Score. Enabled authorities and a top-10 share of 80% or more are listed as warnings under the basket result. Example from the snapshot: USDC has both authorities enabled, as expected for an issuer-controlled stablecoin.

### Jupiter route check (read-only)

`GET /api/long-tail/quote` asks Jupiter Swap v2 `/order` for a USDC to asset quote at each leg's simulated size, without a taker, so Jupiter returns no transaction (the server rejects any response that contains one). The UI shows price impact, route, the executable price (USD spent ÷ tokens received, using CoinGecko decimals) and its gap to the CoinGecko price. This cross-checks the CoinGecko numbers against a live Solana route.

## How Solana is used

- Inputs are Solana SPL mint addresses, validated as base58 public keys with `@solana/web3.js`.
- All market data comes from Solana DEX pools (Raydium, Orca, Meteora and others) indexed by CoinGecko onchain.
- The basket is the same shape as a PotBot POTFolio (2 to 5 assets, integer basis-point weights). Portfolio Lab is the sizing step before a POTFolio is created on the devnet program; it does not send transactions.

## Data modes

| Mode | When | Label in UI |
|---|---|---|
| Live | `LONG_TAIL_API_ENABLED=true` and `COINGECKO_PRO_API_KEY` set on the server | "Live · CoinGecko onchain API" |
| Snapshot | otherwise (default) | "Snapshot · CoinGecko onchain data recorded 2026-12-07 23:15 UTC" |

The snapshot (`apps/web/src/lib/long-tail/fixtures/snapshot.json`) holds real CoinGecko onchain responses for SOL, JUP, BONK, WIF, USDC and POPCAT, recorded on 2026-12-07 between 23:08 and 23:15 UTC through the public GeckoTerminal API (same JSON:API schema), trimmed to the mapped fields and top 5 pools. It keeps the preview usable without a key. Other mints return a clear "live data not enabled" message.

## Run locally

```bash
npm install
cd apps/web
cp .env.example .env.local     # optional: add COINGECKO_PRO_API_KEY and LONG_TAIL_API_ENABLED=true for live data
npm run dev                    # open http://localhost:3000/lab
npm run test:long-tail         # unit tests: allocation, parsing, mapping, flags, token checks, 429, timeout, cache, modes, Jupiter quote
```

## Rate limits and safety

- The key lives only in server env; it is never sent to the browser or logged.
- `/api/long-tail/asset` allows 20 lookups per client per minute per instance (`LONG_TAIL_LOOKUPS_PER_MINUTE`). Each live lookup costs 3 upstream calls (60/minute per client at the limit), far below the Analyst plan's 500 calls/minute. The limiter is in-memory per serverless instance; add platform firewall rules before wide public traffic.
- Analytics only. No wallet connection, no trades, no vault changes, no mint/redeem, no mainnet deployment.

## Backlog after the main flow

- P1: historical simulation of the basket from CoinGecko pool OHLCV.
- P2: hand the basket to the POTFolio create flow on devnet.

## Mainnet gates (unchanged)

External audit and remediation before any production custody change. No mainnet deployment is authorized by this branch.
