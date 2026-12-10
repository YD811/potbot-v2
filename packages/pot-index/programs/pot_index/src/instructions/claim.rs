use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint as AnyMint, TokenAccount as AnyTokenAccount, TokenInterface};

use crate::{constants::*, errors::PotError, state::*, token_util};

/// Pay out a `LegClaim` once its leg can move again (issuer unpaused or unfroze). The holder
/// signs; the tokens go to any account of theirs for that mint; the claim account closes and its
/// rent returns to the holder. Never paused, needs no oracle, like `exit`.
#[derive(Accounts)]
pub struct ClaimLeg<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(mut, seeds = [POT_SEED, pot.index_mint.as_ref()], bump = pot.bump)]
    pub pot: Account<'info, Pot>,
    #[account(
        mut,
        close = user,
        seeds = [CLAIM_SEED, pot.key().as_ref(), user.key().as_ref(), mint.key().as_ref()],
        bump = claim.bump,
        constraint = claim.owner == user.key() && claim.pot == pot.key() @ PotError::ClaimMismatch,
    )]
    pub claim: Account<'info, LegClaim>,
    #[account(mint::token_program = token_program)]
    pub mint: InterfaceAccount<'info, AnyMint>,
    #[account(mut)]
    pub vault: InterfaceAccount<'info, AnyTokenAccount>,
    #[account(mut, token::mint = mint, token::authority = user, token::token_program = token_program)]
    pub user_ata: InterfaceAccount<'info, AnyTokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
}

pub fn handle_claim_leg(ctx: Context<ClaimLeg>) -> Result<()> {
    let pot = &ctx.accounts.pot;
    let mint = ctx.accounts.mint.key();
    let idx = pot.legs.iter().position(|l| l.mint == mint).ok_or(PotError::InvalidLeg)?;
    let leg = pot.legs[idx];
    require_keys_eq!(ctx.accounts.vault.key(), leg.vault, PotError::VaultMismatch);
    let amount = ctx.accounts.claim.amount;
    require!(amount > 0 && amount <= leg.claimed, PotError::ClaimMismatch);

    let seeds = pot.seeds();
    token_util::transfer(
        &ctx.accounts.mint.to_account_info(),
        &ctx.accounts.vault.to_account_info(),
        &ctx.accounts.user_ata.to_account_info(),
        &pot.to_account_info(),
        &[&seeds],
        amount,
        leg.decimals,
    )?;

    let pot = &mut ctx.accounts.pot;
    pot.legs[idx].claimed -= amount;
    emit!(LegClaimPaid { pot: pot.key(), user: ctx.accounts.user.key(), mint, amount });
    Ok(())
}

#[event]
pub struct LegClaimPaid {
    pub pot: Pubkey,
    pub user: Pubkey,
    pub mint: Pubkey,
    pub amount: u64,
}
