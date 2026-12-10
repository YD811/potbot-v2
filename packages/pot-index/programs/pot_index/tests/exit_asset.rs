//! Exit straight into one allowlisted asset (SOL on mainnet, via wSOL): `exit_asset_open` →
//! holder sells in the same transaction → `exit_asset_close`.

mod common;
use common::*;

const OTHER_FEED: [u8; 32] = [3u8; 32];
const OTHER_PRICE: i64 = 200_00000000; // $200, expo -8, conf 0 below

/// Deposit 1,000 USDC, deploy 200 of it into SOL, leave the rest as cash.
fn funded() -> (World, PotKeys, Pubkey, Pubkey) {
    let mut w = setup();
    let k = create_pot(&mut w, (6000, 4000), 2500);
    let c = w.creator.insecure_clone();
    finalize(&mut w, &k, &c).unwrap();
    let user = w.user.pubkey();
    let keeper = w.keeper.pubkey();
    set_ata(&mut w.svm, &w.usdc, &user, 1_000_000_000);
    set_ata(&mut w.svm, &k.index_mint, &user, 0);
    set_ata(&mut w.svm, &w.sol, &user, 0);
    set_ata(&mut w.svm, &w.jup, &user, 0);
    set_ata(&mut w.svm, &w.usdc, &w.creator.pubkey(), 0);
    set_ata(&mut w.svm, &w.usdc, &w.treasury, 0);
    set_ata(&mut w.svm, &w.sol, &w.treasury, 0);
    { let i = deposit_ix(&w, &k, 1_000_000_000, 0, false); send(&mut w.svm, &[i], &w.user, &[]) }.unwrap();
    let keeper_usdc = set_ata(&mut w.svm, &w.usdc, &keeper, 10_000_000_000);
    let keeper_sol = set_ata(&mut w.svm, &w.sol, &keeper, 100_000_000_000);
    { let v = vec![
            open_ix(&w, &k, u8::MAX, 0, 200_000_000),
            spl_transfer(&keeper_sol, &k.sol_vault, &keeper, 1_340_000_000),
            close_ix(&w, &k, 0),
        ]; send(&mut w.svm, &v, &w.keeper, &[]) }.unwrap();
    advance_slots(&mut w, 5);
    (w, k, keeper_usdc, keeper_sol)
}

