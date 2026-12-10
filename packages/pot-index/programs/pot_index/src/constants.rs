//! Protocol-wide constants for `pot_index`.
//!
//! Fee rates are protocol constants in the MVP (not per-Pot parameters) so a
//! creator cannot quietly change the economics after people have deposited.

use anchor_lang::prelude::*;

#[constant]
pub const CONFIG_SEED: &[u8] = b"config";
#[constant]
pub const ASSET_SEED: &[u8] = b"asset";
#[constant]
pub const POT_SEED: &[u8] = b"pot";
#[constant]
pub const CLAIM_SEED: &[u8] = b"claim";
/// Program-owned price account. PDA: ["price", feed_id].
#[constant]
pub const PRICE_SEED: &[u8] = b"price";
/// `PriceFeed` accounts are written and read only outside the mainnet build: there a price signed
/// by one key is not an acceptable oracle. Re-enabling it for mainnet is a deliberate code change.
pub const PRICE_FEED_ENABLED: bool = !cfg!(feature = "mainnet");
/// `PriceFeed.source`.
pub const PRICE_SOURCE_COINGECKO: u8 = 1;
/// `Config.oracle_conf_bps` at `init_config` / `migrate_config`: 0.5%.
pub const DEFAULT_ORACLE_CONF_BPS: u16 = 50;
/// `update_price` refuses a price that moved more than this against the one it replaces, while
/// that one is younger than `ORACLE_MOVE_WINDOW_SECS`: a bad tick or a stolen key cannot reprice a
/// Pot in one step.
pub const MAX_ORACLE_MOVE_BPS: u64 = 1_500; // 15%
pub const ORACLE_MOVE_WINDOW_SECS: i64 = 600; // 10 minutes
/// Exponents `update_price` accepts (Pyth uses -8 for most feeds).
pub const MIN_ORACLE_EXPO: i32 = -12;
pub const MAX_ORACLE_EXPO: i32 = 0;

/// `AssetConfig.flags`: issuer powers found on the mint at registration.
pub const ASSET_FLAG_TOKEN_2022: u8 = 1 << 0;
/// The issuer can freeze token accounts (classic freeze authority or Token-2022).
pub const ASSET_FLAG_FREEZABLE: u8 = 1 << 1;
/// Token-2022 Pausable: the issuer can stop every transfer of the token.
pub const ASSET_FLAG_PAUSABLE: u8 = 1 << 2;
/// Token-2022 PermanentDelegate: the issuer can move or burn tokens from any account, a Pot vault included.
pub const ASSET_FLAG_PERMANENT_DELEGATE: u8 = 1 << 3;
/// Token-2022 ScaledUiAmount: balances are scaled by an issuer-set multiplier (splits, dividends).
pub const ASSET_FLAG_SCALED: u8 = 1 << 4;
/// Token-2022 TransferHook present (must be disabled: no program id).
pub const ASSET_FLAG_TRANSFER_HOOK: u8 = 1 << 5;

/// Fixed-point scale for the ScaledUiAmount multiplier.
pub const SCALE_ONE: u128 = 1_000_000_000;

/// Basis points denominator.
pub const BPS: u64 = 10_000;

/// Entry fee taken from every USDC deposit: 0.30%.
pub const ENTRY_FEE_BPS: u64 = 30;
/// Split of the entry fee (in bps of the fee itself).
pub const FEE_SHARE_REFERRER_BPS: u64 = 4_000; // 40%
pub const FEE_SHARE_CREATOR_BPS: u64 = 4_000; // 40%
pub const FEE_SHARE_PROTOCOL_BPS: u64 = 2_000; // 20%

/// Exit fee kept inside the Pot on every burn: 0.50%. It accrues to the holders who stay, so the
/// last holder (burning the whole supply) pays none: see `oracle::exit_amount`.
pub const EXIT_FEE_BPS: u64 = 50;

/// Maximum non-cash legs in a Pot.
pub const MAX_LEGS: usize = 5;
/// Minimum non-cash legs in a Pot.
pub const MIN_LEGS: usize = 2;

/// Index token decimals (matches USDC so 1 share ≈ 1 USD at genesis).
pub const INDEX_DECIMALS: u8 = 6;

/// ERC-4626-style virtual liquidity against first-depositor inflation attacks:
/// the Pot behaves as if a phantom $1 were deposited for 1 index token at genesis.
pub const VIRTUAL_SHARES: u128 = 1_000_000; // 1 index token (6 decimals)
pub const VIRTUAL_ASSETS: u128 = 1_000_000; // $1 in micro-USD

/// Reject oracle prices whose confidence interval is wider than this share of price.
pub const MAX_CONF_BPS: u64 = 200; // 2%

/// Sentinel leg index meaning "the USDC cash leg".
pub const CASH_LEG: u8 = u8::MAX;

/// A Pyth price update account must have been posted within this many slots of the instruction
/// that reads it. Defence in depth only: an old tick can be posted now, so the real tick-shopping
/// window is `max_price_age_secs` (review F1).
pub const MAX_POSTED_SLOT_AGE: u64 = 150; // ~1 minute

/// Marker in `RebalanceState.leg_out` for an open exit-to-USDC window (see instructions::exit_usdc).
pub const EXIT_LEG: u8 = u8::MAX - 1;

/// Marker in `RebalanceState.leg_out` for an open exit-to-asset window (see instructions::exit_asset).
pub const EXIT_ASSET_LEG: u8 = u8::MAX - 2;

/// Conversion fee on what an exit-to-USDC or exit-to-asset sale produces, paid to the protocol treasury.
pub const CONVERSION_FEE_BPS: u64 = 10; // 0.10%

/// Hard upper bound on the oracle age any config may allow. Pyth is a pull oracle: any historical
/// signed update can be posted at any time, so this window is exactly how far back a depositor can
/// shop for a favourable tick. 60 s keeps that smaller than the entry + exit fee hurdle. (Review F1,
/// Oct 11 2026.)
pub const MAX_PRICE_AGE_SECS_LIMIT: u64 = 60;

/// The only USDC mint `init_config` accepts, fixed at build time so the first caller of
/// `init_config` cannot bind the protocol to a look-alike mint (review F4). Build with
/// `--features mainnet` for mainnet; the default is the devnet test USDC the LiteSVM tests use.
#[cfg(feature = "mainnet")]
pub const USDC_MINT: Pubkey = pubkey!("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
#[cfg(not(feature = "mainnet"))]
pub const USDC_MINT: Pubkey = pubkey!("AYLYmXfkfveAAU3gZwjHqFXePi459yumVw4NYJhHVjeN");

/// A proposed admin must accept within this many slots (~1 hour at 400 ms), so a forgotten
/// proposal cannot be accepted months later by whoever holds that key by then.
pub const PENDING_ADMIN_TTL_SLOTS: u64 = 9_000;

/// Minimum deposit so fees can never round to zero: 1 USDC.
pub const MIN_DEPOSIT: u64 = 1_000_000;

/// A leg must deviate from target by at least this share of NAV before it can be traded.
pub const REBALANCE_DEADBAND_BPS: u64 = 50; // 0.5% of NAV
/// Minimum slots between two rebalances of the same Pot (~1 minute).
pub const REBALANCE_COOLDOWN_SLOTS: u64 = 150;

/// Hard limits on creator-chosen rebalance parameters.
pub const MAX_SLIPPAGE_BPS: u16 = 100; // 1%
pub const MAX_TRADE_BPS_LIMIT: u16 = 2_500; // 25% of NAV per trade
