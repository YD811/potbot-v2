# Solana Garden

Live: `/portfolios/garden` (`/garden` redirects there) · Hub for judges: `/long-tail` · API: `/api/garden` (`?summary=1` for a compact view)

Built for the CoinGecko × Superteam Long Tail hackathon (Analytics, Data & Media track), December 2026.

## The idea
Every Solana narrative (Memes, AI, DePIN, Real-world assets, Gaming, Payments, Liquid staking, DeFi) is a **Pot** of its top Solana tokens, drawn as a plant. Anyone can read it without a chart:

- **Size of the plant = market cap of the Pot.**
- **Condition of the plant = what that market cap did lately.**
- The sector name is printed on the pot.

## 1. Size: 6 stages
| Stage | Pot market cap | Image |
|---|---|---|
| 1 Seedling | under $50M | `stage-1-*` |
| 2 Sprout | $50M+ | `stage-2-*` |
| 3 Bud | $250M+ | `stage-3-*` |
| 4 Bloom | $1B+ | `stage-4-*` |
| 5 Full Bloom | $5B+ | `stage-5-*` |
| 6 Tree | $25B+ | `stage-6-*` |

Hysteresis: up only after **3 days in a row** above the next threshold; down only after **3 days in a row 10% below** the current floor. The daily series is rebuilt from each member's 7-day price sparkline, so the rule is deterministic and needs no database.

## 2. Condition: 4 states (first match wins)
| Order | Condition | Rule | Image suffix | Meaning |
|---|---|---|---|---|
| 1 | Wilting | Pot market cap −10% or worse in 7 days | `-wilting` | money is leaving |
| 2 | Rising fast | +15% or more in 7 days | `-rising` | money is flowing in |
| 3 | Frozen | moved less than ±5% in 14 days | `-frozen` | grew to this size and stopped |
| 4 | Healthy | anything else | `-healthy` | normal life |

The original 24 images (6 sizes × 4 conditions) are in `apps/web/public/garden-v1/` and are now used only by Pocket Garden. The Garden itself draws from `public/garden-v2/` (see "Art" below).

## 3. How a Pot is built
1. CoinGecko category per narrative (first existing id from a candidate list, resolved via `/coins/categories/list`).
2. Members: tokens in that category **and** in `solana-ecosystem` (top 1,000) **and Solana-native** (CoinGecko lists Solana as the primary platform: first key of `platforms` in `/coins/list?include_platform=true`). Bridged copies of other chains' tokens are left out.
3. Stablecoins (`stablecoins` category), SOL and wSOL are excluded.
4. Filters: market cap > $1M, 24h volume > $50k; top 20 by market cap.
5. One primary bed per token: narratives are filled in a fixed order (narrow first), a token counts once.
6. Pot market cap = sum of members. 7d and 14d change = market-cap-weighted average of member price changes, no token above 40% weight.
7. Treasury Pot: `/companies/public_treasury/solana`, sized by USD value of SOL held by public companies; condition follows that value (holdings assumed constant over the window).
8. Weekly note: generated only from these numbers (leader, weakest, frozen, wilting, rising).

## 4. CoinGecko calls (about 16 per rebuild, cached 30 min; coin list cached 24 h)
| Endpoint | Used for |
|---|---|
| `/coins/categories/list` | resolve narrative categories |
| `/coins/markets?category=solana-ecosystem&sparkline=true&price_change_percentage=7d,14d` × 4 pages | market cap, volume, 7d/14d change, daily series |
| `/coins/markets?category=<narrative>` × 8 | Pot membership |
| `/coins/markets?category=stablecoins` | exclusions |
| `/coins/list?include_platform=true` | Solana-native filter |
| `/companies/public_treasury/solana` | Treasury Pot |

The key (`COINGECKO_PRO_API_KEY`) is server-only. Without it (or with `LONG_TAIL_API_ENABLED` not `true`) the page serves a recorded, labelled snapshot.

## 5. Limits (stated on the site)
- Market cap change over 7/14 days is derived from price change (constant supply).
- Today's members are used for the whole window.
- Analytics only, not investment advice.

## 6. Code map
- `apps/web/src/lib/garden/config.ts` thresholds, narratives
- `state.ts` stage, hysteresis, condition, weights, image choice
- `build.ts` Pots, treasury, note, Solana-native filter
- `garden.server.ts` CoinGecko calls and caching
- `components/garden/*` UI; `app/portfolios/garden`, `app/long-tail`, `app/api/garden`
- Tests: `cd apps/web && npm run test:garden`

## 7. Next (after the hackathon)
A plant species per narrative (sunflower for memes, cactus for stablecoins, olive tree for RWA…), 90-day "garden replay", share cards per Pot.

