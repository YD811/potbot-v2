//! Exit straight into one allowlisted asset (SOL via wSOL on mainnet): the same two-instruction
//! "flash exit" as `exit_usdc`, with the payout priced by Pyth instead of fixed at $1.
//!
//! `exit_asset_open` burns the holder's index tokens and pays their share of the USDC cash and of
//! every leg in kind to their own token accounts (exactly as `exit` does). It then records the
//! minimum amount of the payout asset the holder must end up with after selling what they received:
//!
//! - value to convert = cash share (USDC, $1) + every leg that is not the payout asset, at Pyth
//!   price − conf (conservative for the holder's minimum, as in `exit_usdc`);
//! - a leg that already is the payout asset is paid in kind and needs no sale, so it is neither
//!   counted nor charged the conversion fee;
//! - minimum = value × (1 − Pot slippage) converted at the payout's price + conf, plus the 0.10%
//!   conversion fee; the holder may demand a tighter floor with `min_out`.
//!
//! It introspects the transaction and refuses unless a matching `exit_asset_close` for the same
//! Pot, payout mint and payout account follows. Between the two the holder sells (Jupiter on
//! mainnet). `exit_asset_close` checks the payout account grew by at least the minimum and moves
//! the conversion fee, in the payout asset, to the treasury. Under-delivery reverts everything.
//!
//! The window reuses `Pot.rebalance` with its own marker (`EXIT_ASSET_LEG`), so no account layout
//! changes. `exit_usdc_close` and `rebalance_close` refuse this window and `exit_asset_close`
//! refuses theirs.

use anchor_lang::{
    compat::solana_instructions_sysvar::{load_current_index_checked, load_instruction_at_checked},
    prelude::*,
    solana_program::instruction::{get_stack_height, TRANSACTION_LEVEL_STACK_HEIGHT},
    Discriminator,
};
use anchor_spl::token::{self, Burn, Mint, Token, TokenAccount, TransferChecked};

use crate::{constants::*, errors::PotError, oracle, state::*, token_util};

/// remaining_accounts: for each leg i, in order: `[vault_i, pyth_price_update_i, user_ata_i, mint_i]`
/// (same as `exit_usdc_open`).
#[derive(Accounts)]
pub struct ExitAssetOpen<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [POT_SEED, pot.index_mint.as_ref()], bump = pot.bump)]
    pub pot: Box<Account<'info, Pot>>,
    #[account(mut, address = pot.index_mint)]
    pub index_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = index_mint, token::authority = user)]
    pub user_index_ata: Box<Account<'info, TokenAccount>>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(mut, address = pot.cash_vault, token::mint = usdc_mint)]
    pub cash_vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = usdc_mint, token::authority = user)]
    pub user_usdc: Box<Account<'info, TokenAccount>>,
    /// The payout asset must be on the allowlist and enabled; USDC can never be registered, so
    /// this path cannot be used to dodge `exit_usdc`.
    #[account(
        seeds = [ASSET_SEED, payout_mint.key().as_ref()],
        bump = payout_asset.bump,
        constraint = payout_asset.enabled @ PotError::AssetDisabled,
    )]
    pub payout_asset: Box<Account<'info, AssetConfig>>,
    #[account(address = payout_asset.mint)]
    pub payout_mint: Box<Account<'info, Mint>>,
    /// CHECK: Pyth `PriceUpdateV2` for `payout_asset.feed_id`; owner, feed, age and confidence are
    /// checked in `oracle::read_price`.
    pub payout_price_update: UncheckedAccount<'info>,
    /// `mut`: a leg that is the payout asset may be paid into this same account.
    #[account(mut, token::mint = payout_mint, token::authority = user)]
    pub user_payout: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    /// CHECK: Token-2022, needed in the transaction only when a leg is a Token-2022 mint; the
    /// program invoked for a leg is always its mint's owner (token_util::transfer).
    pub token_2022_program: Option<UncheckedAccount<'info>>,
    /// CHECK: the Instructions sysvar, address-checked.
    #[account(address = anchor_lang::compat::solana_instructions_sysvar::ID)]
    pub instructions: UncheckedAccount<'info>,
}

