# pot_index — PotBot Portfolios program

Built during Colosseum **Crypto World's Fair** (Sept 14 – Oct 12, 2026). This is a new, standalone
Anchor 1.2 workspace; the legacy `pot_vault` program in `packages/program` is untouched.

## What it does

A **Pot** is a non-custodial basket of Solana assets with fixed target weights. Legs may be classic SPL tokens or Token-2022 tokenized stocks (xStocks extension set; see decision 22 in `docs/potfolio/decisions.md`).

| Action | Who | What happens |
| --- | --- | --- |
| `create_pot` → `add_leg` × 2–5 → `finalize_pot` | creator | Pot PDA, index mint (6 dec), one vault ATA per asset + a USDC cash vault. Weights lock at finalize. |
| `deposit(amount, min_shares_out)` | anyone | USDC in; 0.30% fee split 40/40/20 referrer/creator/protocol (no referrer → creator 80%); index tokens minted at NAV. |
| `exit(shares, min_usdc_out)` | holder | Burn index tokens, receive a pro-rata share of **every** leg in kind. 0.50% stays in the Pot for the remaining holders; the last holder (burning the whole supply) pays none. Never pausable, needs no oracle. |
| `exit_usdc_open(shares, min_usdc_out)` + `exit_usdc_close` | holder | Same burn and in-kind payout, then the holder sells the legs in the SAME transaction (Jupiter on mainnet, devnet market maker here). `open` records the minimum USDC the sale must produce (Pyth price − conf, minus `slippage_bps`, minus the 0.10% conversion fee) and requires a matching `close`; `close` checks the holder's USDC grew by at least that and pays the conversion fee to the treasury. Under-delivery reverts everything. |
| `exit_asset_open(shares, min_out)` + `exit_asset_close` | holder | Exit into one allowlisted asset (SOL via wSOL). Same flash-exit pattern; the minimum is priced by Pyth in the payout asset (price + conf), the 0.10% conversion fee is paid in it, and a leg that already is the payout asset is paid in kind and not charged. |
| `claim_leg` | holder | Pays out a `LegClaim`: when a leg could not move at exit time (issuer pause, freeze or transfer hook), the in-kind exit records the holder's share of that leg instead of failing; it is paid here once the leg moves again. |
| `rebalance_open` + `rebalance_close` | anyone (keeper) | Same-transaction "flash trade" bounded on-chain: only overweight → underweight, never past target, ≤ `max_trade_bps` of NAV, received ≥ Pyth value × (1 − `slippage_bps`). `rebalance_open` introspects the transaction and refuses unless a matching `rebalance_close` follows. Deploying cash (a fresh deposit) has no cooldown, so one deposit is allocated leg by leg in one wallet prompt; asset→asset rotations keep the ~1 minute cooldown. |
| `set_pot_params` | creator | Pause deposits, change the deposit cap. Weights are immutable. |
| `init_config`, `set_config`, `accept_admin`, `register_asset`, `update_asset` | admin | Protocol settings, two-step admin transfer, and the asset allowlist (mint + feed id). `init_config` only by the program upgrade authority; `register_asset` / `update_asset` need a live price for the feed, from Pyth or a `PriceFeed`. |
| `set_oracle(oracle_authority, oracle_conf_bps)` | admin | Names the key that writes `PriceFeed` accounts and the confidence band it writes (1 to 200 bps). Not in the mainnet build. |
| `update_price(feed_id, price, expo, publish_time)` | oracle authority | Writes a price into the feed's `PriceFeed` (created on first use). Not in the mainnet build. |
| `migrate_config` | admin | One-off after an upgrade: grows an older `Config` in place. |

There is **no withdraw instruction**. Assets leave a Pot only as a proportional share.

NAV = USDC cash + Σ (vault balance × oracle price), with staleness (`max_price_age_secs`, hard-capped at
300 s) and confidence (≤ 2%) checks. Pricing is conservative for the Pot: what the Pot holds or gives
away is valued at `price + conf`, what it receives at `price − conf`. First-depositor inflation is
blunted by a phantom $1 / 1 share. Rebalances need a 0.5%-of-NAV deadband and ~1 minute cooldown.

## Security review (Oct 8, re-checked Oct 10 with exit-to-USDC)

