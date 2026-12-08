//! Devnet price oracle: the admin creates a `DevPrice` per feed and names its writer, the writer
//! posts prices, and every pricing path reads it like a Pyth update (feed, age, posting slot,
//! confidence). The mainnet build refuses all of it.

mod common;
use common::*;
use pot_index::DEV_PRICE_SEED;

fn dev_price_key(feed: [u8; 32]) -> Pubkey {
    pda(&[DEV_PRICE_SEED, feed.as_ref()])
}

fn init_ix(config: Pubkey, admin: &Pubkey, feed: [u8; 32], authority: Pubkey) -> Instruction {
    ix(
        pot_index::instruction::DevInitPrice { feed_id: feed, authority },
        pot_index::accounts::DevInitPrice { admin: *admin, config, dev_price: dev_price_key(feed), system_program: SYSTEM },
        vec![],
    )
}

fn post_ix(authority: &Pubkey, feed: [u8; 32], price: i64, conf: u64) -> Instruction {
    ix(
        pot_index::instruction::DevPostPrice { price, conf, expo: -8 },
        pot_index::accounts::DevPostPrice { authority: *authority, dev_price: dev_price_key(feed) },
        vec![],
    )
}

/// Both feeds get a DevPrice written by the keeper.
fn dev_prices(w: &mut World) -> Result<(), String> {
    let admin = w.admin.insecure_clone();
    let keeper = w.keeper.insecure_clone();
    for (feed, price, conf) in [(SOL_FEED, SOL_PRICE, 10_000_000u64), (JUP_FEED, JUP_PRICE, 100_000)] {
        send(&mut w.svm, &[init_ix(w.config, &admin.pubkey(), feed, keeper.pubkey())], &admin, &[])?;
        send(&mut w.svm, &[post_ix(&keeper.pubkey(), feed, price, conf)], &keeper, &[])?;
    }
    Ok(())
}

fn dev_remaining(w: &World, k: &PotKeys) -> Vec<AccountMeta> {
    let mut r = price_remaining(w, k);
    r[1] = AccountMeta::new_readonly(dev_price_key(SOL_FEED), false);
    r[4] = AccountMeta::new_readonly(dev_price_key(JUP_FEED), false);
    r
}

#[test]
fn deposit_and_exit_priced_by_dev_oracle() {
    let (mut w, k) = finalized_pot((6000, 4000));
    if cfg!(feature = "mainnet") {
        let err = dev_prices(&mut w).unwrap_err();
        assert!(err.contains("DevOracleDisabled"), "{err}");
        return;
    }
    dev_prices(&mut w).unwrap();

    let mut d = deposit_ix(&w, &k, 1_000_000_000, 0, false);
    let n = d.accounts.len();
    d.accounts.truncate(n - 6);
    d.accounts.extend(dev_remaining(&w, &k));
    send(&mut w.svm, &[d], &w.user, &[]).unwrap();
    assert!(mint_supply(&w.svm, &k.index_mint) > 0);

    // A DevPrice for the wrong feed is refused.
    let mut bad = deposit_ix(&w, &k, 1_000_000, 0, false);
    let n = bad.accounts.len();
    bad.accounts[n - 5] = AccountMeta::new_readonly(dev_price_key(JUP_FEED), false);
    w.svm.expire_blockhash();
    let err = send(&mut w.svm, &[bad], &w.user, &[]).unwrap_err();
    assert!(err.contains("FeedMismatch"), "{err}");
}

#[test]
fn dev_oracle_auth_and_staleness() {
    let mut w = setup();
    if cfg!(feature = "mainnet") {
        let admin = w.admin.insecure_clone();
        let err = send(&mut w.svm, &[init_ix(w.config, &admin.pubkey(), SOL_FEED, admin.pubkey())], &admin, &[]).unwrap_err();
        assert!(err.contains("DevOracleDisabled"), "{err}");
        return;
    }
    // Only the admin creates a price account.
    let stranger = w.user.insecure_clone();
    let err = send(&mut w.svm, &[init_ix(w.config, &stranger.pubkey(), SOL_FEED, stranger.pubkey())], &stranger, &[]).unwrap_err();
    assert!(err.contains("Unauthorized"), "{err}");
    dev_prices(&mut w).unwrap();

    // Only the named writer posts.
    let err = send(&mut w.svm, &[post_ix(&stranger.pubkey(), SOL_FEED, 1, 0)], &stranger, &[]).unwrap_err();
    assert!(err.contains("Unauthorized"), "{err}");
    // Confidence above 2% is refused where the price is read (register_asset here).
    let keeper = w.keeper.insecure_clone();
    send(&mut w.svm, &[post_ix(&keeper.pubkey(), SOL_FEED, SOL_PRICE, (SOL_PRICE / 10) as u64)], &keeper, &[]).unwrap();
    let mint = set_mint(&mut w.svm, 9);
    let admin = w.admin.insecure_clone();
    let err = { let i = register_asset_ix(&w, mint, SOL_FEED, dev_price_key(SOL_FEED)); send(&mut w.svm, &[i], &admin, &[]) }.unwrap_err();
    assert!(err.contains("OracleConfidence"), "{err}");

    // A fresh price registers an asset.
    w.svm.expire_blockhash();
    send(&mut w.svm, &[post_ix(&keeper.pubkey(), SOL_FEED, SOL_PRICE, 10_000_000)], &keeper, &[]).unwrap();
    { let i = register_asset_ix(&w, mint, SOL_FEED, dev_price_key(SOL_FEED)); send(&mut w.svm, &[i], &admin, &[]) }.unwrap();

    // Not re-posted for longer than the posting window: stale.
    let mint2 = set_mint(&mut w.svm, 9);
    let mut clock: Clock = w.svm.get_sysvar();
    clock.slot += 1_000;
    w.svm.set_sysvar(&clock);
    w.svm.expire_blockhash();
    let err = { let i = register_asset_ix(&w, mint2, SOL_FEED, dev_price_key(SOL_FEED)); send(&mut w.svm, &[i], &admin, &[]) }.unwrap_err();
    assert!(err.contains("StalePrice"), "{err}");
}