pub fn handle_exit_asset_open<'info>(
    ctx: Context<'info, ExitAssetOpen<'info>>,
    shares: u64,
    min_out: u64,
) -> Result<()> {
    let config = &ctx.accounts.config;
    let pot = &ctx.accounts.pot;
    require!(pot.finalized, PotError::PotNotFinalized);
    let clock = Clock::get()?;
    require!(
        !(pot.rebalance.open && pot.rebalance.slot == clock.slot),
        PotError::RebalanceOpen
    );
    require!(shares > 0, PotError::ZeroShares);
    require!(
        ctx.remaining_accounts.len() == pot.legs.len() * 4,
        PotError::RemainingAccountsMismatch
    );
    let payout_mint = ctx.accounts.payout_mint.key();
    require!(
        ctx.accounts.payout_mint.decimals == ctx.accounts.payout_asset.decimals,
        PotError::TokenMintMismatch
    );

    // --- Transaction introspection: top-level, and a matching close for this Pot, payout mint and
    // payout account follows.
    require!(
        get_stack_height() == TRANSACTION_LEVEL_STACK_HEIGHT,
        PotError::CpiNotAllowed
    );
    let ix_sysvar = ctx.accounts.instructions.to_account_info();
    let current = load_current_index_checked(&ix_sysvar)? as usize;
    let mut found = false;
    let mut i = current + 1;
    loop {
        let ix = match load_instruction_at_checked(i, &ix_sysvar) {
            Ok(ix) => ix,
            Err(_) => break,
        };
        if ix.program_id == crate::ID {
            let disc_ok =
                ix.data.len() >= 8 && ix.data[..8] == *crate::instruction::ExitAssetClose::DISCRIMINATOR;
            // ExitAssetClose account order:
            // [user, config, pot, payout_mint, user_payout, protocol_payout, token_program]
            let keys_ok = ix.accounts.len() >= 5
                && ix.accounts[0].pubkey == ctx.accounts.user.key()
                && ix.accounts[2].pubkey == pot.key()
                && ix.accounts[3].pubkey == payout_mint
                && ix.accounts[4].pubkey == ctx.accounts.user_payout.key();
            require!(disc_ok && keys_ok, PotError::MissingClose);
            found = true;
            break;
        }
        i += 1;
    }
    require!(found, PotError::MissingClose);

    let supply = ctx.accounts.index_mint.supply;
    require!(supply >= shares, PotError::ZeroShares);

    // --- Prices: every leg (price − conf for what the holder sells) and the payout asset.
    let price_accounts: Vec<AccountInfo<'info>> = (0..pot.legs.len())
        .flat_map(|i| {
            [
                ctx.remaining_accounts[i * 4].clone(),
                ctx.remaining_accounts[i * 4 + 1].clone(),
                ctx.remaining_accounts[i * 4 + 3].clone(),
            ]
        })
        .collect();
    let legs = oracle::snapshot_legs(pot, &price_accounts, &clock, config.max_price_age_secs)?;
    let (p_price, p_conf, p_expo) = oracle::read_price(
        &ctx.accounts.payout_price_update.to_account_info(),
        &ctx.accounts.payout_asset.feed_id,
        &clock,
        config.max_price_age_secs,
    )?;
    let p_conf = i64::try_from(p_conf).map_err(|_| PotError::MathOverflow)?;
    // Payout bought at price + conf: fewer tokens for the same dollars, the conservative minimum.
    let payout_price_hi = p_price.checked_add(p_conf).ok_or(PotError::MathOverflow)?;

    // 1. Burn first (user is the authority).
    token::burn(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Burn {
                mint: ctx.accounts.index_mint.to_account_info(),
                from: ctx.accounts.user_index_ata.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        ),
        shares,
    )?;

    let seeds = pot.seeds();
    let signer: &[&[&[u8]]] = &[&seeds];
    let user_key = ctx.accounts.user.key();

    // 2. Cash share to the holder's USDC account; it is sold like any other leg.
    let cash_out = oracle::exit_amount(ctx.accounts.cash_vault.amount, shares, supply)?;
    if cash_out > 0 {
        token::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.cash_vault.to_account_info(),
                    mint: ctx.accounts.usdc_mint.to_account_info(),
                    to: ctx.accounts.user_usdc.to_account_info(),
                    authority: pot.to_account_info(),
                },
                signer,
            ),
            cash_out,
            ctx.accounts.usdc_mint.decimals,
        )?;
    }

    // 3. Every leg in kind; sum what has to be sold. A leg that is the payout asset is already paid.
    let mut value_to_convert: u128 = cash_out as u128;
    let mut payout_in_kind: u64 = 0;
    for (i, leg) in pot.legs.iter().enumerate() {
        let vault_info = &ctx.remaining_accounts[i * 4];
        let user_info = &ctx.remaining_accounts[i * 4 + 2];
        let mint_info = &ctx.remaining_accounts[i * 4 + 3];
        let out = oracle::exit_amount(legs[i].amount, shares, supply)?;
        if out == 0 {
            continue;
        }
        // A leg the issuer has made immovable cannot be sold here: the holder exits in kind
        // (`exit`), where that leg's share becomes a claim.
        require!(!token_util::leg_blocked(mint_info, vault_info, Some(user_info))?, PotError::LegBlocked);
        let user_ata = token_util::token_account_of(user_info)?;
        require_keys_eq!(user_ata.mint, leg.mint, PotError::TokenMintMismatch);
        require_keys_eq!(user_ata.owner, user_key, PotError::TokenOwnerMismatch);
        require_keys_eq!(mint_info.key(), leg.mint, PotError::TokenMintMismatch);
        if leg.mint == payout_mint {
            payout_in_kind = payout_in_kind.checked_add(out).ok_or(PotError::MathOverflow)?;
        } else {
            value_to_convert = value_to_convert
                .checked_add(legs[i].value_of(out, legs[i].price_lo)?)
                .ok_or(PotError::MathOverflow)?;
        }
        token_util::transfer(mint_info, vault_info, user_info, &pot.to_account_info(), signer, out, leg.decimals)?;
    }

    // 4. Minimum payout the sale must produce, in payout base units.
    let after_slip_usd = value_to_convert * ((BPS - pot.slippage_bps as u64) as u128) / (BPS as u128);
    let after_slip = oracle::usd_to_token_amount(
        after_slip_usd,
        ctx.accounts.payout_mint.decimals,
        payout_price_hi,
        p_expo,
    )? as u128;
    let conv_fee = after_slip * (CONVERSION_FEE_BPS as u128) / (BPS as u128);
    // The holder may demand a tighter floor than the Pot's: `close` enforces the larger of the two.
    let holder_floor = (min_out as u128).saturating_sub(payout_in_kind as u128) + conv_fee;
    let min_from_sale = after_slip.max(holder_floor);

    // 5. Record the window. Snapshot the payout account AFTER every transfer above, so a leg paid
    // in kind into it does not count as sale proceeds.
    ctx.accounts.user_payout.reload()?;
    let payout_before = ctx.accounts.user_payout.amount;
    let pot = &mut ctx.accounts.pot;
    pot.rebalance = RebalanceState {
        open: true,
        leg_out: EXIT_ASSET_LEG,
        leg_in: EXIT_ASSET_LEG,
        amount_out: u64::try_from(min_from_sale).map_err(|_| PotError::MathOverflow)?,
        min_in: u64::try_from(conv_fee).map_err(|_| PotError::MathOverflow)?,
        in_vault_before: payout_before,
        slot: clock.slot,
    };
    emit!(ExitAssetOpened {
        pot: pot.key(),
        user: user_key,
        payout_mint,
        shares,
        cash_out,
        payout_in_kind,
        value_to_convert_usd: u64::try_from(value_to_convert).unwrap_or(u64::MAX),
        min_from_sale: pot.rebalance.amount_out,
        conversion_fee: pot.rebalance.min_in,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct ExitAssetClose<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [POT_SEED, pot.index_mint.as_ref()], bump = pot.bump)]
    pub pot: Box<Account<'info, Pot>>,
    /// Bound to the mint recorded by `exit_asset_open` through transaction introspection.
    pub payout_mint: Box<Account<'info, Mint>>,
    /// `dup`: the treasury may redeem its own position, in which case this is also `protocol_payout`.
    #[account(mut, dup, token::mint = payout_mint, token::authority = user)]
    pub user_payout: Box<Account<'info, TokenAccount>>,
    #[account(mut, dup, token::mint = payout_mint, token::authority = config.treasury)]
    pub protocol_payout: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_exit_asset_close(ctx: Context<ExitAssetClose>) -> Result<()> {
    require!(
        get_stack_height() == TRANSACTION_LEVEL_STACK_HEIGHT,
        PotError::CpiNotAllowed
    );
    let pot = &ctx.accounts.pot;
    let st = pot.rebalance;
    require!(st.open && st.leg_out == EXIT_ASSET_LEG, PotError::RebalanceNotOpen);
    let clock = Clock::get()?;
    require!(st.slot == clock.slot, PotError::RebalanceWrongSlot);

    let received = ctx
        .accounts
        .user_payout
        .amount
        .checked_sub(st.in_vault_before)
        .ok_or(PotError::RebalanceSlippage)?;
    require!(received >= st.amount_out, PotError::RebalanceSlippage);

    // Conversion fee: 0.10% of the sale, in the payout asset, from the holder to the treasury.
    if st.min_in > 0 {
        token::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.user_payout.to_account_info(),
                    mint: ctx.accounts.payout_mint.to_account_info(),
                    to: ctx.accounts.protocol_payout.to_account_info(),
                    authority: ctx.accounts.user.to_account_info(),
                },
            ),
            st.min_in,
            ctx.accounts.payout_mint.decimals,
        )?;
    }

    let pot = &mut ctx.accounts.pot;
    pot.rebalance = RebalanceState::default();
    emit!(ExitAssetClosed {
        pot: pot.key(),
        user: ctx.accounts.user.key(),
        payout_mint: ctx.accounts.payout_mint.key(),
        received,
        conversion_fee: st.min_in,
    });
    Ok(())
}

#[event]
pub struct ExitAssetOpened {
    pub pot: Pubkey,
    pub user: Pubkey,
    pub payout_mint: Pubkey,
    pub shares: u64,
    pub cash_out: u64,
    pub payout_in_kind: u64,
    pub value_to_convert_usd: u64,
    pub min_from_sale: u64,
    pub conversion_fee: u64,
}

#[event]
pub struct ExitAssetClosed {
    pub pot: Pubkey,
    pub user: Pubkey,
    pub payout_mint: Pubkey,
    pub received: u64,
    pub conversion_fee: u64,
}
