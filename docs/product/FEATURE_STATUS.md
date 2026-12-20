# Feature Status Language

Use these labels consistently across the website, README, deck, grant applications, and demos.

- **Live**: deployed and usable through the public production interface.
- **Devnet live**: deployed on Solana devnet and exercised end to end.
- **Implemented, pending deployment**: code exists but the advertised deployment does not include it.
- **Prototype**: demonstrable but relies on mocks, stubs, manual execution, or non-production assumptions.
- **Planned**: specification or roadmap only.

## Current positioning rule

Updated Dec 20, 2026. The previous rule (a single-asset yield POT as the mainnet MVP) is retired.

| Product | Label | Notes |
|---|---|---|
| BAG (Bitcoin · Anthropic · gold, custom mixes) | **Live** | Solana mainnet, unaudited beta, limit per buy, holds nothing |
| POTfolio, program `pot_index` v2 | **Devnet live** | Test tokens, CoinGecko PriceFeed oracle on devnet; mainnet after the external audit |
| Solana Garden, Autopilot, Pocket Garden | **Devnet live** | Data screens work on mainnet prices; buys are devnet |
| Tokenized stocks as POTfolio legs (Token-2022) | **Implemented, pending deployment** | Covered by program tests; devnet stock legs are classic SPL test mints |
| Jupiter routing inside POTfolios | **Implemented, pending deployment** | Mainnet build only |
| Yield on basket assets, private POTfolios, lending collateral | **Planned** | Never describe as live or promise returns |

Governance, Blinks, Money Tree, Duels, NFTs and privacy features from the vault era may remain in the repository, but they are not part of what the site sells today.
