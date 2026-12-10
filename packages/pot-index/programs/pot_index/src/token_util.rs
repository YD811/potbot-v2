//! Legs on classic SPL Token or Token-2022 (tokenized stocks such as xStocks).
//!
//! The token program of a leg is the owner of its mint and vault; it is never taken from the
//! client. Mints are vetted once at `register_asset` (`check_mint_extensions`) and re-read where
//! the issuer's powers matter at runtime: the ScaledUiAmount multiplier on every valuation, and the
//! pause / freeze / hook state on every exit (`leg_blocked`).

use anchor_lang::prelude::*;
use anchor_spl::{
    token::ID as TOKEN_ID,
    token_2022::{
        spl_token_2022::{
            extension::{
                default_account_state::DefaultAccountState, pausable::PausableConfig,
                scaled_ui_amount::ScaledUiAmountConfig, transfer_hook::TransferHook, BaseStateWithExtensions,
                ExtensionType, StateWithExtensions,
            },
            state::{Account as SplAccount, AccountState, Mint as SplMint},
        },
        ID as TOKEN_2022_ID,
    },
    token_interface::{self, TransferChecked},
};

use crate::{constants::*, errors::PotError};

/// The token program that owns `info` (a mint or a token account): SPL Token or Token-2022.
pub fn token_program_of(info: &AccountInfo) -> Result<Pubkey> {
    let owner = *info.owner;
    require!(owner == TOKEN_ID || owner == TOKEN_2022_ID, PotError::BadTokenProgram);
    Ok(owner)
}

/// Vet a mint for listing. Returns `ASSET_FLAG_*` bits describing the issuer's powers.
///
/// Accepted Token-2022 extensions: metadata and group pointers/data (inert), ScaledUiAmount (priced
/// through the multiplier), Pausable and PermanentDelegate (issuer powers, disclosed through flags;
/// a pause turns exits into claims), TransferHook only while disabled, DefaultAccountState only
/// `Initialized`. Everything else is refused: transfer fees and interest change amounts the Pot
/// accounts for, confidential extensions hide balances, non-transferable and close authority can
/// strand a vault.
pub fn check_mint_extensions(mint_info: &AccountInfo) -> Result<u8> {
    let program = token_program_of(mint_info)?;
    let data = mint_info.try_borrow_data()?;
    let mint = StateWithExtensions::<SplMint>::unpack(&data)?;
    let mut flags = 0u8;
    if mint.base.freeze_authority.is_some() {
        flags |= ASSET_FLAG_FREEZABLE;
    }
    if program == TOKEN_ID {
        return Ok(flags);
    }
    flags |= ASSET_FLAG_TOKEN_2022;
    for ext in mint.get_extension_types()? {
        match ext {
            ExtensionType::MetadataPointer
            | ExtensionType::TokenMetadata
            | ExtensionType::GroupPointer
            | ExtensionType::TokenGroup
            | ExtensionType::GroupMemberPointer
            | ExtensionType::TokenGroupMember => {}
            ExtensionType::ScaledUiAmount => {
                scale_of_mint(&mint, i64::MAX)?;
                scale_of_mint(&mint, i64::MIN)?;
                flags |= ASSET_FLAG_SCALED;
            }
            ExtensionType::Pausable => flags |= ASSET_FLAG_PAUSABLE,
            ExtensionType::PermanentDelegate => flags |= ASSET_FLAG_PERMANENT_DELEGATE,
            ExtensionType::TransferHook => {
                let hook = mint.get_extension::<TransferHook>()?;
                require!(Option::<Pubkey>::from(hook.program_id).is_none(), PotError::UnsupportedExtension);
                flags |= ASSET_FLAG_TRANSFER_HOOK;
            }
            ExtensionType::DefaultAccountState => {
                let d = mint.get_extension::<DefaultAccountState>()?;
                require!(d.state == AccountState::Initialized as u8, PotError::UnsupportedExtension);
            }
            _ => return err!(PotError::UnsupportedExtension),
        }
    }
    Ok(flags)
}