Independent checklist review (Solana Foundation + repo `solana-security-review` skill): no criticals.
Fixed in-code: oracle age cap + conservative confidence pricing (H1), rebalance deadband/cooldown and
1% max slippage (M1), two-step admin transfer and USDC-decimals check (M2), exit safety valve against a
stale rebalance flag (L1), ATA `init_if_needed` against pre-creation griefing (L2), 1 USDC minimum
deposit (L5). Open by design / policy: referral share can be self-rebated by a second wallet (M3 —
mitigated later with registered referrers); keeper slippage is the implicit rebalance fee (M1);
admin should be a Squads multisig on mainnet.

## Oracle

Every pricing instruction reads one price account per leg and tells the two kinds apart by the
account owner (`oracle::read_price`):

| Owner | Account | Written by |
|---|---|---|
| Pyth receiver program | `PriceUpdateV2` | anyone, from a Pyth-signed update (Hermes) |
| this program | `PriceFeed`, PDA `["price", feed_id]` | `Config.oracle_authority`, with `update_price` |
| anything else | refused (`BadOracleOwner`) | |

Both pass the same checks: the feed id of the leg, publish time within `max_price_age_secs`, written
within `MAX_POSTED_SLOT_AGE` slots, positive price, confidence ≤ 2%. A Pot can mix them leg by leg.

**Why `PriceFeed` exists.** Fresh Pyth updates come from Hermes, which needs a paid key. On devnet
the price layer is CoinGecko: the web operator reads CoinGecko (Pro API), checks the price against
Jupiter (more than 3% apart: nothing is signed) and writes it with `update_price` in the same
transaction as the keeper's trade, or right before a holder's transaction is submitted.

**Feed ids.** `feed_id` is the 32-byte id `AssetConfig` and `Leg` already carry. An asset with a
Pyth feed keeps that id, so nothing migrates and it can be priced by either account. A long-tail
asset with no Pyth feed uses `sha256("coingecko:" + <CoinGecko id or Solana mint>)`.

**What `update_price` refuses.** A signer other than `oracle_authority` (unset by default: the
default key, nobody), a non-positive price, a publish time in the future, older than
`max_price_age_secs` or older than the price it replaces, a changed exponent, and a move of more
than 15% (`MAX_ORACLE_MOVE_BPS`) against a price younger than 10 minutes. A refused move is an
error with a `PriceMoveRejected` event in the log, never a silent clamp. The confidence band is
`price × oracle_conf_bps` (default 50 bps): CoinGecko publishes none.

**Trust model.** On devnet prices are signed by one key, our oracle authority, from CoinGecko. That
key can move a feed by up to 15% per update, so whoever holds it can misprice deposits and exits
within the bounds above. That is acceptable for test tokens and nothing else. The mainnet build
(`--features mainnet`) compiles `PRICE_FEED_ENABLED = false`: `set_oracle` and `update_price` fail
with `PriceFeedDisabled` and `read_price` treats a `PriceFeed` as `BadOracleOwner`. Mainnet needs
Pyth or Switchboard, or a multi-source oracle with several signers, and an audit of that path
before the flag is touched.

## Build & test

```bash
anchor build          # deployable artifact (SBPF v3) + IDL at target/idl/pot_index.json
./test.sh             # SBPF v0 build + LiteSVM tests (unit + end-to-end)
```

Tests cover: create/finalize/auth, deposit fee split, bounded rebalance (missing close, trade too
large, slippage revert, overshoot, not-overweight), NAV-priced second deposit, in-kind exit with
exit fee, pause semantics, stale and wrong-feed oracle rejection, weights-must-sum, and the
`PriceFeed` oracle (`tests/price_feed.rs`): who may write, stale publish time and posting slot, wrong
feed, the 15% move bound, deposit + rebalance + exit to USDC priced by feeds written in the same
transaction, a Pot mixing Pyth and `PriceFeed` legs, and the mainnet build refusing all of it.

## Layout

```
programs/pot_index/src/
  lib.rs            instruction entrypoints
  state.rs          Config, AssetConfig, Pot, Leg, RebalanceState, PriceFeed
  oracle.rs         price reads (Pyth, PriceFeed), NAV, share math
  instructions/     admin.rs, pot.rs, deposit.rs, exit.rs, rebalance.rs, price_feed.rs
  constants.rs      fees, limits, seeds
  errors.rs         PotError (6000+)
programs/pot_index/tests/pot_flow.rs   LiteSVM end-to-end tests
```
