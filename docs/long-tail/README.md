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

## Built since December 1, 2026

PotBot existed before the hackathon (BAG beta on mainnet, the POTfolio index-token program on devnet). Everything below was built during Long Tail; first Garden commit `0fd788c` on 2026-12-08.

- **Solana Garden** (`apps/web/src/lib/garden/`, `components/garden/`, `/portfolios/garden`): narrative Pots from CoinGecko categories, the size and condition engine with hysteresis, 24 plant images, weekly note, Treasury Pot, recorded snapshot fallback, tests.
- **Climate and seasons**: Fear & Greed and the season of the whole market, of Solana and of each sector (30d trend against 7d momentum).
- **Hybrid Pots**: tokenized stocks next to tokens, one theme each (AI, Bitcoin on Wall Street, Onchain Markets, All-Weather). A stock joins only with real Solana DEX liquidity (`/onchain/networks/solana/tokens/multi`). "Narrative Gap" = stock sleeve minus token sleeve over 7 days.
- **Every narrative is a POTfolio you can buy**: seven Garden POTfolios and four Hybrid POTfolios on devnet, priced by the PotBot oracle (CoinGecko prices written onchain with each transaction, checked against Jupiter).
- **Weather on every POTfolio**: the same Rising / Healthy / Frozen / Wilting and season, computed from CoinGecko 7d and 30d changes of the assets inside (`/api/pot-index/weather`). Shown on catalog cards, pot pages and the Dashboard.
- **Pot analytics**: each POTfolio's legs priced on CoinGecko market data, contributions per asset, price history (`/api/pot-analytics/{mint}`).

## Try it

1. Open [/portfolios/garden](https://potbot.fun/portfolios/garden). Read the season band, then the beds: plant size is the narrative's market cap, its look is the last 7 to 14 days.
2. Open a bed (for example AI) for the members, weights and what moved it.
3. Open a Hybrid bed (for example All-Weather) to compare stocks against tokens.
4. Click "Buy this POTfolio": switch the wallet to devnet, take test USDC from the faucet button, deposit. You receive one index token; the assets stay inside the POTfolio.

## Screenshots

![Garden overview](screens/garden-overview.png)

![AI bed: members, weights and what moved it](screens/garden-bed-ai.png)

![Hybrid bed All-Weather: stocks next to tokens, Narrative Gap](screens/garden-hybrid-allweather.png)

![Mobile](screens/garden-mobile.png)

## How CoinGecko API is used

All calls run on the server (key in `COINGECKO_PRO_API_KEY`, never sent to the browser). About 18 calls rebuild the whole Garden; the result is cached for 30 minutes. Full table in [garden.md](garden.md#4-coingecko-calls-about-16-per-rebuild-cached-30-min-coin-list-cached-24-h).

| Endpoint | What it does in the Garden |
|---|---|
| `/coins/categories/list` | resolves the CoinGecko category of each narrative |
| `/coins/markets?category=solana-ecosystem&sparkline=true&price_change_percentage=7d,14d,30d` | market cap, volume, 7d/14d/30d change and daily series: plant size, condition and season |
| `/coins/markets?category=<narrative>` | Pot membership per narrative |
| `/coins/markets?category=stablecoins` | excludes stablecoins |
| `/coins/list?include_platform=true` | keeps Solana-native tokens only (Solana is the primary platform); Solana mints of tokenized stocks |
| `/companies/public_treasury/solana` | Treasury Pot (SOL held by public companies) |
| `/global` | Fear & Greed and total market cap for the market weather |
| `/global/market_cap_chart` | the market's 30d trend against 7d momentum (season) |
| `/onchain/networks/solana/tokens/multi/{addresses}` | liquidity gate for tokenized stocks in Hybrid beds (real Solana DEX pools and volume) |
| `/coins/{id}/market_chart` | 90-day history of each Hybrid leg; POTfolio analytics |
| `/simple/price` + onchain token price | the PotBot PriceFeed oracle that prices the narrative POTfolios on devnet |

Every data screen and share card says "Data provided by CoinGecko" and shows its data time.

## How Solana is used

- Every Pot is built from Solana-native tokens: CoinGecko's Solana ecosystem category plus primary-platform data.
- The Treasury Pot tracks SOL held by public companies.
- Each narrative is a POTfolio on the `pot_index` program (devnet `GZFpJLLv16nWq6ktVDEbobABKWSxwa5hRTiH1cRWqVAK`): assets in PDA vaults, one index token minted per deposit. Prices come from the PotBot oracle account, written from CoinGecko in the same transaction.

**Data by CoinGecko API** ([coingecko.com/api](https://www.coingecko.com/en/api)).

## Data modes

| Mode | When | Label in UI |
|---|---|---|
| Live | `COINGECKO_PRO_API_KEY` and `LONG_TAIL_API_ENABLED=true` on the server | "Live CoinGecko data" |
| Snapshot | otherwise, or when a live refresh fails | "Recorded CoinGecko snapshot" with its capture time |

## Run locally

```bash
npm install
cd apps/web
cp .env.example .env.local   # add COINGECKO_PRO_API_KEY and LONG_TAIL_API_ENABLED=true for live data
npm run dev                  # http://localhost:3000/portfolios/garden
npm run test:garden
```

## Safety

- The API key lives only in server env; it is never sent to the browser.
- About 18 CoinGecko calls rebuild the whole Garden; the result is cached for 30 minutes.
- Seasons and conditions describe past prices. Not a forecast, not investment advice.

## Earlier experiment

Portfolio Lab (`/lab`, `lib/long-tail/`) was an earlier Long Tail prototype for onchain token checks. It stays in the repo but is not part of this entry.

## Mainnet gates (unchanged)

External audit and remediation before any production custody change. No mainnet deployment is authorized by this work.