## Garden v2 (December 2026)

- A Pot card is a link to `/portfolios/garden/<id>`; the page shows a donut of token weights (capped market cap, tokens under 3% grouped as "Other") and a card with market data on hover, focus or tap of a token row.
- Each Pot has a flower species (`SECTOR_SPECIES` in `lib/garden/garden-art.ts`). See "Art" below.
- Each narrative also exists as a devnet POTFolio (`lib/garden/devnet-pots.ts`, registry key `garden` in `lib/pot-index/assets.devnet.json`), listed in `/portfolios` under the Garden filter. They hold test tokens priced by the CoinGecko oracle.
- Adding them to devnet: `PRICE_ORACLE=coingecko POT_INDEX_ADMIN_KEYPAIR=<admin> POT_INDEX_ORACLE_KEYPAIR=<oracle authority> POT_INDEX_MINT_AUTHORITY=<operator pubkey> npm run pot-index:init`. The run is resumable, never moves the oracle authority, and leaves out an asset (and its Pots) when the oracle's CoinGecko/Jupiter sanity check refuses the price.
- Curated by category from CoinGecko data. Not investment advice.
- Navigation: top nav is BAG · Portfolios · Long Tail. Portfolios has tabs All | Garden. `/long-tail` is the hub: Garden and the CoinGecko PriceFeed oracle are always shown; Autopilot and Pocket Garden cards appear only with `NEXT_PUBLIC_LT_SHOW_AUTOPILOT=true` / `NEXT_PUBLIC_LT_SHOW_POCKET_GARDEN=true`.
- Gaming POTFolio holds IDLE instead of GMT: the oracle's 3% CoinGecko/Jupiter check refused GMT. The Garden view still lists GMT as a member of the narrative.
- Every condition has its own sprite; no CSS filters stand in for art.

## Climate & seasons

A layer above the plants: what the last month and the last week did, for the whole crypto market, for Solana and for each sector. Plant size and condition are unchanged by it.

**Formula** (`apps/web/src/lib/garden/season.ts`, thresholds in `SEASON_RULES` in `config.ts`):

| Season | Trend over 30 days | Momentum over 7 days |
|---|---|---|
| Summer | 0 or up | above -2% |
| Autumn | 0 or up | -2% or lower |
| Winter | down | below +2% |
| Spring | down | +2% or higher |

- `momentumTurn` 0.02: how far the week must move against the month before the season turns. `relStrengthBand` 0.03: a sector whose week is within 3 points of Solana's moves "with" it, otherwise "ahead" or "behind".
- Changes are market cap weighted with each token capped at 40% (`tokenWeightCap`, the same rule and code as the Pot change).
- Solana = every Solana-native token the garden loaded (union of Pot members, each counted once). Sector = that Pot's members. A Pot without data has no season.
- Breadth = tokens with a 7d change above 0, out of tokens with a 7d change.

**Endpoints** (CoinGecko only):

- `/coins/markets?category=solana-ecosystem&price_change_percentage=7d,14d,30d`: 30d and 7d change per token.
- `/global`: `fear_and_greed_index {value, sentiment}`, `total_market_cap.usd`.
- `/global/market_cap_chart?vs_currency=usd&days=31`: daily total market cap; the market's 30d and 7d change are read from it against the current total.

