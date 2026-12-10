//! Program-owned price feeds: the admin names an oracle authority, that key writes `PriceFeed`
//! accounts with `update_price`, and every pricing path reads one like a Pyth update (feed, age,
//! posting slot, confidence). The mainnet build refuses all of it.

mod common;
use common::*;
use pot_index::{
    instructions::price_feed::{OracleUpdated, PriceMoveRejected, PriceUpdated},
    state::PriceFeed,
    PRICE_SEED,
};

const MAINNET: bool = cfg!(feature = "mainnet");

fn feed_key(feed: [u8; 32]) -> Pubkey {
    pda(&[PRICE_SEED, feed.as_ref()])
}

fn set_oracle_ix(w: &World, signer: Pubkey, authority: Pubkey, conf_bps: u16) -> Instruction {
    ix(
        pot_index::instruction::SetOracle { oracle_authority: authority, oracle_conf_bps: conf_bps },
        pot_index::accounts::AdminOnly { admin: signer, config: w.config },
        vec![],
    )
}

fn update_ix_expo(w: &World, authority: Pubkey, feed: [u8; 32], price: i64, expo: i32, publish_time: i64) -> Instruction {
    ix(
        pot_index::instruction::UpdatePrice { feed_id: feed, price, expo, publish_time },
        pot_index::accounts::UpdatePrice { authority, config: w.config, price_feed: feed_key(feed), system_program: SYSTEM },
        vec![],
    )
}

fn update_ix(w: &World, feed: [u8; 32], price: i64, publish_time: i64) -> Instruction {
    update_ix_expo(w, w.keeper.pubkey(), feed, price, -8, publish_time)
}

fn now(w: &World) -> i64 {
    w.svm.get_sysvar::<Clock>().unix_timestamp
}

/// The keeper becomes the oracle authority (0.5% band).
fn oracle_on(w: &mut World) {
    let i = set_oracle_ix(w, w.admin.pubkey(), w.keeper.pubkey(), 50);
    send(&mut w.svm, &[i], &w.admin.insecure_clone(), &[]).unwrap();
}

/// Post one price as the keeper, published 5 seconds ago.
fn post(w: &mut World, feed: [u8; 32], price: i64) -> Result<Vec<String>, String> {
    w.svm.expire_blockhash();
    let i = update_ix(w, feed, price, now(w) - 5);
    send(&mut w.svm, &[i], &w.keeper.insecure_clone(), &[])
}

fn post_both(w: &mut World) {
    post(w, SOL_FEED, SOL_PRICE).unwrap();
    post(w, JUP_FEED, JUP_PRICE).unwrap();
}

/// Point an instruction's price accounts at the PriceFeed PDAs instead of the Pyth accounts.
fn on_feeds(w: &World, mut i: Instruction, sol: bool, jup: bool) -> Instruction {
    for a in i.accounts.iter_mut() {
        if sol && a.pubkey == w.sol_price {
            a.pubkey = feed_key(SOL_FEED);
        } else if jup && a.pubkey == w.jup_price {
            a.pubkey = feed_key(JUP_FEED);
        }
    }
    i
}

fn read_feed(w: &World, feed: [u8; 32]) -> PriceFeed {
    let acc = w.svm.get_account(&feed_key(feed)).unwrap();
    PriceFeed::try_deserialize(&mut &acc.data[..]).unwrap()
}

fn log_lines(err: &str) -> Vec<String> {
    err.lines().map(str::to_string).collect()
}

/// A PriceFeed written straight into the ledger, for builds where `update_price` does not exist.
fn plant_feed(w: &mut World, feed: [u8; 32], price: i64) {
    let clock: Clock = w.svm.get_sysvar();
    let (_, bump) = Pubkey::find_program_address(&[PRICE_SEED, feed.as_ref()], &PROGRAM);
    let p = PriceFeed {
        feed_id: feed,
        price,
        conf: (price / 200) as u64,
        expo: -8,
        publish_time: clock.unix_timestamp - 5,
        posted_slot: clock.slot,
        source: 1,
        bump,
    };
    let mut data = Vec::new();
    p.try_serialize(&mut data).unwrap();
    w.svm
        .set_account(feed_key(feed), RawAccount { lamports: 10_000_000, data, owner: PROGRAM, executable: false, rent_epoch: 0 })
        .unwrap();
}

