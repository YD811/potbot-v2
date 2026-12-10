use anchor_lang::{
    prelude::*,
    system_program::{self, CreateAccount},
    Discriminator,
};
use anchor_spl::token::{self, Burn, Mint, Token, TokenAccount, TransferChecked};

use crate::{constants::*, errors::PotError, oracle, state::*, token_util};

/// Burn index tokens and receive the proportional share of every leg in kind.
/// No oracle, no swaps, never pausable. The 0.50% exit fee stays in the Pot.
///
/// A leg the issuer has made immovable (Token-2022 pause, a frozen vault or holder account, a
/// switched-on transfer hook) does not stop the exit: the holder's share of that leg is recorded in
/// a `LegClaim` and paid by `claim_leg` once the leg moves again. Every other leg pays now.
///
/// remaining_accounts: for each leg i, in order: `[vault_i, user_ata_i, mint_i]`; then, for each
/// blocked leg that pays something, in leg order, its claim PDA `["claim", pot, user, mint]`.
#[derive(Accounts)]
pub struct Exit<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(mut, seeds = [POT_SEED, pot.index_mint.as_ref()], bump = pot.bump)]
    pub pot: Box<Account<'info, Pot>>,
    #[account(mut, address = pot.index_mint)]
    pub index_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = index_mint, token::authority = user)]
    pub user_index_ata: Box<Account<'info, TokenAccount>>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(mut, address = pot.cash_vault, token::mint = usdc_mint)]
    pub cash_vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = usdc_mint, token::authority = user)]
    pub user_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    /// CHECK: Token-2022, needed in the transaction only when a leg is a Token-2022 mint. The
    /// program invoked for a leg is always its mint's owner (token_util::transfer).
    pub token_2022_program: Option<UncheckedAccount<'info>>,
    /// Pays for claim accounts; only used when a leg is blocked.
    pub system_program: Program<'info, System>,
}

pub fn handle_exit<'info>(
    ctx: Context<'info, Exit<'info>>,
    shares: u64,
    min_usdc_out: u64,
) -> Result<()> {
    let pot = &ctx.accounts.pot;
    require!(pot.finalized, PotError::PotNotFinalized);
    let clock = Clock::get()?;
    require!(
        !(pot.rebalance.open && pot.rebalance.slot == clock.slot),
        PotError::RebalanceOpen
    );
    require!(shares > 0, PotError::ZeroShares);
    let n = pot.legs.len();
    require!(ctx.remaining_accounts.len() >= n * 3, PotError::RemainingAccountsMismatch);

    let supply = ctx.accounts.index_mint.supply;
    require!(supply >= shares, PotError::ZeroShares);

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
    let pot_key = pot.key();
    let pot_info = pot.to_account_info();

    // 2. Cash leg.
    let usdc_out = oracle::exit_amount(ctx.accounts.cash_vault.amount, shares, supply)?;
    require!(usdc_out >= min_usdc_out, PotError::SlippageAssets);
    if usdc_out > 0 {
        token::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.cash_vault.to_account_info(),
                    mint: ctx.accounts.usdc_mint.to_account_info(),
                    to: ctx.accounts.user_usdc.to_account_info(),
                    authority: pot_info.clone(),
                },
                signer,
            ),
            usdc_out,
            ctx.accounts.usdc_mint.decimals,
        )?;
    }

    // 3. Every asset leg, in kind, or as a claim when the leg is blocked. Accounts validated by hand.
    let mut next_claim = n * 3;
    let mut newly_claimed: Vec<(usize, u64)> = Vec::new();
    for (i, leg) in pot.legs.iter().enumerate() {
        let vault_info = &ctx.remaining_accounts[i * 3];
        let user_info = &ctx.remaining_accounts[i * 3 + 1];
        let mint_info = &ctx.remaining_accounts[i * 3 + 2];
        require_keys_eq!(vault_info.key(), leg.vault, PotError::VaultMismatch);
        require_keys_eq!(mint_info.key(), leg.mint, PotError::TokenMintMismatch);
        let vault = token_util::token_account_of(vault_info)?;
        let available = vault.amount.saturating_sub(leg.claimed);
        let out = oracle::exit_amount(available, shares, supply)?;
        if out == 0 {
            // Nothing to pay for this leg (cash not deployed yet): the holder's ATA may not exist,
            // and exit must never fail for an avoidable reason. (Review F7.)
            continue;
        }
        if token_util::leg_blocked(mint_info, vault_info, Some(user_info))? {
            let claim_info = ctx
                .remaining_accounts
                .get(next_claim)
                .ok_or(PotError::MissingClaimAccount)?;
            next_claim += 1;
            add_to_claim(
                claim_info,
                &ctx.accounts.user.to_account_info(),
                &ctx.accounts.system_program.to_account_info(),
                &pot_key,
                &user_key,
                &leg.mint,
                out,
            )?;
            newly_claimed.push((i, out));
            continue;
        }
        let user_ata = token_util::token_account_of(user_info)?;
        require_keys_eq!(user_ata.mint, leg.mint, PotError::TokenMintMismatch);
        require_keys_eq!(user_ata.owner, user_key, PotError::TokenOwnerMismatch);
        token_util::transfer(mint_info, vault_info, user_info, &pot_info, signer, out, leg.decimals)?;
    }

    let pot = &mut ctx.accounts.pot;
    for (i, amount) in newly_claimed.iter() {
        let leg = &mut pot.legs[*i];
        leg.claimed = leg.claimed.checked_add(*amount).ok_or(PotError::MathOverflow)?;
        emit!(LegClaimed { pot: pot_key, user: user_key, mint: leg.mint, amount: *amount });
    }
    emit!(Exited {
        pot: pot_key,
        user: user_key,
        shares,
        usdc_out,
    });
    Ok(())
}

