use anchor_lang::prelude::*;

use crate::constants::*;

/// One per protocol. PDA: ["config"].
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    /// Two-step admin transfer: proposed key must call `accept_admin`.
    pub pending_admin: Pubkey,
    /// Wallet that receives the protocol share of entry fees (its USDC ATA is checked at deposit).
    pub treasury: Pubkey,
    pub usdc_mint: Pubkey,
    /// Oldest Pyth price accepted, in seconds.
    pub max_price_age_secs: u64,
    /// Global stop for new Pots, deposits and rebalances. Exits are never paused.
    pub paused: bool,
    pub pot_count: u64,
    pub bump: u8,
    /// Last slot at which `pending_admin` may accept. Appended after `bump` so `migrate_config`
    /// can grow a v1.1 account in place: the old bytes stay where they are, the new field reads 0.
    pub pending_admin_expiry_slot: u64,
    /// The only key `update_price` accepts as signer. The default key (nobody) until the admin
    /// sets one with `set_oracle`. Appended with `oracle_conf_bps` for the same in-place growth.
    pub oracle_authority: Pubkey,
    /// Confidence band written with every `update_price`, in bps of the price: the market data
    /// behind a `PriceFeed` publishes none.
    pub oracle_conf_bps: u16,
}

/// Allowlisted asset. PDA: ["asset", mint].
#[account]
#[derive(InitSpace)]
pub struct AssetConfig {
    pub mint: Pubkey,
    /// Pyth price feed id (32 bytes) quoting this asset in USD.
    pub feed_id: [u8; 32],
    pub decimals: u8,
    pub enabled: bool,
    pub bump: u8,
    /// Token program that owns the mint: classic SPL Token or Token-2022.
    pub token_program: Pubkey,
    /// What the mint's issuer can do, read from its Token-2022 extensions at registration
    /// (`ASSET_FLAG_*`). Disclosure for clients; the program re-reads the mint where it matters.
    pub flags: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, Debug, PartialEq, Eq)]
pub struct Leg {
    pub mint: Pubkey,
    /// Pot-owned ATA holding this asset.
    pub vault: Pubkey,
    pub feed_id: [u8; 32],
    pub weight_bps: u16,
    pub decimals: u8,
    /// Tokens of this leg still in the vault but owed to holders who exited while the leg could not
    /// be moved (issuer pause or freeze). They belong to those holders: NAV and every later exit
    /// count `vault.amount - claimed` only. Paid out by `claim_leg`.
    pub claimed: u64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, Debug, Default, PartialEq, Eq)]
pub struct RebalanceState {
    pub open: bool,
    pub leg_out: u8,
    pub leg_in: u8,
    pub amount_out: u64,
    pub min_in: u64,
    pub in_vault_before: u64,
    pub slot: u64,
}

/// A Pot. PDA: ["pot", index_mint].
#[account]
#[derive(InitSpace)]
pub struct Pot {
    pub creator: Pubkey,
    pub index_mint: Pubkey,
    /// Pot-owned USDC ATA (the cash leg, target weight 0).
    pub cash_vault: Pubkey,
    #[max_len(32)]
    pub name: String,
    #[max_len(10)]
    pub symbol: String,
    #[max_len(5)]
    pub legs: Vec<Leg>,
    /// Weights locked; deposits allowed.
    pub finalized: bool,
    /// Creator-controlled stop for deposits. Exits always work.
    pub paused: bool,
    /// Max NAV in micro-USD after a deposit (0 = no cap).
    pub deposit_cap_usd: u64,
    /// Max adverse price move accepted on a rebalance leg, in bps.
    pub slippage_bps: u16,
    /// Max single rebalance trade as bps of NAV.
    pub max_trade_bps: u16,
    pub rebalance: RebalanceState,
    pub last_rebalance_slot: u64,
    /// USDC deposited, net of the entry fee. Statistics only: nothing in the program reads it.
    pub total_deposits_usd: u64,
    pub created_at: i64,
    pub bump: u8,
}

impl Pot {
    pub fn seeds(&self) -> [&[u8]; 3] {
        [POT_SEED, self.index_mint.as_ref(), std::slice::from_ref(&self.bump)]
    }

    pub fn leg(&self, idx: u8) -> Option<&Leg> {
        self.legs.get(idx as usize)
    }
}

/// What one holder is owed of one leg after exiting while that leg could not be moved.
/// PDA: ["claim", pot, owner, mint].
#[account]
#[derive(InitSpace)]
pub struct LegClaim {
    pub pot: Pubkey,
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub amount: u64,
    pub bump: u8,
}

/// A price written by `Config.oracle_authority` from market data (CoinGecko), so pricing does not
/// depend on a paid Pyth key. `oracle::read_price` reads it with the same feed, age, posting-slot
/// and confidence checks as a Pyth update. The mainnet build never accepts it
/// (`PRICE_FEED_ENABLED`). PDA: ["price", feed_id].
#[account]
#[derive(InitSpace)]
pub struct PriceFeed {
    /// The same 32-byte id `AssetConfig` and `Leg` carry: the asset's Pyth feed id where it has
    /// one, else sha256("coingecko:" + CoinGecko id or Solana mint).
    pub feed_id: [u8; 32],
    /// Same encoding as Pyth: value = price * 10^expo.
    pub price: i64,
    pub conf: u64,
    pub expo: i32,
    pub publish_time: i64,
    pub posted_slot: u64,
    /// `PRICE_SOURCE_*`: where the writer took the price from.
    pub source: u8,
    pub bump: u8,
}