#[test]
fn mainnet_build_never_accepts_a_price_feed() {
    let (mut w, k) = finalized_pot((6000, 4000));
    plant_feed(&mut w, SOL_FEED, SOL_PRICE);
    plant_feed(&mut w, JUP_FEED, JUP_PRICE);
    let d = on_feeds(&w, deposit_ix(&w, &k, 100_000_000, 0, false), true, true);
    let res = send(&mut w.svm, &[d], &w.user, &[]);
    if !MAINNET {
        // The devnet build reads the same bytes: the layout the program expects is the one planted.
        res.unwrap();
        return;
    }
    let err = res.unwrap_err();
    assert!(err.contains("BadOracleOwner"), "{err}");
    // Neither instruction exists there.
    let admin = w.admin.insecure_clone();
    let err = { let i = set_oracle_ix(&w, admin.pubkey(), w.keeper.pubkey(), 50); send(&mut w.svm, &[i], &admin, &[]) }.unwrap_err();
    assert!(err.contains("PriceFeedDisabled"), "{err}");
    let err = post(&mut w, SOL_FEED, SOL_PRICE).unwrap_err();
    assert!(err.contains("Unauthorized") || err.contains("PriceFeedDisabled"), "{err}");
    // Nor does a PriceFeed register an asset.
    let mint = set_mint(&mut w.svm, 9);
    let err = { let i = register_asset_ix(&w, mint, SOL_FEED, feed_key(SOL_FEED)); send(&mut w.svm, &[i], &admin, &[]) }.unwrap_err();
    assert!(err.contains("BadOracleOwner"), "{err}");
}