**Fallback**: `/global/market_cap_chart` needs the Analyst plan. If it fails (for example 403 after the key's plan ends), the market has no season: `climate.market.trend30d` and `momentum7d` are `null`, the page shows "no history", and a warning is added. If `/global` fails there is no Fear & Greed. Neither call can fail the garden. No third-party Fear & Greed source is used.

**Snapshot**: `GardenSnapshot.climate = { market, solana, sectors }` (`types.ts`); it is part of `/api/garden`, `?summary=1` and `?compact=1`, and of the recorded fixture, so snapshot mode shows seasons too.

**UI**: season hero and sector strip at the top of `/portfolios/garden`, a season tint and icon on each Pot card, a season line on the Pot page, a Seasons table in the legend, the Solana season on the share card. Copy rule: a season describes past prices; it is never called a forecast.

## Art

Files: `apps/web/public/garden-v2/`, in the structure of the art handoff (`manifest.json` is kept next to them):

- `Solana-Garden/`: generic (purple) healthy stages, `state-dormant`, `state-nodata`, `mood-*`, `signal-*`, `pot-treasury`, `hero-garden`.
- `Solana-Garden-Conditions/`: generic `stage-{1..6}-{rising|frozen|wilting}` and the second hero.
- `Solana-Garden-Species/{hibiscus|plumbago|azalea}/stage-{1..6}-{healthy|rising|frozen|wilting}`.

Sizes: every sprite is WebP at 512 × 768 (`name.webp`) and 1024 × 1536 (`name@2x.webp`); heroes at 1280 and 1920 wide. Share cards read 360 × 540 PNG copies of the plant sprites (`name.png`). Total: 13.0 MB of WebP plus 3.2 MB of PNG.

Code: `lib/garden/garden-art.ts` is the typed manifest.

- `getPlantSprite(species | null, stage 1–6, condition)` with condition `healthy | rising | frozen | wilting | dormant | nodata`; `null` is the generic flower.
- `SECTOR_SPECIES`: Memes hibiscus, AI plumbago, Gaming azalea, DeFi generic; DePIN generic, RWA hibiscus, Payments plumbago, Liquid staking hibiscus. Neighbouring beds never share a species in a row or in the two-column grid; in four columns the one pair is AI above Payments, which is an empty pot until it has data. Anything else that plants a sector's seed should read this map.
- `moodFor(condition, 7d change)` picks the mood picture on a Pot page; `SEASON_SIGNAL` picks the weather picture for a season (sun, rain, frost, sprouts; `signal-pests` has no use yet); `heroForSeason` picks the hero.
- `components/garden/Plant.tsx`: `next/image` with loaders that pick the prebuilt file (nothing is resized at request time), a fixed 2:3 frame aligned to the bottom, a 150 ms crossfade when a sprite changes, a slow sway of the plant above the pot rim that is off under `prefers-reduced-motion`. Only the hero is loaded with priority.

Tests (`garden.test.ts`): every file of the typed manifest exists in both sizes, nothing extra is on disk, and walking `manifest.json` gives the same sprite as the resolver for all 96 stage × condition entries.

## Hybrid Pots

Four baskets that put tokenized stocks next to crypto tokens of the same theme, in their own row of the garden and at `/portfolios/garden/hybrid/<id>`. They are not sector Pots and are left out of every ecosystem share.

| Id | Name | Stocks | Tokens |
| --- | --- | --- | --- |
| `ai` | AI: Chips & Compute | NVIDIA, Alphabet, Meta, Microsoft xStocks | CoinGecko categories `artificial-intelligence`, `depin` |
| `btc` | Bitcoin on Wall Street | companies from CoinGecko's bitcoin treasury data that have an xStock | Coinbase Wrapped BTC |
| `rails` | Onchain Markets | Circle, Robinhood xStocks | Jupiter, Pyth |
| `allweather` | All-Weather on Solana | SP500, Gold xStocks | Coinbase Wrapped BTC, Jito Staked SOL |

How a Pot is built (`lib/garden/hybrid.ts`, rules in `HYBRID_RULES`):

1. Candidates per half. CoinGecko does not tag tokenized stocks by sector, so the stock lists are written by hand in `THEME_MAP`. A treasury company counts only if its ticker is in `TREASURY_XSTOCK`; names are never matched loosely.
2. Solana mint of each candidate from `/coins/list?include_platform=true`.
3. Liquidity gate. A Solana address does not mean the token trades on Solana, so each mint is checked with `/onchain/networks/solana/tokens/multi/{addresses}` (30 per call): at least $250,000 in pools and $50,000 of 24h volume.
4. The two most liquid candidates of each half become legs (four legs at most). Equal weight inside a half, no leg above 40%, weights in whole basis points summing to 10000. A Pot with fewer than three legs shows "not enough data".
5. `sleeveChange7d` is the mean 7-day change of each half; `narrativeGap` is stocks minus tokens, in points. 90 days of daily prices per leg (`/coins/{id}/market_chart`) draw both halves as indices from 100.

Things to read correctly:

- The market cap of an xStock is its onchain float: the value of the tokens that exist, not of the company.
- The "US market closed" badge comes from `lib/garden/market-hours.ts` (NYSE session, holidays and early closes for 2026 and 2027). Add the next year's dates when they are published.
- Snapshot mode reads `fixtures/hybrid-raw.json` through the built Pots stored in `fixtures/garden-snapshot.json`. Record both with `npx tsx scripts/garden-hybrid-record.ts` from `apps/web`.

### On devnet

`lib/garden/hybrid-devnet.ts` lists one POTFolio per Hybrid Pot (`HAI`, `HBTC`, `HRAILS`, `HALL`) with fixed legs and weights from the same rule. The legs are plain devnet test mints priced by the CoinGecko oracle from the real mainnet mint, so a test xStock follows the real xStock price. They are ordinary SPL tokens and show nothing about how the real tokenized stocks behave. The init script (`npm run pot-index:init`) registers the assets and creates the Pots; their index mints are in `assets.devnet.json` under `hybrid`.

Thematic baskets from CoinGecko data. Not investment advice.
