//! Tokenized stocks: a Token-2022 leg with the xStocks extension set (Pausable, PermanentDelegate,
//! ScaledUiAmount, TransferHook disabled). Listing, valuation with the issuer multiplier, rebalance,
//! in-kind exit, and an issuer pause turning the exit into a claim paid later by `claim_leg`.

mod common;
use common::*;

use anchor_spl::token_2022::spl_token_2022::{
    self,
    extension::{pausable, scaled_ui_amount, transfer_fee, transfer_hook, ExtensionType},
    state::Mint as SplMint,
};
use pot_index::{constants::*, instructions::exit::LegClaimed};

const T22: Pubkey = anchor_spl::token_2022::ID;
const STOCK_FEED: [u8; 32] = [7u8; 32];
const STOCK_PRICE: i64 = 200_00000000; // $200 per share, expo -8, conf $0.02
const STOCK_CONF: u64 = 2_000_000;
const STOCK_DECIMALS: u8 = 8;

fn ata22(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[owner.as_ref(), T22.as_ref(), mint.as_ref()], &ATA_PROGRAM).0
}

fn create_ata22_ix(payer: &Pubkey, owner: &Pubkey, mint: &Pubkey) -> Instruction {
    Instruction {
        program_id: ATA_PROGRAM,
        accounts: vec![
            AccountMeta::new(*payer, true),
            AccountMeta::new(ata22(owner, mint), false),
            AccountMeta::new_readonly(*owner, false),
            AccountMeta::new_readonly(*mint, false),
            AccountMeta::new_readonly(SYSTEM, false),
            AccountMeta::new_readonly(T22, false),
        ],
        data: vec![1], // CreateIdempotent
    }
}

/// A Token-2022 mint with the given extensions, `issuer` as mint, pause, multiplier and delegate
/// authority.
fn create_t22_mint(w: &mut World, issuer: &Keypair, exts: &[ExtensionType]) -> Pubkey {
    let mint = Keypair::new();
    let len = ExtensionType::try_calculate_account_len::<SplMint>(exts).unwrap();
    let rent = w.svm.minimum_balance_for_rent_exemption(len);
    let mut ixs = vec![anchor_lang::solana_program::system_instruction::create_account(
        &issuer.pubkey(),
        &mint.pubkey(),
        rent,
        len as u64,
        &T22,
    )];
    for e in exts {
        ixs.push(match e {
            ExtensionType::ScaledUiAmount => {
                scaled_ui_amount::instruction::initialize(&T22, &mint.pubkey(), Some(issuer.pubkey()), 1.0).unwrap()
            }
            ExtensionType::Pausable => pausable::instruction::initialize(&T22, &mint.pubkey(), &issuer.pubkey()).unwrap(),
            ExtensionType::PermanentDelegate => {
                spl_token_2022::instruction::initialize_permanent_delegate(&T22, &mint.pubkey(), &issuer.pubkey()).unwrap()
            }
            ExtensionType::TransferHook => {
                transfer_hook::instruction::initialize(&T22, &mint.pubkey(), Some(issuer.pubkey()), None).unwrap()
            }
            ExtensionType::TransferFeeConfig => transfer_fee::instruction::initialize_transfer_fee_config(
                &T22,
                &mint.pubkey(),
                Some(&issuer.pubkey()),
                Some(&issuer.pubkey()),
                10,
                1_000,
            )
            .unwrap(),
            _ => unreachable!(),
        });
    }
    ixs.push(
        spl_token_2022::instruction::initialize_mint2(&T22, &mint.pubkey(), &issuer.pubkey(), None, STOCK_DECIMALS)
            .unwrap(),
    );
    send(&mut w.svm, &ixs, issuer, &[&mint]).unwrap();
    mint.pubkey()
}

const XSTOCK_EXTS: [ExtensionType; 4] = [
    ExtensionType::ScaledUiAmount,
    ExtensionType::Pausable,
    ExtensionType::PermanentDelegate,
    ExtensionType::TransferHook,
];

fn mint_to(w: &mut World, issuer: &Keypair, mint: &Pubkey, to: &Pubkey, amount: u64) {
    let i = spl_token_2022::instruction::mint_to_checked(&T22, mint, to, &issuer.pubkey(), &[], amount, STOCK_DECIMALS)
        .unwrap();
    send(&mut w.svm, &[i], issuer, &[]).unwrap();
}