#[test]
fn set_oracle_and_update_price_are_gated() {
    if MAINNET {
        return;
    }
    let mut w = setup();
    let admin = w.admin.insecure_clone();
    let stranger = w.user.insecure_clone();
    let keeper = w.keeper.pubkey();

    // A fresh Config has no oracle authority and the default band: nobody can write a price.
    let cfg = read_config(&w);
    assert_eq!((cfg.oracle_authority, cfg.oracle_conf_bps), (Pubkey::default(), 50));
    let err = post(&mut w, SOL_FEED, SOL_PRICE).unwrap_err();
    assert!(err.contains("Unauthorized"), "{err}");

    // Only the admin names the authority; the band is 1 bps to 2%.
    let err = { let i = set_oracle_ix(&w, stranger.pubkey(), stranger.pubkey(), 50); send(&mut w.svm, &[i], &stranger, &[]) }.unwrap_err();
    assert!(err.contains("Unauthorized"), "{err}");
    for bad in [0u16, 201] {
        let err = { let i = set_oracle_ix(&w, admin.pubkey(), keeper, bad); send(&mut w.svm, &[i], &admin, &[]) }.unwrap_err();
        assert!(err.contains("OracleConfOutOfRange"), "{err}");
    }
    let logs = { let i = set_oracle_ix(&w, admin.pubkey(), keeper, 50); send(&mut w.svm, &[i], &admin, &[]) }.unwrap();
    let ev = events::<OracleUpdated>(&logs);
    assert_eq!((ev[0].admin, ev[0].oracle_authority, ev[0].oracle_conf_bps), (admin.pubkey(), keeper, 50));
    w.svm.expire_blockhash();
    let err = { let i = set_oracle_ix(&w, admin.pubkey(), keeper, 50); send(&mut w.svm, &[i], &admin, &[]) }.unwrap_err();
    assert!(err.contains("NothingToUpdate"), "{err}");

    // Only that key writes.
    let t = now(&w) - 5;
    let err = { let i = update_ix_expo(&w, stranger.pubkey(), SOL_FEED, SOL_PRICE, -8, t); send(&mut w.svm, &[i], &stranger, &[]) }.unwrap_err();
    assert!(err.contains("Unauthorized"), "{err}");
    assert!(w.svm.get_account(&feed_key(SOL_FEED)).is_none());

    // Bad inputs on a new feed.
    let kp = w.keeper.insecure_clone();
    for (price, expo, publish, want) in [
        (0, -8, t, "NonPositivePrice"),
        (-1, -8, t, "NonPositivePrice"),
        (SOL_PRICE, -13, t, "BadOracleExpo"),
        (SOL_PRICE, 1, t, "BadOracleExpo"),
        (SOL_PRICE, -8, t + 6, "BadPublishTime"), // one second in the future
        (SOL_PRICE, -8, t - 26, "StalePrice"),    // 31 s old, max age is 30
    ] {
        let err = { let i = update_ix_expo(&w, keeper, SOL_FEED, price, expo, publish); send(&mut w.svm, &[i], &kp, &[]) }.unwrap_err();
        assert!(err.contains(want), "{want}: {err}");
    }

    // A good write: the band is the Config's, the slot is the chain's.
    let logs = post(&mut w, SOL_FEED, SOL_PRICE).unwrap();
    let f = read_feed(&w, SOL_FEED);
    let slot = w.svm.get_sysvar::<Clock>().slot;
    assert_eq!((f.feed_id, f.price, f.conf, f.expo, f.publish_time, f.posted_slot, f.source), (SOL_FEED, SOL_PRICE, 75_000_000, -8, t, slot, 1));
    let ev = events::<PriceUpdated>(&logs);
    assert_eq!((ev[0].feed_id, ev[0].price, ev[0].conf), (SOL_FEED, SOL_PRICE, 75_000_000));

    // Once a feed has a price: same exponent, and publish time never goes back.
    w.svm.expire_blockhash();
    let err = { let i = update_ix_expo(&w, keeper, SOL_FEED, SOL_PRICE / 100, -6, t); send(&mut w.svm, &[i], &kp, &[]) }.unwrap_err();
    assert!(err.contains("BadOracleExpo"), "{err}");
    let err = { let i = update_ix(&w, SOL_FEED, SOL_PRICE, t - 1); send(&mut w.svm, &[i], &kp, &[]) }.unwrap_err();
    assert!(err.contains("BadPublishTime"), "{err}");

    // A new band applies to the next write; the admin can switch the writer off.
    { let i = set_oracle_ix(&w, admin.pubkey(), keeper, 100); send(&mut w.svm, &[i], &admin, &[]) }.unwrap();
    post(&mut w, SOL_FEED, SOL_PRICE).unwrap();
    assert_eq!(read_feed(&w, SOL_FEED).conf, 150_000_000);
    { let i = set_oracle_ix(&w, admin.pubkey(), Pubkey::default(), 100); send(&mut w.svm, &[i], &admin, &[]) }.unwrap();
    let err = post(&mut w, SOL_FEED, SOL_PRICE).unwrap_err();
    assert!(err.contains("Unauthorized"), "{err}");
}