/// Payout is SOL, which is also a leg: the SOL leg is paid in kind and not counted as a sale;
/// the cash share is sold for SOL. Checks the minimum, the fee in SOL, and every failure path.
#[test]
fn exit_to_sol_when_sol_is_a_leg() {
    let (mut w, k, keeper_usdc, keeper_sol) = funded();
    let user = w.user.pubkey();
    let keeper = w.keeper.pubkey();
    let user_usdc = ata(&user, &w.usdc);
    let user_sol = ata(&user, &w.sol);
    let protocol_sol = ata(&w.treasury, &w.sol);

    let supply = token_amount(&w.svm, &ata(&user, &k.index_mint));
    let half = supply / 2;
    let cash_out = exit_share(token_amount(&w.svm, &k.cash_vault), half, supply);
    let sol_out = exit_share(token_amount(&w.svm, &k.sol_vault), half, supply);
    // Cash ($1) × (1 − 1% slippage), bought at SOL price + conf ($150.10): micro-USD → lamports.
    let after_slip_usd = (cash_out as u128) * 9900 / 10000;
    let min_sol = after_slip_usd * 10u128.pow(11) / ((SOL_PRICE + 10_000_000) as u128);
    let fee = min_sol * 10 / 10000;
    assert!(fee > 0);
    let usdc_start = token_amount(&w.svm, &user_usdc);
    let sol_start = token_amount(&w.svm, &user_sol);
    let open = |w: &World, shares, min| exit_asset_open_ix(w, &k, w.sol, w.sol_price, user_sol, shares, min);

    // (a) No close → refused.
    let err = { let i = open(&w, half, 0); send(&mut w.svm, &[i], &w.user, &[]) }.unwrap_err();
    assert!(err.contains("MissingClose"), "{err}");
    // (b) Close for another payout account → refused.
    let other_sol = set_ata(&mut w.svm, &w.sol, &w.admin.pubkey(), 0);
    let err = { let v = vec![open(&w, half, 0), exit_asset_close_ix(&w, &k, w.sol, other_sol)]; send(&mut w.svm, &v, &w.user, &[]) }.unwrap_err();
    assert!(err.contains("MissingClose"), "{err}");
    // (c) An exit_usdc_close cannot close this window.
    let err = { let v = vec![open(&w, half, 0), exit_usdc_close_ix(&w, &k, user_usdc)]; send(&mut w.svm, &v, &w.user, &[]) }.unwrap_err();
    assert!(err.contains("MissingClose"), "{err}");

    // (d) Market maker pays one lamport under the minimum → everything reverts. The SOL leg paid in kind does
    // not count toward the minimum.
    let short = min_sol as u64 - 1;
    let err = { let v = vec![
            open(&w, half, 0),
            spl_transfer(&user_usdc, &keeper_usdc, &user, cash_out),
            spl_transfer(&keeper_sol, &user_sol, &keeper, short),
            exit_asset_close_ix(&w, &k, w.sol, user_sol),
        ]; send(&mut w.svm, &v, &w.user, &[&w.keeper.insecure_clone()]) }.unwrap_err();
    assert!(err.contains("RebalanceSlippage"), "{err}");
    assert_eq!(token_amount(&w.svm, &ata(&user, &k.index_mint)), supply);
    assert_eq!(token_amount(&w.svm, &user_sol), sol_start);
    assert!(!read_pot(&w.svm, &k.pot).rebalance.open);

    // (e) Honest fill.
    let paid = min_sol as u64 + 1_000;
    let logs = { let v = vec![
            open(&w, half, 0),
            spl_transfer(&user_usdc, &keeper_usdc, &user, cash_out),
            spl_transfer(&keeper_sol, &user_sol, &keeper, paid),
            exit_asset_close_ix(&w, &k, w.sol, user_sol),
        ]; send(&mut w.svm, &v, &w.user, &[&w.keeper.insecure_clone()]) }.unwrap();
    let opened = events::<pot_index::instructions::exit_asset::ExitAssetOpened>(&logs);
    assert_eq!(opened[0].payout_in_kind, sol_out);
    assert_eq!(opened[0].conversion_fee as u128, fee);
    assert_eq!(token_amount(&w.svm, &ata(&user, &k.index_mint)), supply - half);
    assert_eq!(token_amount(&w.svm, &user_usdc), usdc_start, "cash share was sold, not kept");
    assert_eq!(token_amount(&w.svm, &protocol_sol), fee as u64, "fee in SOL reached the treasury");
    assert_eq!(token_amount(&w.svm, &user_sol), sol_start + sol_out + paid - fee as u64);
    assert!(!read_pot(&w.svm, &k.pot).rebalance.open);

    // (f) Holder's own floor (in SOL, counting the in-kind SOL) is enforced.
    let before = token_amount(&w.svm, &ata(&user, &k.index_mint));
    let err = { let v = vec![open(&w, 1_000_000, u64::MAX / 2), exit_asset_close_ix(&w, &k, w.sol, user_sol)]; send(&mut w.svm, &v, &w.user, &[]) }.unwrap_err();
    assert!(err.contains("RebalanceSlippage"), "{err}");
    assert_eq!(token_amount(&w.svm, &ata(&user, &k.index_mint)), before);

    // (g) A rebalance_close against this window is refused (introspection names the wrong close).
    let err = { let v = vec![open(&w, 1_000_000, 0), close_ix(&w, &k, 0)]; send(&mut w.svm, &v, &w.user, &[&w.keeper.insecure_clone()]) }.unwrap_err();
    assert!(err.contains("MissingClose"), "{err}");

    // In-kind exit still works right after.
    { let i = exit_ix(&w, &k, 1_000_000); send(&mut w.svm, &[i], &w.user, &[]) }.unwrap();
}