struct StockWorld {
    w: World,
    k: PotKeys,
    issuer: Keypair,
    stock: Pubkey,
    stock_price: Pubkey,
}

/// A Pot of SOL (classic) 50% and STOCK (Token-2022, xStocks extensions) 50%, finalized, with
/// 1,000 USDC deposited by `w.user`.
fn stock_pot() -> StockWorld {
    let mut w = setup();
    let issuer = Keypair::new();
    w.svm.airdrop(&issuer.pubkey(), 10_000_000_000).unwrap();
    let stock = create_t22_mint(&mut w, &issuer, &XSTOCK_EXTS);
    let stock_price = set_price(&mut w.svm, STOCK_FEED, STOCK_PRICE, STOCK_CONF, NOW - 5);
    let a = w.admin.insecure_clone();
    { let i = register_asset_ix(&w, stock, STOCK_FEED, stock_price); send(&mut w.svm, &[i], &a, &[]) }.unwrap();

    let (create, index_kp, mut k) = create_pot_ix(&w, pot_params(2500));
    let c = w.creator.insecure_clone();
    send(&mut w.svm, &[create], &c, &[&index_kp]).unwrap();
    { let i = add_leg_ix(&w, &k, w.sol, 5000); send(&mut w.svm, &[i], &c, &[]) }.unwrap();
    k.jup_vault = ata22(&k.pot, &stock);
    let add = ix(
        pot_index::instruction::AddLeg { weight_bps: 5000 },
        pot_index::accounts::AddLeg {
            creator: c.pubkey(),
            pot: k.pot,
            asset: pda(&[ASSET_SEED, stock.as_ref()]),
            mint: stock,
            vault: k.jup_vault,
            token_program: T22,
            associated_token_program: ATA_PROGRAM,
            system_program: SYSTEM,
        },
        vec![],
    );
    send(&mut w.svm, &[add], &c, &[]).unwrap();
    finalize(&mut w, &k, &c).unwrap();

    // From here the common helpers treat STOCK as the second leg.
    w.jup = stock;
    w.jup_price = stock_price;
    let user = w.user.pubkey();
    set_ata(&mut w.svm, &w.usdc, &user, 10_000_000_000);
    set_ata(&mut w.svm, &k.index_mint, &user, 0);
    set_ata(&mut w.svm, &w.sol, &user, 0);
    set_ata(&mut w.svm, &w.usdc, &w.creator.pubkey(), 0);
    set_ata(&mut w.svm, &w.usdc, &w.treasury, 0);
    { let i = deposit_ix(&w, &k, 1_000_000_000, 0, false); send(&mut w.svm, &[i], &w.user, &[]) }.unwrap();
    StockWorld { w, k, issuer, stock, stock_price }
}

fn refresh_prices(s: &mut StockWorld, slots: u64) {
    advance_slots(&mut s.w, slots);
    write_price(&mut s.w.svm, s.stock_price, STOCK_FEED, STOCK_PRICE, STOCK_CONF, NOW - 5);
}

/// In-kind exit for `w.user` with Token-2022-aware accounts, plus optional trailing claim PDAs.
fn exit_t22_ix(s: &StockWorld, shares: u64, claims: &[Pubkey]) -> Instruction {
    let w = &s.w;
    let user = w.user.pubkey();
    let mut rem = vec![
        AccountMeta::new(s.k.sol_vault, false),
        AccountMeta::new(ata(&user, &w.sol), false),
        AccountMeta::new_readonly(w.sol, false),
        AccountMeta::new(s.k.jup_vault, false),
        AccountMeta::new(ata22(&user, &s.stock), false),
        AccountMeta::new_readonly(s.stock, false),
    ];
    rem.extend(claims.iter().map(|c| AccountMeta::new(*c, false)));
    ix(
        pot_index::instruction::Exit { shares, min_usdc_out: 0 },
        pot_index::accounts::Exit {
            user,
            pot: s.k.pot,
            index_mint: s.k.index_mint,
            user_index_ata: ata(&user, &s.k.index_mint),
            usdc_mint: w.usdc,
            cash_vault: s.k.cash_vault,
            user_usdc: ata(&user, &w.usdc),
            token_program: TOKEN,
            token_2022_program: Some(T22),
            system_program: SYSTEM,
        },
        rem,
    )
}

