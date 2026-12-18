<div align="center">

# PotBot POTfolio

### A basket of Solana assets. One token.

Tokens, tokenized stocks and gold in one basket. Holders deposit USDC and get one SPL token that mirrors the whole basket. They can hold it, send it, and redeem it any time for every asset inside or for USDC. No one, not the creator and not PotBot, can take the assets: the program has no instruction for it.

[potbot.fun](https://potbot.fun) · [POTfolios](https://potbot.fun/portfolios) · [Solana Garden](https://potbot.fun/portfolios/garden) · [Judges page](https://potbot.fun/long-tail) · [Docs](docs/potfolio)

[![CI](https://github.com/YD811/potbot-v2/actions/workflows/ci.yml/badge.svg)](https://github.com/YD811/potbot-v2/actions/workflows/ci.yml)
[![Solana](https://img.shields.io/badge/Solana-devnet-9945FF?style=flat-square)](https://explorer.solana.com/address/GZFpJLLv16nWq6ktVDEbobABKWSxwa5hRTiH1cRWqVAK?cluster=devnet)
[![Anchor](https://img.shields.io/badge/Anchor-1.2-blue?style=flat-square)](https://anchor-lang.com)
[![Prices](https://img.shields.io/badge/Prices-CoinGecko-8DC63F?style=flat-square)](https://www.coingecko.com/en/api)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](LICENSE)

</div>

---

## CoinGecko × Superteam Long Tail (Dec 2026): Solana Garden

**Entry: Solana Garden · track Analytics, Data & Media · live at [potbot.fun/portfolios/garden](https://potbot.fun/portfolios/garden) · docs: [docs/long-tail](docs/long-tail/README.md)**

Every Solana narrative (AI, DePIN, RWA, Memes, Gaming, Payments, LST, DeFi) is a Pot of its top Solana-native tokens from CoinGecko, drawn as a plant. **Size** = the Pot's market cap (6 stages). **Condition** = the last 7 to 14 days: wilting (−10% or worse in 7d), rising (+15% or better in 7d), frozen (within ±5% for 14d) or healthy. Click a plant for the why: every token with its CoinGecko numbers and its effect on the Pot. **Market weather** shows CoinGecko's Fear & Greed and the season of each sector. **Hybrid beds** put tokenized stocks next to tokens of the same theme and show the Narrative Gap. **Weather on every POTfolio**: the same condition and season for each basket on [/portfolios](https://potbot.fun/portfolios). Each narrative is also a POTfolio you can buy as one SPL token on devnet. Every data screen says "Data provided by CoinGecko" and shows its data time.

![Solana Garden](docs/long-tail/screens/garden-overview.png)

**How CoinGecko is used.** `/coins/markets` by category builds each narrative and gives market cap and 7/14/30-day change (size, condition, season); `/coins/list?include_platform=true` keeps Solana-native tokens only; `/companies/public_treasury/solana` sizes the Treasury Pot; `/global` and the market cap chart give Fear & Greed and the market season; `/onchain/networks/solana/tokens/multi` checks that tokenized stocks really trade on Solana; `/coins/{id}/market_chart` draws hybrid-bed history and POTfolio analytics. About 18 calls rebuild the garden, cached 30 minutes, key on the server only. The same prices are written on-chain by the program's own CoinGecko PriceFeed oracle (checked against Jupiter, refused above 3% apart). Full list: [docs/long-tail](docs/long-tail/README.md#how-coingecko-api-is-used).

**How Solana is used.** Pots hold only tokens whose primary platform is Solana. Each narrative is a POTfolio on the `pot_index` Anchor program (devnet `GZFpJLLv16nWq6ktVDEbobABKWSxwa5hRTiH1cRWqVAK`): assets in PDA vaults, one SPL index token per deposit, priced by the on-chain CoinGecko PriceFeed. Deposits and exits are real devnet transactions you can open on Explorer.

**Data hygiene and limits.** One token counts in one narrative only; bridged tokens and stablecoins are excluded; no token above 40% of a Pot's move; if CoinGecko is unreachable the page says so and shows a labelled recorded snapshot. Conditions describe past prices only: not a forecast, not advice. Devnet only; mainnet after an external audit.

**Data by CoinGecko API** ([coingecko.com/api](https://www.coingecko.com/en/api)).

### Also explored during the hackathon

Two sub-products on the same POTfolio program and CoinGecko data. They run on potbot.fun but are not the main entry:

- **Pot Autopilot + Copilot** ([/autopilot](https://potbot.fun/autopilot), [docs](docs/autopilot/README.md)): a recurring deposit rule in plain words, run by an agent wallet inside an SPL spending limit, with every buy or skip logged on devnet.
- **Pocket Garden** ([/grow](https://potbot.fun/grow), [docs](docs/pocket-garden/README.md)): a personal basket that grows with the days you water it (small USDC deposits), not the amount.

**Setup to run it yourself:** see [Build, test, run](#build-test-run) and [`apps/web/.env.example`](apps/web/.env.example). Without a CoinGecko key every data screen falls back to a labelled recorded snapshot.

**Switch your wallet to devnet** before buying: Phantom: Settings → Developer Settings → Testnet Mode. Solflare: Settings → Network → Devnet. Test USDC comes from the faucet button on each POTfolio page.

**Also live:** [BAG](https://potbot.fun/bag) (beta on mainnet, buys Bitcoin · Anthropic · Gold into your own wallet through Jupiter, [docs/bag](docs/bag/README.md)). Earlier entry: Colosseum Crypto World's Fair, see [HACKATHON.md](HACKATHON.md).

## Contents

1. [What it is](#what-it-is)
2. [Try it in two minutes](#try-it-in-two-minutes)
3. [How it works](#how-it-works)
4. [Live on devnet](#live-on-devnet)
5. [Security](#security)
6. [Limits today and the path to mainnet](#limits-today-and-the-path-to-mainnet)
7. [Repository map](#repository-map)
8. [Build, test, run](#build-test-run)
9. [Documentation](#documentation)
10. [History](#history)

## Two products, two stages

| | BAG | POTFolio |
|---|---|---|
| What | Set a mix of Bitcoin, Anthropic and gold, buy it with USDC. Assets land in your wallet | Any basket as one index token minted by the `pot_index` program |
| Stage | Beta on Solana mainnet | Live demo on devnet, audit next |
| Custody | None. Jupiter swaps signed by the user | Program-owned accounts, no withdraw instruction |
| Revenue | 1% integrator fee per swap (Jupiter keeps 20% of it) | Deposit, exit and conversion fees |
| Code | `apps/web/src/lib/bag`, `apps/web/src/app/bag` | `packages/pot-index` |

Contact: hello@potbot.fun · security reports: security@potbot.fun ([SECURITY.md](SECURITY.md))

## What it is

A POTFolio is an on-chain basket with a token on top.

| Role | What they do | What they cannot do |
|---|---|---|
| **Creator** | Picks 2 to 5 assets and weights, names the token, earns 40% of the entry fee forever. | Touch the assets. Can only pause deposits or cap the size. |
| **Holder** | Deposits USDC, receives tokens at the basket's current value (NAV). Redeems any time for every asset in kind or for USDC in one transaction. | Be locked in. Exit needs no oracle, no keeper, and cannot be paused. |
| **Keeper** | Buys and rebalances the basket toward target weights. Anyone can run one. | Trade past target, trade more than 25% of NAV at once, or deliver less than the oracle-priced minimum. The whole transaction reverts. |
| **PotBot** | Runs the site, the keeper and the price operator; takes 20% of the entry fee. | Withdraw. There is no such instruction. Upgrades and asset listing go behind a multisig before mainnet. |

Fees: 0.30% on entry (40% creator, 40% referrer, 20% protocol), 0.50% on exit stays in the Pot for remaining holders, 0.10% on conversion to USDC. Details in [fees and economics](docs/potfolio/fees-and-economics.md).

## Try it in two minutes

On [potbot.fun/portfolios](https://potbot.fun/portfolios), devnet, with any Solana wallet or an email sign-in:

1. Open a POTFolio and click **Get test USDC**. An empty wallet also receives a little SOL for fees.
2. **Deposit.** One wallet prompt. The program mints your tokens at NAV; the basket is bought leg by leg right after, visible in the activity feed.
3. **Redeem** for the assets or for USDC. One wallet prompt again.
4. Open **My Dashboard** for your positions, share of each Pot, P&L, created Pots and invite links.

Every step is a real devnet transaction with an Explorer link. The same flow from a terminal, through the same server routes the site uses:

```bash
cd apps/web
POT_INDEX_WALLET_KEYPAIR=judge.json POT_INDEX_BASE_URL=https://potbot.fun \
  npx tsx scripts/pot-index-operator-flow.ts faucet                 # 1,000 tUSDC + 0.1 SOL
npx tsx scripts/pot-index-operator-flow.ts deposit   <mint> 40      # mint at NAV, basket bought
npx tsx scripts/pot-index-operator-flow.ts exit      <mint> 5000000 # 5 tokens back in kind (base units)
npx tsx scripts/pot-index-operator-flow.ts exit-usdc <mint> 15000000 # 15 tokens as USDC, on-chain minimum
```

## How it works

```text
creator   create_pot → add_leg ×2..5 → finalize_pot → set_index_metadata     one tx, token exists (Pot… mint, name, logo)
holder    deposit(usdc)             → fee split → mint at oracle NAV           one signature
keeper    rebalance_open … swap … rebalance_close                               bounded, atomic, toward target only
holder    exit(shares)              → every asset pro-rata, in kind            never pausable, no oracle
holder    exit_usdc_open … sell legs … exit_usdc_close                        USDC in one tx, program-enforced minimum
nobody    withdraw                                                              no such instruction
```

**Single ledger.** The SPL token supply is the only record of ownership. Mint on deposit, burn on exit, no internal balances to drift.

**Honest price.** On devnet every leg is priced by the program's own CoinGecko PriceFeed accounts, written by the oracle authority from CoinGecko and checked against Jupiter (refused when the two are more than 3% apart). The program refuses prices older than its max age and a move above 15% per update, and prices at price ± confidence against the Pot. Stale prices block deposits, never exits. The devnet oracle is compiled out of the mainnet build.

**One signature.** The price operator refreshes the PriceFeed accounts, prepares the single holder transaction and hands it to the wallet. After the holder signs, the operator submits it and, for deposits, buys the basket as keeper. A keeper cron (`/api/cron/potfolio-keeper`, every 5 min) finishes any cash a deposit left behind. The holder signs once; the program checks everything. Details in [operations](docs/potfolio/operations.md).

**Bounded keepers.** `rebalance_open` reads the transaction through the Instructions sysvar and refuses unless a matching `rebalance_close` follows. Trades move toward target weights only, at most 25% of NAV per trade, and must deliver at least the oracle value minus the slippage band, or everything reverts.

**Metadata on-chain.** Metaplex metadata is attached by the program, so the token shows its name and logo in every wallet.

Program reference with every instruction, account, limit and error code: [program.md](docs/potfolio/program.md).

## Live on devnet

Program `GZFpJLLv16nWq6ktVDEbobABKWSxwa5hRTiH1cRWqVAK` ([Explorer](https://explorer.solana.com/address/GZFpJLLv16nWq6ktVDEbobABKWSxwa5hRTiH1cRWqVAK?cluster=devnet)), 21 instructions, v2 since Dec 8: exit to SOL, tokenized stocks (Token-2022). v1.2 stays live at `7bULMGNu443EVE48Cmfp42rvAaW2CJbKLv8fsPZBSRsV`. Showcase, Solana Garden and Hybrid POTfolios with CoinGecko PriceFeed prices and test tokens (full list at [potbot.fun/portfolios](https://potbot.fun/portfolios)). Older v1.2 showcase Pots:

| POTFolio | Basket | Mint |
|---|---|---|
| Solana Blue Chips `$SBC` | SOL 50 / BTC 30 / ETH 20 | [`Pot6gaQ…`](https://potbot.fun/portfolios/Pot6gaQTW8NeMckGDWg4MRGvMaq5QNYimj1xRwQKVka) |
| Solana Native `$SOLN` | SOL 50 / JitoSOL 30 / PYTH 20 | [`PotzuWS…`](https://potbot.fun/portfolios/PotzuWSUkEkJg4u8dSTPG9dZVmdydPoiuD5W3TWGDYH) |
| Majors 5 `$MJR5` | BTC 35 / ETH 25 / SOL 20 / BNB 10 / XRP 10 | [`PotdDQX…`](https://potbot.fun/portfolios/PotdDQXTGbL1x3ZyKXJY4ktZkR26idc8fk7kAwtd7yy) |
| Wall St on Solana `$WSTS` | TSLAx 40 / QQQx 40 / SOL 20 | [`Potqvh3…`](https://potbot.fun/portfolios/Potqvh3mnU3TfiKRqQg93D6xTqA24NFpFape2Wf4TBP) |
| Doge & Sol `$DGSL` | DOGE 60 / SOL 40 | [`PotaoNk…`](https://potbot.fun/portfolios/PotaoNkiqtR4m9g5v63veF9X1NrbNEH6i6LERtR7NPf) |

Anyone can create their own at [potbot.fun/portfolios/new](https://potbot.fun/portfolios/new). Devnet legs are test mints priced from the real asset through the CoinGecko PriceFeed oracle; swaps run against a PotBot market maker. On mainnet the legs are the real tokens and the swaps go through Jupiter.

## Security

Three reviews before the Fair closed: Oct 8 and Oct 10 against the Solana Foundation program-security checklist (the second by a reviewer that had not seen the code being written), and Oct 11 an independent human review by a Solana engineer. Result: no fund-draining path from an unprivileged account, no critical or high findings.

The Oct 11 review showed that the Oct 10 oracle fix was not one: a pull oracle accepts old signed ticks posted now, so a slot check does not bound price age. The fix is the age window itself: 60 seconds, hard cap in code, with a test that rejects a 45-second-old tick 10% below market.

What the program enforces: oracle age cap and conservative confidence pricing, rebalance deadband and cooldown, per-trade cap and slippage floor, two-step admin, exit safety valve against a stale rebalance flag, USDC cannot be registered as a leg, 1 USDC minimum deposit.

Known and accepted on devnet: a depositor can self-refer from a second wallet (registered referrers later); the slippage band is a floor a keeper can take in full; upgrade authority and admin are one key until the Squads multisig lands. Every finding, with status, is in [security.md](docs/potfolio/security.md). Report issues per [SECURITY.md](SECURITY.md).

## Limits today and the path to mainnet

Fixed weights. Up to 5 assets. Devnet swaps through a PotBot market maker, not Jupiter. One operator key. Devnet stock legs are classic SPL test mints, so the Token-2022 path is covered by program tests, not by the devnet Pots. Mainnet pricing (Pyth or another audited oracle) is decided before the audit.

Before the first mainnet deposit: Squads 2-of-3 multisig with a timelock on upgrade authority, admin and asset registration; deploy and `init_config` in one transaction; verified build on Explorer; external audit of the final version; Jupiter for exits to USDC; a capped flagship POTFolio. Then: Managed POTFolios (creator adjusts inside a public mandate with a timelock), Community POTFolios (holders vote with the token), 10 assets, a POTFolio/USDC pool on Meteora, Creator POTFolios built from a public profile. Roadmap: [potbot.fun/docs#roadmap](https://potbot.fun/docs#roadmap) · [mainnet checklist](https://potbot.fun/mainnet).

## Repository map

```text
packages/pot-index/            pot_index Anchor program (the POTFolio protocol) + LiteSVM tests      ← start here
  programs/pot_index/src/      lib.rs (18 instructions), instructions/, state/, oracle.rs, constants.rs
  tests/                       40 end-to-end tests: pot_flow, guards, invariants
apps/web/                      Next.js app: landing, /portfolios, /portfolios/new, /portfolios/[mint], /portfolios/garden, /autopilot, /grow, /long-tail, /dashboard, /mainnet
  src/lib/pot-index/           client builders, CoinGecko oracle, registry, operator and keeper (server), garden levels
  src/app/api/pot-index/       tx/prepare + tx/submit (one-signature flow), faucet, NAV history, token metadata
  src/hooks/usePotIndex.ts     deposit / exit / exit-usdc from the browser
  scripts/                     devnet init, keeper, operator flow, metadata, config
docs/potfolio/                 overview, program, fees, keepers, garden mode, security, landscape, operations, FAQ
packages/program/              pot_vault: PotBot v2 governed vaults (previous hackathon, kept for reference)
packages/sdk/  apps/api/  apps/keeper/  apps/bot/  apps/potbot-mcp/      PotBot v2 supporting services
```

## Build, test, run

```bash
# program (Anchor 1.2.1, Solana CLI 4.3, Rust 1.89)
cd packages/pot-index
./test.sh                                  # SBPF build + LiteSVM suite, 46 tests, mainnet and devnet builds
anchor build                               # deployable artifact + IDL

# web
cd apps/web
cp .env.example .env.local                 # PYTH_API_KEY, POT_INDEX_FAUCET_KEYPAIR (devnet operator), NEXT_PUBLIC_SOLANA_RPC_URL
npm install && npx next dev

# devnet operations (docs/potfolio/operations.md)
npm run pot-index:init                     # assets, inventory, showcase Pots
npm run pot-index:keeper -- --loop 300     # keeper over all showcase Pots
npx tsx scripts/pot-index-set-config.ts show
```

CI runs the program tests and the web build on every push.

## Documentation

| Doc | What it covers |
|---|---|
| [overview.md](docs/potfolio/overview.md) | The product, the pivot from governed vaults to the token, who it is for |
| [program.md](docs/potfolio/program.md) | Every instruction, account, limit and error code |
| [fees-and-economics.md](docs/potfolio/fees-and-economics.md) | Fee split, creator and referrer economics, revenue model |
| [keepers.md](docs/potfolio/keepers.md) | Rebalance bounds, keeper incentives, price operator |
| [security.md](docs/potfolio/security.md) | Three reviews, every finding and its status, trust model |
| [operations.md](docs/potfolio/operations.md) | Deploy history, one-signature flow, judge run |
| [landscape.md](docs/potfolio/landscape.md) | Symmetry, Cesto, DiversiFi, GLAM, Ondo and what POTFolio adds |
| [faq.md](docs/potfolio/faq.md) | Questions holders and creators ask |

## History

PotBot started as a Telegram group that wanted to trade from one wallet. Three Colosseum hackathons, one idea:

1. **Group trading** (v1): a shared pot, votes on trades, one treasury for the group.
2. **Governed vaults** (v2, Solana Frontier): non-custodial vaults with strategies, capital in program-owned accounts, the group governs. Program `pot_vault`, MCP server for AI agents. Kept in this repo under `packages/program` and `apps/`.
3. **The token** (POTFolio, Crypto World's Fair): the vault wrapped into a single liquid token anyone can hold. This is the product PotBot keeps building after the Fair.

Founder: Yehor (YD), Amsterdam. Y-DAO Amsterdam · Superteam NL. MIT license.