#[test]
fn a_move_above_fifteen_percent_is_rejected_not_clamped() {
    if MAINNET {
        return;
    }
    let mut w = setup();
    oracle_on(&mut w);
    post(&mut w, SOL_FEED, SOL_PRICE).unwrap();

    // +15% exactly passes, a hair more does not, in either direction.
    let up_15 = SOL_PRICE * 115 / 100;
    for bad in [SOL_PRICE * 116 / 100, up_15 + 1, SOL_PRICE * 84 / 100, SOL_PRICE * 85 / 100 - 1] {
        let err = post(&mut w, SOL_FEED, bad).unwrap_err();
        assert!(err.contains("OracleMoveTooLarge"), "{bad}: {err}");
        // The rejection is in the log with both prices; the stored price did not move.
        let ev = events::<PriceMoveRejected>(&log_lines(&err));
        assert_eq!((ev[0].feed_id, ev[0].previous_price, ev[0].price), (SOL_FEED, SOL_PRICE, bad));
        assert_eq!(read_feed(&w, SOL_FEED).price, SOL_PRICE);
    }
    post(&mut w, SOL_FEED, up_15).unwrap();
    assert_eq!(read_feed(&w, SOL_FEED).price, up_15);
    // The bound is against the price being replaced, so it compounds step by step.
    post(&mut w, SOL_FEED, up_15 * 115 / 100).unwrap();
    post(&mut w, SOL_FEED, SOL_PRICE).unwrap_err();

    // Ten minutes without a write: the old price says nothing about the market any more.
    let mut clock: Clock = w.svm.get_sysvar();
    clock.unix_timestamp += 9 * 60;
    w.svm.set_sysvar(&clock);
    let err = post(&mut w, SOL_FEED, SOL_PRICE * 2).unwrap_err();
    assert!(err.contains("OracleMoveTooLarge"), "still inside the window: {err}");
    clock.unix_timestamp += 60;
    w.svm.set_sysvar(&clock);
    post(&mut w, SOL_FEED, SOL_PRICE * 2).unwrap();
    assert_eq!(read_feed(&w, SOL_FEED).price, SOL_PRICE * 2);
}

#[test]
fn a_price_feed_is_read_with_the_pyth_checks() {
    if MAINNET {
        return;
    }
    let (mut w, k) = finalized_pot((6000, 4000));
    oracle_on(&mut w);
    post_both(&mut w);
    let deposit = |w: &mut World, sol: bool, jup: bool| {
        w.svm.expire_blockhash();
        let d = on_feeds(w, deposit_ix(w, &k, 10_000_000, 0, false), sol, jup);
        send(&mut w.svm, &[d], &w.user.insecure_clone(), &[])
    };
    deposit(&mut w, true, true).unwrap();

    // The JUP feed where the SOL leg's price belongs.
    let mut d = deposit_ix(&w, &k, 10_000_000, 0, false);
    for a in d.accounts.iter_mut() {
        if a.pubkey == w.sol_price || a.pubkey == w.jup_price {
            a.pubkey = feed_key(JUP_FEED);
        }
    }
    w.svm.expire_blockhash();
    let err = send(&mut w.svm, &[d], &w.user, &[]).unwrap_err();
    assert!(err.contains("FeedMismatch"), "{err}");

    // Another account of this program is not a price.
    let mut d = deposit_ix(&w, &k, 10_000_000, 0, false);
    for a in d.accounts.iter_mut() {
        if a.pubkey == w.sol_price {
            a.pubkey = w.config;
        }
    }
    let err = send(&mut w.svm, &[d], &w.user, &[]).unwrap_err();
    assert!(err.contains("AccountDiscriminatorMismatch"), "{err}");

    // Published more than max_price_age_secs (30 s) ago.
    let mut clock: Clock = w.svm.get_sysvar();
    clock.unix_timestamp += 26; // 31 s after publish
    w.svm.set_sysvar(&clock);
    let err = deposit(&mut w, true, true).unwrap_err();
    assert!(err.contains("StalePrice"), "{err}");
    post_both(&mut w);
    deposit(&mut w, true, true).unwrap();

    // Fresh publish time, but written more than MAX_POSTED_SLOT_AGE slots ago.
    let mut clock: Clock = w.svm.get_sysvar();
    clock.slot += 151;
    w.svm.set_sysvar(&clock);
    let err = deposit(&mut w, true, true).unwrap_err();
    assert!(err.contains("StalePrice"), "{err}");
    post_both(&mut w);
    deposit(&mut w, true, true).unwrap();

    // The 2% confidence cap applies to a PriceFeed too (planted: `update_price` cannot write one).
    plant_feed(&mut w, SOL_FEED, SOL_PRICE);
    let mut acc = w.svm.get_account(&feed_key(SOL_FEED)).unwrap();
    let mut f = PriceFeed::try_deserialize(&mut &acc.data[..]).unwrap();
    f.conf = (SOL_PRICE / 40) as u64; // 2.5%
    let mut data = Vec::new();
    f.try_serialize(&mut data).unwrap();
    acc.data = data;
    w.svm.set_account(feed_key(SOL_FEED), acc).unwrap();
    let err = deposit(&mut w, true, true).unwrap_err();
    assert!(err.contains("OracleConfidence"), "{err}");
}