fn claim_pda(s: &StockWorld) -> Pubkey {
    let user = s.w.user.pubkey();
    pda(&[CLAIM_SEED, s.k.pot.as_ref(), user.as_ref(), s.stock.as_ref()])
}

#[test]
fn xstock_mint_is_listed_with_its_issuer_powers() {
    let s = stock_pot();
    let a = read_asset(&s.w, &s.stock);
    assert_eq!(a.token_program, T22);
    assert_eq!(
        a.flags,
        ASSET_FLAG_TOKEN_2022
            | ASSET_FLAG_PAUSABLE
            | ASSET_FLAG_PERMANENT_DELEGATE
            | ASSET_FLAG_SCALED
            | ASSET_FLAG_TRANSFER_HOOK
    );
    // The vault is the Pot's Token-2022 associated account.
    assert_eq!(s.w.svm.get_account(&s.k.jup_vault).unwrap().owner, T22);
}

#[test]
fn transfer_fee_and_live_hook_mints_are_refused() {
    let mut w = setup();
    let issuer = Keypair::new();
    w.svm.airdrop(&issuer.pubkey(), 10_000_000_000).unwrap();
    let fee_mint = create_t22_mint(&mut w, &issuer, &[ExtensionType::TransferFeeConfig]);
    let price = set_price(&mut w.svm, STOCK_FEED, STOCK_PRICE, STOCK_CONF, NOW - 5);
    let a = w.admin.insecure_clone();
    let err = { let i = register_asset_ix(&w, fee_mint, STOCK_FEED, price); send(&mut w.svm, &[i], &a, &[]) }.unwrap_err();
    assert!(err.contains("UnsupportedExtension"), "{err}");

    // A hook that is switched on.
    let hooked = create_t22_mint(&mut w, &issuer, &[ExtensionType::TransferHook]);
    let on = transfer_hook::instruction::update(&T22, &hooked, &issuer.pubkey(), &[], Some(Keypair::new().pubkey())).unwrap();
    send(&mut w.svm, &[on], &issuer, &[]).unwrap();
    let err = { let i = register_asset_ix(&w, hooked, STOCK_FEED, price); send(&mut w.svm, &[i], &a, &[]) }.unwrap_err();
    assert!(err.contains("UnsupportedExtension"), "{err}");
}

/// Cash → STOCK through a keeper, then the issuer doubles the multiplier (a 2-for-1 split): the
/// Pot's STOCK is worth twice as much, so a new deposit gets half the shares per dollar on that part.
#[test]
fn rebalance_into_a_stock_and_the_split_multiplier_prices_it() {
    let mut s = stock_pot();
    let keeper = s.w.keeper.pubkey();
    // Keeper deploys 200 USDC into 1 share (≈ $200 at mid; min_in is priced at mid − 1% for cash).
    set_ata(&mut s.w.svm, &s.w.usdc, &keeper, 0);
    let keeper_stock = ata22(&keeper, &s.stock);
    let iss = s.issuer.insecure_clone();
    { let i = create_ata22_ix(&iss.pubkey(), &keeper, &s.stock); send(&mut s.w.svm, &[i], &iss, &[]) }.unwrap();
    mint_to(&mut s.w, &iss, &s.stock, &keeper_stock, 10 * 100_000_000);
    let open = open_ix(&s.w, &s.k, u8::MAX, 1, 200_000_000);
    let pay = spl_token_2022::instruction::transfer_checked(
        &T22, &keeper_stock, &s.stock, &s.k.jup_vault, &keeper, &[], 100_000_000, STOCK_DECIMALS,
    )
    .unwrap();
    let close = close_ix(&s.w, &s.k, 1);
    send(&mut s.w.svm, &[open, pay, close], &s.w.keeper.insecure_clone(), &[]).unwrap();
    assert_eq!(token_amount(&s.w.svm, &s.k.jup_vault), 100_000_000);

    // NAV before the split: 800 cash + 1 share × $200.02 (price + conf) = $1000.02.
    refresh_prices(&mut s, 5);
    let logs = { let i = deposit_ix(&s.w, &s.k, 1_000_000, 0, false); send(&mut s.w.svm, &[i], &s.w.user, &[]) }.unwrap();
    let nav1 = events::<pot_index::instructions::deposit::Deposited>(&logs)[0].nav_before;
    // 2-for-1 split, effective now: the same raw balance is 2 shares.
    let split = scaled_ui_amount::instruction::update_multiplier(&T22, &s.stock, &iss.pubkey(), &[], 2.0, 0).unwrap();
    send(&mut s.w.svm, &[split], &iss, &[]).unwrap();
    refresh_prices(&mut s, 1);
    let logs = { let i = deposit_ix(&s.w, &s.k, 1_000_000, 0, false); send(&mut s.w.svm, &[i], &s.w.user, &[]) }.unwrap();
    let nav2 = events::<pot_index::instructions::deposit::Deposited>(&logs)[0].nav_before;
    let stock_value = 200_020_000u64; // 1 share at price + conf, micro-USD
    assert_eq!(nav2 - nav1, 1_000_000 - 3_000 + stock_value, "the split doubled the stock leg's value");
}

