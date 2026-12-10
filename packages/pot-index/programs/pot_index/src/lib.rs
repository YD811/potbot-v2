//! # pot_index — PotBot Portfolios
//!
//! A Pot is a non-custodial basket of Solana assets with target weights. Depositing USDC mints
//! one SPL index token at NAV; burning it returns a proportional share of every asset in kind.
//! There is no withdraw instruction: assets only leave a Pot as a share. Rebalancing is
//! permissionless but bounded on-chain (see `instructions::rebalance`).
//!
//! Built during Colosseum Crypto World's Fair (Sept 14 – Oct 12, 2026).

#![allow(unexpected_cfgs)]

pub mod constants;
pub mod errors;
pub mod instructions;
pub mod oracle;
pub mod state;
pub mod token_util;

use anchor_lang::prelude::*;

pub use constants::*;
pub use errors::*;
pub use instructions::*;
pub use state::*;

declare_id!("GZFpJLLv16nWq6ktVDEbobABKWSxwa5hRTiH1cRWqVAK");

#[program]
pub mod pot_index {
    use super::*;

    // ---- admin
    pub fn init_config(ctx: Context<InitConfig>, treasury: Pubkey, max_price_age_secs: u64) -> Result<()> {
        instructions::admin::handle_init_config(ctx, treasury, max_price_age_secs)
    }
    pub fn set_config(ctx: Context<AdminOnly>, update: ConfigUpdate) -> Result<()> {
        instructions::admin::handle_set_config(ctx, update)
    }
    pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
        instructions::admin::handle_accept_admin(ctx)
    }
    /// One-off: grow an older `Config` to the current layout. Run right after upgrading.
    pub fn migrate_config(ctx: Context<MigrateConfig>) -> Result<()> {
        instructions::admin::handle_migrate_config(ctx)
    }
    pub fn register_asset(ctx: Context<RegisterAsset>, feed_id: [u8; 32]) -> Result<()> {
        instructions::admin::handle_register_asset(ctx, feed_id)
    }
    /// Enable / disable an asset for new legs, or repoint its Pyth feed.
    pub fn update_asset(ctx: Context<UpdateAsset>, update: AssetUpdate) -> Result<()> {
        instructions::admin::handle_update_asset(ctx, update)
    }

    // ---- price feeds (not in the mainnet build)
    /// Admin names the key that writes `PriceFeed` accounts and the confidence band it writes.
    pub fn set_oracle(ctx: Context<AdminOnly>, oracle_authority: Pubkey, oracle_conf_bps: u16) -> Result<()> {
        instructions::price_feed::handle_set_oracle(ctx, oracle_authority, oracle_conf_bps)
    }
    /// The oracle authority writes a price for `feed_id` (creates the account on first use).
    pub fn update_price(ctx: Context<UpdatePrice>, feed_id: [u8; 32], price: i64, expo: i32, publish_time: i64) -> Result<()> {
        instructions::price_feed::handle_update_price(ctx, feed_id, price, expo, publish_time)
    }

    // ---- pot lifecycle (creator)
    pub fn create_pot(ctx: Context<CreatePot>, params: CreatePotParams) -> Result<()> {
        instructions::pot::handle_create_pot(ctx, params)
    }
    pub fn add_leg(ctx: Context<AddLeg>, weight_bps: u16) -> Result<()> {
        instructions::pot::handle_add_leg(ctx, weight_bps)
    }
    pub fn finalize_pot(ctx: Context<CreatorOnly>) -> Result<()> {
        instructions::pot::handle_finalize_pot(ctx)
    }
    pub fn set_pot_params(ctx: Context<CreatorOnly>, update: PotUpdate) -> Result<()> {
        instructions::pot::handle_set_pot_params(ctx, update)
    }

    /// Creator attaches Metaplex token metadata (name/symbol from the Pot, logo via `uri`) to the index mint.
    pub fn set_index_metadata(ctx: Context<SetIndexMetadata>, uri: String) -> Result<()> {
        instructions::pot::handle_set_index_metadata(ctx, uri)
    }

    /// Creator-only: repoint the index token's metadata URI (logo, description, thesis).
    pub fn update_index_metadata(ctx: Context<UpdateIndexMetadata>, uri: String) -> Result<()> {
        instructions::pot::handle_update_index_metadata(ctx, uri)
    }

    // ---- users
    pub fn deposit<'info>(
        ctx: Context<'info, Deposit<'info>>,
        amount: u64,
        min_shares_out: u64,
    ) -> Result<()> {
        instructions::deposit::handle_deposit(ctx, amount, min_shares_out)
    }
    pub fn exit<'info>(
        ctx: Context<'info, Exit<'info>>,
        shares: u64,
        min_usdc_out: u64,
    ) -> Result<()> {
        instructions::exit::handle_exit(ctx, shares, min_usdc_out)
    }

    /// Exit straight to USDC: burn, receive legs in kind, sell them in the same transaction,
    /// `exit_usdc_close` enforces the minimum and takes the conversion fee.
    pub fn exit_usdc_open<'info>(
        ctx: Context<'info, ExitUsdcOpen<'info>>,
        shares: u64,
        min_usdc_out: u64,
    ) -> Result<()> {
        instructions::exit_usdc::handle_exit_usdc_open(ctx, shares, min_usdc_out)
    }
    pub fn exit_usdc_close(ctx: Context<ExitUsdcClose>) -> Result<()> {
        instructions::exit_usdc::handle_exit_usdc_close(ctx)
    }

    /// Exit straight into one allowlisted asset (SOL via wSOL): burn, receive legs and cash in kind,
    /// sell them in the same transaction; `exit_asset_close` enforces the Pyth-priced minimum in the
    /// payout asset and takes the conversion fee in it.
    pub fn exit_asset_open<'info>(
        ctx: Context<'info, ExitAssetOpen<'info>>,
        shares: u64,
        min_out: u64,
    ) -> Result<()> {
        instructions::exit_asset::handle_exit_asset_open(ctx, shares, min_out)
    }
    pub fn exit_asset_close(ctx: Context<ExitAssetClose>) -> Result<()> {
        instructions::exit_asset::handle_exit_asset_close(ctx)
    }

    /// Pay out what an earlier in-kind exit recorded as a claim on a blocked leg (issuer pause or
    /// freeze), once that leg can move again.
    pub fn claim_leg(ctx: Context<ClaimLeg>) -> Result<()> {
        instructions::claim::handle_claim_leg(ctx)
    }

    // ---- keepers (anyone)
    pub fn rebalance_open<'info>(
        ctx: Context<'info, RebalanceOpen<'info>>,
        leg_out: u8,
        leg_in: u8,
        amount_out: u64,
    ) -> Result<()> {
        instructions::rebalance::handle_rebalance_open(ctx, leg_out, leg_in, amount_out)
    }
    pub fn rebalance_close(ctx: Context<RebalanceClose>) -> Result<()> {
        instructions::rebalance::handle_rebalance_close(ctx)
    }
}