#[test]
fn deposit_rebalance_and_exit_to_usdc_priced_by_price_feeds() {
    if MAINNET {
        return;
    }
    let (mut w, k) = finalized_pot((6000, 4000));
    oracle_on(&mut w);
    let user = w.user.pubkey();
    let keeper = w.keeper.pubkey();
    let kp = w.keeper.insecure_clone();
    let t = now(&w) - 5;

    // Deposit: the price writes ride in the same transaction, signed by the oracle authority.
    // The PriceFeed accounts do not exist before it.
    let v = vec![
        update_ix(&w, SOL_FEED, SOL_PRICE, t),
        update_ix(&w, JUP_FEED, JUP_PRICE, t),
        on_feeds(&w, deposit_ix(&w, &k, 1_000_000_000, 0, false), true, true),
    ];
    send(&mut w.svm, &v, &w.user, &[&kp]).unwrap();
    let shares = token_amount(&w.svm, &ata(&user, &k.index_mint));
    assert!((996_990_000..=997_000_000).contains(&shares), "shares {shares}");

    // Rebalance: 200 USDC of cash into SOL. At $150 with the 0.5% band and 1% slippage the Pot
    // wants at least 200 / 150.75 × 0.99 = 1.3134 SOL.
    let keeper_usdc = set_ata(&mut w.svm, &w.usdc, &keeper, 1_000_000_000);
    let keeper_sol = set_ata(&mut w.svm, &w.sol, &keeper, 10_000_000_000);
    let rebalance = |w: &World, sol_in: u64| {
        vec![
            update_ix(w, SOL_FEED, SOL_PRICE, t),
            update_ix(w, JUP_FEED, JUP_PRICE, t),
            on_feeds(w, open_ix(w, &k, u8::MAX, 0, 200_000_000), true, true),
            spl_transfer(&keeper_sol, &k.sol_vault, &keeper, sol_in),
            close_ix(w, &k, 0),
        ]
    };
    w.svm.expire_blockhash();
    let err = { let v = rebalance(&w, 1_300_000_000); send(&mut w.svm, &v, &kp, &[]) }.unwrap_err();
    assert!(err.contains("RebalanceSlippage"), "{err}");
    { let v = rebalance(&w, 1_330_000_000); send(&mut w.svm, &v, &kp, &[]) }.unwrap();
    assert_eq!(token_amount(&w.svm, &k.sol_vault), 1_330_000_000);
    assert_eq!(token_amount(&w.svm, &k.cash_vault), 797_000_000);

    // Exit to USDC: half the shares; the SOL is sold to the market maker in the same transaction.
    let half = shares / 2;
    let user_usdc = ata(&user, &w.usdc);
    let user_sol = ata(&user, &w.sol);
    let usdc_start = token_amount(&w.svm, &user_usdc);
    let cash_out = exit_share(797_000_000, half, shares);
    let sol_out = exit_share(1_330_000_000, half, shares);
    // The SOL at price − conf ($149.25), the 1% slippage band, then the 0.10% conversion fee.
    let legs_value = (sol_out as u128) * ((SOL_PRICE - 75_000_000) as u128) / 10u128.pow(11);
    let min_from_sale = legs_value * 9900 / 10000;
    let conv_fee = (min_from_sale * 10 / 10000) as u64;
    let exit = |w: &World, paid: u64| {
        vec![
            update_ix(w, SOL_FEED, SOL_PRICE, t),
            update_ix(w, JUP_FEED, JUP_PRICE, t),
            on_feeds(w, exit_usdc_open_ix(w, &k, half, 0), true, true),
            spl_transfer(&user_sol, &keeper_sol, &user, sol_out),
            spl_transfer(&keeper_usdc, &user_usdc, &keeper, paid),
            exit_usdc_close_ix(w, &k, user_usdc),
        ]
    };
    w.svm.expire_blockhash();
    let err = { let v = exit(&w, min_from_sale as u64 - 1); send(&mut w.svm, &v, &w.user, &[&kp]) }.unwrap_err();
    assert!(err.contains("RebalanceSlippage"), "{err}");
    let paid = min_from_sale as u64;
    { let v = exit(&w, paid); send(&mut w.svm, &v, &w.user, &[&kp]) }.unwrap();
    assert_eq!(token_amount(&w.svm, &ata(&user, &k.index_mint)), shares - half);
    assert_eq!(token_amount(&w.svm, &user_sol), 0);
    assert_eq!(token_amount(&w.svm, &user_usdc), usdc_start + cash_out + paid - conv_fee);
    assert!(!read_pot(&w.svm, &k.pot).rebalance.open);
}