fn scale_of_mint(mint: &StateWithExtensions<SplMint>, now: i64) -> Result<u128> {
    let Ok(cfg) = mint.get_extension::<ScaledUiAmountConfig>() else {
        return Ok(SCALE_ONE);
    };
    let ts: i64 = cfg.new_multiplier_effective_timestamp.into();
    let m: f64 = if now >= ts { cfg.new_multiplier.into() } else { cfg.multiplier.into() };
    require!(m.is_finite() && m > 0.0 && m < 1.0e9, PotError::BadMultiplier);
    let s = (m * SCALE_ONE as f64) as u128;
    require!(s > 0, PotError::BadMultiplier);
    Ok(s)
}

/// The ScaledUiAmount multiplier in force now, in `SCALE_ONE` units (1.0 for every other mint).
/// One raw token unit is `scale / SCALE_ONE` units of the underlying the Pyth feed prices.
pub fn mint_scale(mint_info: &AccountInfo, now: i64) -> Result<u128> {
    if token_program_of(mint_info)? == TOKEN_ID {
        return Ok(SCALE_ONE);
    }
    let data = mint_info.try_borrow_data()?;
    let mint = StateWithExtensions::<SplMint>::unpack(&data)?;
    scale_of_mint(&mint, now)
}

fn account_frozen(info: &AccountInfo) -> Result<bool> {
    if info.data_is_empty() {
        return Ok(false);
    }
    let data = info.try_borrow_data()?;
    let acc = StateWithExtensions::<SplAccount>::unpack(&data)?;
    Ok(acc.base.state == AccountState::Frozen)
}

/// True when the issuer has made this leg immovable right now: mint paused, transfer hook switched
/// on, or the Pot vault or the holder's account frozen. A transfer would fail, so an in-kind exit
/// records a claim instead of failing for everyone.
pub fn leg_blocked(mint_info: &AccountInfo, vault_info: &AccountInfo, user_info: Option<&AccountInfo>) -> Result<bool> {
    if account_frozen(vault_info)? {
        return Ok(true);
    }
    if let Some(u) = user_info {
        if *u.owner == *mint_info.owner && account_frozen(u)? {
            return Ok(true);
        }
    }
    if token_program_of(mint_info)? == TOKEN_ID {
        return Ok(false);
    }
    let data = mint_info.try_borrow_data()?;
    let mint = StateWithExtensions::<SplMint>::unpack(&data)?;
    if let Ok(p) = mint.get_extension::<PausableConfig>() {
        if bool::from(p.paused) {
            return Ok(true);
        }
    }
    if let Ok(h) = mint.get_extension::<TransferHook>() {
        if Option::<Pubkey>::from(h.program_id).is_some() {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Read a token account of either program; checks the owning program matches `program`.
pub fn token_account_of(info: &AccountInfo) -> Result<SplAccount> {
    token_program_of(info)?;
    let data = info.try_borrow_data()?;
    Ok(StateWithExtensions::<SplAccount>::unpack(&data)?.base)
}

/// `transfer_checked` through whichever token program owns the mint.
#[allow(clippy::too_many_arguments)]
pub fn transfer<'info>(
    mint: &AccountInfo<'info>,
    from: &AccountInfo<'info>,
    to: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    signer: &[&[&[u8]]],
    amount: u64,
    decimals: u8,
) -> Result<()> {
    let program = token_program_of(mint)?;
    require_keys_eq!(*from.owner, program, PotError::BadTokenProgram);
    token_interface::transfer_checked(
        CpiContext::new_with_signer(
            program,
            TransferChecked {
                from: from.clone(),
                mint: mint.clone(),
                to: to.clone(),
                authority: authority.clone(),
            },
            signer,
        ),
        amount,
        decimals,
    )
}
