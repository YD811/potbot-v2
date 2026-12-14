# Pocket Garden: a personal investing tamagotchi on Solana

**Long Tail hackathon (CoinGecko API × Superteam), Consumer Apps track.**
Live route: `/grow` (demo garden: `/grow?demo=1`).

Pick a seed (a basket of tokenized assets), plant it in a pot, and water it when you like. Each watering buys a little more of the basket on-chain. The plant grows with the **days you show up**, not with how much money you put in. When you want, you harvest: an ordinary exit from the basket to USDC. Over time you grow a garden of baskets.

![Garden](screens/garden-desktop.png)

## What was built from December 1, 2026

PotBot existed before the hackathon (POTfolio baskets, a group "pot pet" from Season 1). Pocket Garden is a new, separate product built from 2026-12-09:

| New | Where |
|---|---|
| Plant model: growth stages from watering days, conditions from the market, rest instead of death, watering limits | `apps/web/src/lib/pocket-garden/model.ts` (+ tests) |
| Plant history read from on-chain program events (waterings, harvests, cost basis) | `apps/web/src/lib/pocket-garden/chain.ts` |
| CoinGecko market layer: basket move, top mover, 7d sparkline, plain-English line | `apps/web/src/lib/pocket-garden/market.ts`, `coingecko.server.ts`, `app/api/grow/market` |
| Seed draw: verifiable random flower species and pot (glaze, pattern, rim, rarity) per wallet + pot | `apps/web/src/lib/pocket-garden/seed.ts` (+ tests) |
| The app: garden, seed packets, plant panel, water, harvest, care settings, demo garden | `apps/web/src/app/grow`, `apps/web/src/components/pocket-garden/` |

It does not reuse the Season 1 pot pet (`lib/tamagotchi`, activity points for group pots) or the sector Solana Garden (Analytics track). It reuses the POTfolio program for money movement and the plant art set.

## How it works

| | Rule |
|---|---|
| **Seed** | A POTfolio basket. Plant it as **your own pot** (a personal copy of the basket created with your wallet as creator, only your money in it) or join the public pot. |
| **Water** | A USDC deposit into the basket. One watering per UTC day counts; a second one is refused. You set the can size (1–100 USDC) and your own weekly limit (rolling 7 days, up to 500 USDC). |
| **Grow** | Stage by days watered: Planted 1, Rooted 3, Leafy 7, Budding 14, Flowering 30, Evergreen 60 (its own scale: Solana Garden stages measure market cap, these measure your habit). Amount never matters. |
| **Condition** | Thriving when the basket is worth ≥15% above what you put in, Wilting when ≥10% below ("this is the market, not your care"), Resting (frost) after two missed watering windows, otherwise Healthy. |
| **Missing days** | Costs nothing. Plants never die and never shrink. The next watering wakes a resting plant. |
| **Harvest** | Exit 25%, 50% or everything to USDC at today's prices, any time. The plant stays in your garden. |

### Seed packets
Every plant gets its own look from a hash anyone can recompute: `sha256("potbot-seed|E1|<wallet>|<pot>")`. It picks the rarity (Common 60%, Uncommon 25%, Rare 12%, Legendary 3%), the pot glaze, pattern and rim, and the flower species (usually the pot theme's own species, 15% a cross from another garden). One result per wallet and pot, so there is nothing to re-roll, and looks never depend on how much is put in. The pot is drawn in code over the art; a soulbound cNFT of the same traits is the planned next step.

![Seed](screens/seed-panel.png)

Designed to keep pressure off: no streak counter to lose, no countdowns, no "buy more to grow faster", limits set by the user, risks stated on the page. No yield or return is promised.

![Plant](screens/plant-panel.png)

## How CoinGecko API is used

- `GET /coins/markets` (Pro API, server-side) for every asset in the baskets: price, 24h/7d/30d change, 7-day sparkline.
- From it the app computes, per plant: the basket's weighted 24h and 7d move, the asset that moved it most, a weighted 7d sparkline, and one plain-English sentence ("This week the assets in this pot are down (−18.2%), mostly because of Bitcoin (−21.0%).").
- In the demo garden, plant value = what was put in × the basket's real 7d move from CoinGecko.
- Every screen with market data shows "Data by CoinGecko API" and whether data is live or the recorded snapshot.
- Without a key (or if CoinGecko is unreachable) the route serves a recorded snapshot captured 2026-12-09 00:42 UTC, labelled as such. The key never reaches the browser.

## How Solana is used

- Wallet connection (Solana wallet adapter, devnet).
- **Watering** = the POTfolio program's `deposit` instruction: USDC in, basket index tokens minted to the user.
- **Harvest** = the program's `exit_usdc_open/close`: index tokens burned, USDC back to the user.
- **The plant's whole life is read back from chain**: the app parses the program's `Deposited` / `Exited*` events on the user's index-token account to rebuild waterings, harvests and cost basis. Nothing about the plant is stored off-chain except the nickname and care settings (browser storage), so a plant cannot be faked.
- **Own pot** = the program's `create_pot` + `add_leg` + `finalize_pot` with the same assets and weights as the chosen basket (no program change). Named `Garden · <plant>` and kept out of public seed lists.
- Program: POTfolio (`pot_index`, Anchor), non-custodial, no withdraw instruction.

## Run it

```bash
npm ci
cp apps/web/.env.example apps/web/.env.local   # fill in what you have; see below
cd apps/web && ../../node_modules/.bin/next dev --webpack
# open http://localhost:3000/grow  (or /grow?demo=1)
```

Environment (no real keys in the repo):

| Var | Needed for |
|---|---|
| `COINGECKO_PRO_API_KEY` | live CoinGecko data (server only) |
| `LONG_TAIL_API_ENABLED=true` | switch from the recorded snapshot to live data |
| `NEXT_PUBLIC_SOLANA_RPC_URL` / existing POTfolio env | live devnet waterings and harvests (see `apps/web/.env.example`) |

Tests: `npx tsx --test apps/web/src/lib/pocket-garden/*.test.ts`

## Demo (3 minutes)

1. Open `/grow`: the four rules in one row.
2. Demo garden: Bluebell (Bloom, wilting in this week's dip, with the reason), Stocky (resting under frost, nothing lost), Sunny (a seedling).
3. Connect a devnet wallet, get test USDC from the faucet, plant a seed, water 5 USDC: a real deposit, Explorer link, the plant sprouts.
4. Try to water again: "Already watered today". Weekly limit shown.
5. Harvest 50%: a real exit to USDC.
6. Garden of several plants.

## Status and limits

- Devnet only, test tokens. Mainnet POTfolio follows an external audit.
- Live waterings and harvests run on the POTfolio v2 devnet pots (program `GZFpJLLv16nWq6ktVDEbobABKWSxwa5hRTiH1cRWqVAK`). Without a wallet, `/grow?demo=1` shows the demo garden.
- Nickname and care settings live in the browser; money and history live on-chain.