/// The issuer pauses the stock: an in-kind exit still pays SOL and USDC now and records the stock
/// share as a claim; exit to USDC refuses; after resume, `claim_leg` pays it and closes the claim.
#[test]
fn paused_stock_becomes_a_claim_paid_after_resume() {
    let mut s = stock_pot();
    let iss = s.issuer.insecure_clone();
    let user = s.w.user.pubkey();
    // The Pot holds 2 shares of STOCK and 1 SOL besides its cash.
    mint_to(&mut s.w, &iss, &s.stock, &s.k.jup_vault.clone(), 200_000_000);
    set_ata(&mut s.w.svm, &s.w.sol, &s.k.pot, 1_000_000_000);
    { let i = create_ata22_ix(&user, &user, &s.stock); send(&mut s.w.svm, &[i], &s.w.user, &[]) }.unwrap();

    let pause = pausable::instruction::pause(&T22, &s.stock, &iss.pubkey(), &[]).unwrap();
    send(&mut s.w.svm, &[pause], &iss, &[]).unwrap();

    let supply = token_amount(&s.w.svm, &ata(&user, &s.k.index_mint));
    let half = supply / 2;
    let stock_out = exit_share(200_000_000, half, supply);
    let sol_out = exit_share(1_000_000_000, half, supply);

    // Exit to USDC cannot sell a paused leg.
    refresh_prices(&mut s, 1);
    let mut eu = exit_usdc_open_ix(&s.w, &s.k, half, 0);
    let n = eu.accounts.len();
    eu.accounts[n - 2] = AccountMeta::new(ata22(&user, &s.stock), false);
    // Optional `token_2022_program`: the helper passes the placeholder (program id); name Token-2022.
    let slot = eu.accounts.iter().position(|m| m.pubkey == PROGRAM).unwrap();
    eu.accounts[slot] = AccountMeta::new_readonly(T22, false);
    let eu_close = exit_usdc_close_ix(&s.w, &s.k, ata(&user, &s.w.usdc));
    let err = send(&mut s.w.svm, &[eu, eu_close], &s.w.user, &[]).unwrap_err();
    assert!(err.contains("LegBlocked"), "{err}");

    // In kind without the claim account: refused, nothing burned.
    let err = { let i = exit_t22_ix(&s, half, &[]); send(&mut s.w.svm, &[i], &s.w.user, &[]) }.unwrap_err();
    assert!(err.contains("MissingClaimAccount"), "{err}");
    // A claim account for someone else: refused.
    let wrong = pda(&[CLAIM_SEED, s.k.pot.as_ref(), s.w.admin.pubkey().as_ref(), s.stock.as_ref()]);
    let err = { let i = exit_t22_ix(&s, half, &[wrong]); send(&mut s.w.svm, &[i], &s.w.user, &[]) }.unwrap_err();
    assert!(err.contains("ClaimMismatch"), "{err}");

    // With it: SOL paid now, STOCK recorded.
    let claim = claim_pda(&s);
    let logs = { let i = exit_t22_ix(&s, half, &[claim]); send(&mut s.w.svm, &[i], &s.w.user, &[]) }.unwrap();
    assert_eq!(events::<LegClaimed>(&logs)[0].amount, stock_out);
    assert_eq!(token_amount(&s.w.svm, &ata(&user, &s.w.sol)), sol_out);
    assert_eq!(token_amount(&s.w.svm, &ata22(&user, &s.stock)), 0);
    assert_eq!(token_amount(&s.w.svm, &s.k.jup_vault), 200_000_000, "claimed stock stays in the vault");
    let pot = read_pot(&s.w.svm, &s.k.pot);
    assert_eq!(pot.legs[1].claimed, stock_out);
    let c = LegClaim::try_deserialize(&mut &s.w.svm.get_account(&claim).unwrap().data[..]).unwrap();
    assert_eq!((c.owner, c.mint, c.amount), (user, s.stock, stock_out));

    // A second exit while still paused tops the same claim up; it pays from the unclaimed balance.
    let supply2 = token_amount(&s.w.svm, &ata(&user, &s.k.index_mint));
    let more = exit_share(200_000_000 - stock_out, 1_000_000, supply2);
    { let i = exit_t22_ix(&s, 1_000_000, &[claim]); send(&mut s.w.svm, &[i], &s.w.user, &[]) }.unwrap();
    let c = LegClaim::try_deserialize(&mut &s.w.svm.get_account(&claim).unwrap().data[..]).unwrap();
    assert_eq!(c.amount, stock_out + more);

    // Claim before resume: the transfer is refused by Token-2022, nothing changes.
    let claim_ix = ix(
        pot_index::instruction::ClaimLeg {},
        pot_index::accounts::ClaimLeg {
            user,
            pot: s.k.pot,
            claim,
            mint: s.stock,
            vault: s.k.jup_vault,
            user_ata: ata22(&user, &s.stock),
            token_program: T22,
        },
        vec![],
    );
    assert!(send(&mut s.w.svm, &[claim_ix.clone()], &s.w.user, &[]).is_err());

    // Resume, then claim: paid in full, claim closed, leg.claimed back to 0.
    let resume = pausable::instruction::resume(&T22, &s.stock, &iss.pubkey(), &[]).unwrap();
    send(&mut s.w.svm, &[resume], &iss, &[]).unwrap();
    s.w.svm.expire_blockhash();
    send(&mut s.w.svm, &[claim_ix], &s.w.user, &[]).unwrap();
    assert_eq!(token_amount(&s.w.svm, &ata22(&user, &s.stock)), stock_out + more);
    assert!(s.w.svm.get_account(&claim).map(|a| a.lamports == 0).unwrap_or(true), "claim closed");
    assert_eq!(read_pot(&s.w.svm, &s.k.pot).legs[1].claimed, 0);

    // Normal in-kind exit of the rest works and pays stock directly.
    let rest = token_amount(&s.w.svm, &ata(&user, &s.k.index_mint));
    { let i = exit_t22_ix(&s, rest, &[]); send(&mut s.w.svm, &[i], &s.w.user, &[]) }.unwrap();
    assert_eq!(token_amount(&s.w.svm, &s.k.jup_vault), 0, "last holder takes the whole unclaimed balance");
}