/// Payout asset that is not a leg: both the cash share and the SOL leg are sold for it.
#[test]
fn exit_to_asset_outside_the_pot() {
    let (mut w, k, keeper_usdc, keeper_sol) = funded();
    let user = w.user.pubkey();
    let keeper = w.keeper.pubkey();
    let other = set_mint(&mut w.svm, 9);
    let other_price = set_price(&mut w.svm, OTHER_FEED, OTHER_PRICE, 0, NOW - 5);
    let a = w.admin.insecure_clone();
    { let i = register_asset_ix(&w, other, OTHER_FEED, other_price); send(&mut w.svm, &[i], &a, &[]) }.unwrap();
    let user_other = set_ata(&mut w.svm, &other, &user, 0);
    set_ata(&mut w.svm, &other, &w.treasury, 0);
    let keeper_other = set_ata(&mut w.svm, &other, &keeper, 100_000_000_000);
    let user_usdc = ata(&user, &w.usdc);
    let user_sol = ata(&user, &w.sol);

    let supply = token_amount(&w.svm, &ata(&user, &k.index_mint));
    let half = supply / 2;
    let cash_out = exit_share(token_amount(&w.svm, &k.cash_vault), half, supply);
    let sol_out = exit_share(token_amount(&w.svm, &k.sol_vault), half, supply);
    let sol_value = (sol_out as u128) * ((SOL_PRICE - 10_000_000) as u128) / 10u128.pow(11);
    let after_slip_usd = (cash_out as u128 + sol_value) * 9900 / 10000;
    let min_other = after_slip_usd * 10u128.pow(11) / (OTHER_PRICE as u128);
    let fee = min_other * 10 / 10000;
    let paid = (min_other + fee) as u64;

    let v = vec![
        exit_asset_open_ix(&w, &k, other, other_price, user_other, half, 0),
        spl_transfer(&user_usdc, &keeper_usdc, &user, cash_out),
        spl_transfer(&user_sol, &keeper_sol, &user, sol_out),
        spl_transfer(&keeper_other, &user_other, &keeper, paid),
        exit_asset_close_ix(&w, &k, other, user_other),
    ];
    send(&mut w.svm, &v, &w.user, &[&w.keeper.insecure_clone()]).unwrap();
    assert_eq!(token_amount(&w.svm, &user_other), paid - fee as u64);
    assert_eq!(token_amount(&w.svm, &ata(&w.treasury, &other)), fee as u64);

    // Disabled payout asset → refused.
    { let i = update_asset_ix(&w, other, Some(false)); send(&mut w.svm, &[i], &a, &[]) }.unwrap();
    let v = vec![
        exit_asset_open_ix(&w, &k, other, other_price, user_other, 1_000_000, 0),
        exit_asset_close_ix(&w, &k, other, user_other),
    ];
    let err = send(&mut w.svm, &v, &w.user, &[]).unwrap_err();
    assert!(err.contains("AssetDisabled"), "{err}");
}

/// USDC can never be a payout asset here (it cannot be registered), so this path cannot dodge
/// `exit_usdc`'s accounting.
#[test]
fn usdc_is_not_a_payout_asset() {
    let (mut w, k, _, _) = funded();
    let user_usdc = ata(&w.user.pubkey(), &w.usdc);
    let v = vec![
        exit_asset_open_ix(&w, &k, w.usdc, w.sol_price, user_usdc, 1_000_000, 0),
        exit_asset_close_ix(&w, &k, w.usdc, user_usdc),
    ];
    let err = send(&mut w.svm, &v, &w.user, &[]).unwrap_err();
    assert!(err.contains("AccountNotInitialized") || err.contains("3012"), "{err}");
}
