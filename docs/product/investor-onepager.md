# PotBot — Investor One-Pager

*December 2026 · potbot.fun · @PotBot_sol · github.com/YD811/potbot-v2*

**Everything becomes a token. PotBot makes it one: any basket of tokenized stocks, gold and crypto as one SPL token on Solana that you can hold, send, redeem and plug into any app.**

The full story is in the angel and pre-seed decks. This page is the short version and must match them. Status labels follow `FEATURE_STATUS.md`.

---

## Problem

Assets are going onchain one by one: tokenized stocks, gold, treasuries, crypto. Issuance is solved; packaging is not. People do not want forty tokens across ten apps. Wallets and fintechs want one investable product, not 500 listings and 500 price feeds. DeFi can lend against a single token, but not against a diversified basket that lives in someone's account.

## Solution

**POTfolio** (`pot_index` program): a basket of up to 5 assets held in program-owned vaults, with one SPL index token minted against it. Holders deposit USDC and exit any time, in kind for every asset or to USDC (and SOL). The program has no withdraw instruction: neither the creator nor PotBot can take the assets. Tokenized stock legs (Token-2022) are supported.

**BAG**: a one-click basket (Bitcoin, Anthropic, gold) bought through Jupiter straight into the user's wallet. No PotBot program holds funds.

## Status (20 Dec 2026)

| Product | Status |
|---|---|
| BAG | Beta on mainnet. 1% fee inside each swap through Jupiter's referral program. External volume still early. |
| POTfolio v2 | Devnet live (`GZFp…VAK`). 61 program tests (55 LiteSVM integration, 6 unit). Three security reviews, no critical or high findings. External audit next. |
| Solana Garden, Autopilot, Pocket Garden | Devnet live, submitted to CoinGecko × Superteam Long Tail (Dec 2026). |
| SDK, `@potbot/mcp` | Published; apps and AI agents can read and build baskets. |

## Why now

- $46.3B tokenized RWAs onchain (Token Terminal, Oct 2026); $5.19B on Solana, an all-time high (RWA.xyz, Oct 2026).
- Solana carries about 95% of onchain tokenized-stock volume, $10B+ in June 2026 (Solana Compass).
- Citi base case: $5.5T tokenized securities by 2030.

## Business model

| Stream | Today | Target |
|---|---|---|
| BAG swap fee | 1% (Jupiter keeps 20%) | unchanged |
| POTfolio deposit fee | 0.30% (0.12% creator, 0.12% referrer, 0.06% protocol) | fee model for mainnet is an open decision |
| POTfolio exit fee | 0.50%, stays in the Pot for remaining holders | |
| Management fee on managed baskets | none | 0.25–1% a year, after mainnet |
| Partner fee share (wallets, fintechs, creators) | none | with first B2B partners |

Yield on basket legs is a future plan, not a current feature.

## Roadmap

| When | Milestone | Gate |
|---|---|---|
| Dec 2026 – Jan 2027 | Angel round $150–200k (SAFE, $5M post-money cap, from $5k). Seeker app on BAG. | Commitments, then funds |
| Feb 2027 | External audit of POTfolio v2 | No open critical or high findings |
| Mar 2027 (target) | POTfolio on mainnet: fresh key, Squads multisig, verified build, one capped flagship basket | Two clean weeks per cap step |
| Q2 2027 | Pre-seed ~$400–500k on mainnet numbers. Jupiter verification, wallet listings, first pool | Lead investor |
| H2 2027 | Index token as collateral on Kamino and similar platforms, B2B baskets, managed baskets | TVL track record |

## Open decisions

Entity that signs the SAFE, final pre-seed size, mainnet price source (Pyth, Switchboard or our PriceFeed inside audit scope), third multisig signer, flagship caps, mainnet fee model. Tracked in the founder's roadmap, not decided here.

## Team

Yehor "YD", founder: BD background in the Binance ecosystem and Trust Wallet, co-founder of Y-DAO (Solana builder community, Amsterdam), Superteam Netherlands. Hiring first: CTO / founding engineer (Rust, Anchor, security).

Contact: Telegram @YegorDO · X @CryptoYDao · potbot.fun