/// A classic leg whose Pot vault the issuer froze: same path, the SOL share becomes a claim and
/// the other legs pay now.
#[test]
fn frozen_classic_vault_becomes_a_claim() {
    let mut s = stock_pot();
    let user = s.w.user.pubkey();
    set_ata(&mut s.w.svm, &s.w.sol, &s.k.pot, 1_000_000_000);
    let mut acc = s.w.svm.get_account(&s.k.sol_vault).unwrap();
    acc.data[108] = 2; // AccountState::Frozen
    s.w.svm.set_account(s.k.sol_vault, acc).unwrap();
    { let i = create_ata22_ix(&user, &user, &s.stock); send(&mut s.w.svm, &[i], &s.w.user, &[]) }.unwrap();

    let supply = token_amount(&s.w.svm, &ata(&user, &s.k.index_mint));
    let half = supply / 2;
    let err = { let i = exit_t22_ix(&s, half, &[]); send(&mut s.w.svm, &[i], &s.w.user, &[]) }.unwrap_err();
    assert!(err.contains("MissingClaimAccount"), "{err}");
    let claim = pda(&[CLAIM_SEED, s.k.pot.as_ref(), user.as_ref(), s.w.sol.as_ref()]);
    { let i = exit_t22_ix(&s, half, &[claim]); send(&mut s.w.svm, &[i], &s.w.user, &[]) }.unwrap();
    let pot = read_pot(&s.w.svm, &s.k.pot);
    assert_eq!(pot.legs[0].claimed, exit_share(1_000_000_000, half, supply));
    assert_eq!(token_amount(&s.w.svm, &ata(&user, &s.w.sol)), 0);
}
