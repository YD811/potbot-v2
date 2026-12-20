# PotBot Mainnet MVP

*Updated 20 Dec 2026. Replaces the earlier single-asset yield POT plan, which is no longer the product.*

## Product contract

The first mainnet release of the custody program is **POTfolio** (`pot_index` v2): one capped flagship basket of up to 5 assets, held in program-owned vaults, with one SPL index token minted against it.

The complete user flow is:

1. Deposit USDC (or SOL, swapped to USDC before the deposit).
2. Receive index tokens at NAV.
3. Keepers rebalance only toward target weights, inside program-enforced bounds.
4. Exit any time: in kind for every asset, or to USDC or SOL.

The index token represents a pro-rata claim on the basket's assets. It is not equity in PotBot, not a stablecoin and carries no promised return. Yield on legs is a future plan, not part of the MVP.

BAG is already in beta on mainnet and is out of scope here: it holds no funds and needs no audit.

## P0 scope

- `pot_index` v2 at a tagged commit: classic SPL and Token-2022 legs (extension allowlist, ScaledUiAmount in NAV), in-kind exit, exit to USDC, exit to SOL (routes A and B), `claim_leg` for paused or frozen legs.
- NAV from one price source fixed before the audit and inside its scope. Exit in kind needs no price.
- Deposit cap per Pot and per wallet; deposit pause; exits never paused.
- Fresh mainnet upgrade key (never the devnet deployer), Squads multisig on upgrade authority and admin, verified build.
- Public contract, vault, oracle, fee and cap information in the UI.

## Out of scope for the MVP

- More than one live flagship basket at launch.
- Tokenized-stock baskets on mainnet before a legal opinion (in audit scope, listed later).
- Index token as third-party lending collateral.
- Staked or lent legs and any yield claims.
- Managed baskets with a management fee.

## Mainnet exit criteria

- External audit report with no open critical or high findings; fixes re-reviewed.
- Every test in `packages/pot-index/test.sh` green in both devnet and mainnet feature builds.
- First deposit is ours; two clean weeks at each cap step before raising it.
- Runbook in `docs/potfolio/operations.md` executed end to end on devnet with the mainnet feature build.

## Open decisions (founder)

Mainnet price source, third multisig signer, flagship basket and caps, fee model, launch date (target March 2027).