#[test]
fn a_pot_can_mix_pyth_and_price_feed_legs() {
    if MAINNET {
        return;
    }
    let (mut w, k) = finalized_pot((6000, 4000));
    oracle_on(&mut w);
    post(&mut w, JUP_FEED, JUP_PRICE).unwrap();
    // SOL from Pyth, JUP from the PriceFeed, and the other way round.
    let d = on_feeds(&w, deposit_ix(&w, &k, 500_000_000, 0, false), false, true);
    send(&mut w.svm, &[d], &w.user, &[]).unwrap();
    post(&mut w, SOL_FEED, SOL_PRICE).unwrap();
    let d = on_feeds(&w, deposit_ix(&w, &k, 500_000_000, 0, false), true, false);
    send(&mut w.svm, &[d], &w.user, &[]).unwrap();
    // Both on Pyth still works, untouched.
    w.svm.expire_blockhash();
    let d = deposit_ix(&w, &k, 500_000_000, 0, false);
    send(&mut w.svm, &[d], &w.user, &[]).unwrap();
    assert!(token_amount(&w.svm, &ata(&w.user.pubkey(), &k.index_mint)) > 1_490_000_000);
}

#[test]
fn register_and_update_asset_accept_a_price_feed() {
    if MAINNET {
        return;
    }
    let mut w = setup();
    oracle_on(&mut w);
    let admin = w.admin.insecure_clone();
    // A long-tail asset with no Pyth feed: its id is a hash, its only price a PriceFeed.
    let long_tail: [u8; 32] = [9; 32];
    let mint = set_mint(&mut w.svm, 6);
    // No price yet: the account does not exist.
    let err = { let i = register_asset_ix(&w, mint, long_tail, feed_key(long_tail)); send(&mut w.svm, &[i], &admin, &[]) }.unwrap_err();
    assert!(err.contains("BadOracleOwner"), "{err}");
    post(&mut w, long_tail, 4_200).unwrap(); // $0.000042
    // A price for another feed does not register it.
    let err = { let i = register_asset_ix(&w, mint, long_tail, feed_key(SOL_FEED)); send(&mut w.svm, &[i], &admin, &[]) }.unwrap_err();
    assert!(err.contains("BadOracleOwner") || err.contains("FeedMismatch"), "{err}");
    w.svm.expire_blockhash();
    { let i = register_asset_ix(&w, mint, long_tail, feed_key(long_tail)); send(&mut w.svm, &[i], &admin, &[]) }.unwrap();
    assert_eq!(read_asset(&w, &mint).feed_id, long_tail);

    // Repoint an existing asset to a feed priced by a PriceFeed.
    let other: [u8; 32] = [8; 32];
    post(&mut w, other, SOL_PRICE).unwrap();
    let i = ix(
        pot_index::instruction::UpdateAsset { update: pot_index::instructions::admin::AssetUpdate { enabled: None, feed_id: Some(other) } },
        pot_index::accounts::UpdateAsset {
            admin: admin.pubkey(),
            config: w.config,
            asset: pda(&[ASSET_SEED, w.sol.as_ref()]),
            price_update: Some(feed_key(other)),
        },
        vec![],
    );
    send(&mut w.svm, &[i], &admin, &[]).unwrap();
    assert_eq!(read_asset(&w, &w.sol).feed_id, other);
}