/// Create (holder pays rent) or top up the holder's claim on one leg.
fn add_to_claim<'info>(
    claim_info: &AccountInfo<'info>,
    payer: &AccountInfo<'info>,
    system: &AccountInfo<'info>,
    pot: &Pubkey,
    owner: &Pubkey,
    mint: &Pubkey,
    amount: u64,
) -> Result<()> {
    let (expected, bump) =
        Pubkey::find_program_address(&[CLAIM_SEED, pot.as_ref(), owner.as_ref(), mint.as_ref()], &crate::ID);
    require_keys_eq!(claim_info.key(), expected, PotError::ClaimMismatch);
    let space = 8 + LegClaim::INIT_SPACE;
    if claim_info.owner == &system_program::ID && claim_info.data_is_empty() {
        let rent = Rent::get()?.minimum_balance(space);
        let lamports = claim_info.lamports();
        let bump_seed = [bump];
        let claim_seeds: &[&[u8]] = &[CLAIM_SEED, pot.as_ref(), owner.as_ref(), mint.as_ref(), &bump_seed];
        if lamports == 0 {
            system_program::create_account(
                CpiContext::new_with_signer(
                    system.key(),
                    CreateAccount { from: payer.clone(), to: claim_info.clone() },
                    &[claim_seeds],
                ),
                rent,
                space as u64,
                &crate::ID,
            )?;
        } else {
            // Someone pre-funded the address to grief creation: top up, allocate and assign instead.
            if lamports < rent {
                system_program::transfer(
                    CpiContext::new(
                        system.key(),
                        system_program::Transfer { from: payer.clone(), to: claim_info.clone() },
                    ),
                    rent - lamports,
                )?;
            }
            system_program::allocate(
                CpiContext::new_with_signer(
                    system.key(),
                    system_program::Allocate { account_to_allocate: claim_info.clone() },
                    &[claim_seeds],
                ),
                space as u64,
            )?;
            system_program::assign(
                CpiContext::new_with_signer(
                    system.key(),
                    system_program::Assign { account_to_assign: claim_info.clone() },
                    &[claim_seeds],
                ),
                &crate::ID,
            )?;
        }
        let claim = LegClaim { pot: *pot, owner: *owner, mint: *mint, amount, bump };
        let mut data = claim_info.try_borrow_mut_data()?;
        data[..8].copy_from_slice(LegClaim::DISCRIMINATOR);
        claim.serialize(&mut &mut data[8..])?;
        return Ok(());
    }
    require_keys_eq!(*claim_info.owner, crate::ID, PotError::ClaimMismatch);
    let mut claim = {
        let data = claim_info.try_borrow_data()?;
        LegClaim::try_deserialize(&mut &data[..])?
    };
    require!(
        claim.pot == *pot && claim.owner == *owner && claim.mint == *mint,
        PotError::ClaimMismatch
    );
    claim.amount = claim.amount.checked_add(amount).ok_or(PotError::MathOverflow)?;
    let mut data = claim_info.try_borrow_mut_data()?;
    claim.try_serialize(&mut &mut data[..])?;
    Ok(())
}

#[event]
pub struct Exited {
    pub pot: Pubkey,
    pub user: Pubkey,
    pub shares: u64,
    pub usdc_out: u64,
}

#[event]
pub struct LegClaimed {
    pub pot: Pubkey,
    pub user: Pubkey,
    pub mint: Pubkey,
    pub amount: u64,
}
