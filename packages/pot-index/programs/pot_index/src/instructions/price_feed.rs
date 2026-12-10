//! Program-owned price feeds. Fresh Pyth updates come from Hermes, which needs a paid key, so on
//! devnet one key (`Config.oracle_authority`, the web operator) writes prices from CoinGecko into
//! `PriceFeed` accounts, in the same transaction as the instruction that reads them.
//! `oracle::read_price` treats a `PriceFeed` like a Pyth update. The trust model is that key, which
//! is fine for test tokens only: the mainnet build refuses both instructions and never reads a
//! `PriceFeed` (`PRICE_FEED_ENABLED`).

use anchor_lang::prelude::*;

use crate::{constants::*, errors::PotError, instructions::admin::AdminOnly, state::{Config, PriceFeed}};

/// Admin-only: name the price writer and the confidence band it writes. The default key switches
/// the writer off. The band is capped at what `read_price` accepts, or every read would fail.
pub fn handle_set_oracle(ctx: Context<AdminOnly>, oracle_authority: Pubkey, oracle_conf_bps: u16) -> Result<()> {
    require!(PRICE_FEED_ENABLED, PotError::PriceFeedDisabled);
    require!((1..=MAX_CONF_BPS).contains(&(oracle_conf_bps as u64)), PotError::OracleConfOutOfRange);
    let c = &mut ctx.accounts.config;
    require!(
        (c.oracle_authority, c.oracle_conf_bps) != (oracle_authority, oracle_conf_bps),
        PotError::NothingToUpdate
    );
    c.oracle_authority = oracle_authority;
    c.oracle_conf_bps = oracle_conf_bps;
    emit!(OracleUpdated { admin: c.admin, oracle_authority, oracle_conf_bps });
    Ok(())
}

#[derive(Accounts)]
#[instruction(feed_id: [u8; 32])]
pub struct UpdatePrice<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    // An unset `oracle_authority` is the default key, which nobody can sign for.
    #[account(
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = config.oracle_authority == authority.key() @ PotError::Unauthorized,
    )]
    pub config: Account<'info, Config>,
    #[account(
        init_if_needed,
        payer = authority,
        space = 8 + PriceFeed::INIT_SPACE,
        seeds = [PRICE_SEED, feed_id.as_ref()],
        bump,
    )]
    pub price_feed: Account<'info, PriceFeed>,
    pub system_program: Program<'info, System>,
}

/// The oracle authority writes a price. The caller supplies the source's `publish_time`; the
/// posting slot is the chain's. Refused: a non-positive price, a publish time in the future, older
/// than `max_price_age_secs` or older than the price it replaces, a changed exponent, and a move of
/// more than `MAX_ORACLE_MOVE_BPS` against a price younger than `ORACLE_MOVE_WINDOW_SECS`. A refused
/// move is an error, never a silent clamp: `PriceMoveRejected` is in the transaction log.
pub fn handle_update_price(
    ctx: Context<UpdatePrice>,
    feed_id: [u8; 32],
    price: i64,
    expo: i32,
    publish_time: i64,
) -> Result<()> {
    require!(PRICE_FEED_ENABLED, PotError::PriceFeedDisabled);
    require!(price > 0, PotError::NonPositivePrice);
    require!((MIN_ORACLE_EXPO..=MAX_ORACLE_EXPO).contains(&expo), PotError::BadOracleExpo);
    let clock = Clock::get()?;
    let now = clock.unix_timestamp;
    require!(publish_time <= now, PotError::BadPublishTime);
    require!((now - publish_time) as u64 <= ctx.accounts.config.max_price_age_secs, PotError::StalePrice);

    let p = &mut ctx.accounts.price_feed;
    // `price` is 0 only on a freshly created account.
    if p.price > 0 {
        require!(expo == p.expo, PotError::BadOracleExpo);
        require!(publish_time >= p.publish_time, PotError::BadPublishTime);
        if now.saturating_sub(p.publish_time) < ORACLE_MOVE_WINDOW_SECS {
            let diff = (price as i128 - p.price as i128).unsigned_abs();
            // diff / old > MAX_ORACLE_MOVE_BPS / BPS
            if diff * BPS as u128 > p.price as u128 * MAX_ORACLE_MOVE_BPS as u128 {
                emit!(PriceMoveRejected { feed_id, previous_price: p.price, price, expo, publish_time });
                return err!(PotError::OracleMoveTooLarge);
            }
        }
    }
    let conf = (price as u128) * (ctx.accounts.config.oracle_conf_bps as u128) / (BPS as u128);
    p.feed_id = feed_id;
    p.price = price;
    p.conf = u64::try_from(conf).map_err(|_| PotError::MathOverflow)?;
    p.expo = expo;
    p.publish_time = publish_time;
    p.posted_slot = clock.slot;
    p.source = PRICE_SOURCE_COINGECKO;
    p.bump = ctx.bumps.price_feed;
    emit!(PriceUpdated { feed_id, price, conf: p.conf, expo, publish_time });
    Ok(())
}

#[event]
pub struct OracleUpdated {
    pub admin: Pubkey,
    pub oracle_authority: Pubkey,
    pub oracle_conf_bps: u16,
}

#[event]
pub struct PriceUpdated {
    pub feed_id: [u8; 32],
    pub price: i64,
    pub conf: u64,
    pub expo: i32,
    pub publish_time: i64,
}

#[event]
pub struct PriceMoveRejected {
    pub feed_id: [u8; 32],
    pub previous_price: i64,
    pub price: i64,
    pub expo: i32,
    pub publish_time: i64,
}
