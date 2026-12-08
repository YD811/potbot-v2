//! Devnet-only price oracle. Pyth Hermes needs a paid key since the Pyth Core upgrade, so on devnet
//! the keeper writes prices from public market data (CoinGecko, Jupiter) into `DevPrice` accounts.
//! The mainnet build refuses both instructions and never reads a `DevPrice` (DEV_ORACLE_ENABLED).

use anchor_lang::prelude::*;

use crate::{constants::*, errors::PotError, state::{Config, DevPrice}};

#[derive(Accounts)]
#[instruction(feed_id: [u8; 32])]
pub struct DevInitPrice<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ PotError::Unauthorized)]
    pub config: Account<'info, Config>,
    #[account(
        init_if_needed,
        payer = admin,
        space = 8 + DevPrice::INIT_SPACE,
        seeds = [DEV_PRICE_SEED, feed_id.as_ref()],
        bump,
    )]
    pub dev_price: Account<'info, DevPrice>,
    pub system_program: Program<'info, System>,
}

/// Admin creates the price account for a feed and names the key allowed to write it.
/// Running it again only changes the writer.
pub fn handle_dev_init_price(ctx: Context<DevInitPrice>, feed_id: [u8; 32], authority: Pubkey) -> Result<()> {
    require!(DEV_ORACLE_ENABLED, PotError::DevOracleDisabled);
    let p = &mut ctx.accounts.dev_price;
    p.feed_id = feed_id;
    p.authority = authority;
    p.bump = ctx.bumps.dev_price;
    Ok(())
}

#[derive(Accounts)]
pub struct DevPostPrice<'info> {
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority @ PotError::Unauthorized)]
    pub dev_price: Account<'info, DevPrice>,
}

/// The writer posts a price; publish time and slot are the chain's, not the caller's.
pub fn handle_dev_post_price(ctx: Context<DevPostPrice>, price: i64, conf: u64, expo: i32) -> Result<()> {
    require!(DEV_ORACLE_ENABLED, PotError::DevOracleDisabled);
    require!(price > 0, PotError::NonPositivePrice);
    let clock = Clock::get()?;
    let p = &mut ctx.accounts.dev_price;
    p.price = price;
    p.conf = conf;
    p.expo = expo;
    p.publish_time = clock.unix_timestamp;
    p.posted_slot = clock.slot;
    Ok(())
}
