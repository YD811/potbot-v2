use anchor_lang::prelude::*;

#[error_code]
pub enum PotError {
    #[msg("Unauthorized")]
    Unauthorized, // 6000
    #[msg("Protocol is paused")]
    ProtocolPaused,
    #[msg("Pot deposits are paused")]
    PotPaused,
    #[msg("Pot is not finalized yet")]
    PotNotFinalized,
    #[msg("Pot is already finalized")]
    PotAlreadyFinalized,
    #[msg("Too many legs")]
    TooManyLegs, // 6005
    #[msg("Too few legs")]
    TooFewLegs,
    #[msg("Weights must sum to 10000 bps")]
    WeightsDoNotSum,
    #[msg("Weight must be between 1 and 10000 bps")]
    InvalidWeight,
    #[msg("Asset already in this Pot")]
    DuplicateLeg,
    #[msg("Asset is not enabled")]
    AssetDisabled, // 6010
    #[msg("Name or symbol too long")]
    NameTooLong,
    #[msg("Invalid pot parameters")]
    InvalidParams,
    #[msg("Wrong number of remaining accounts")]
    RemainingAccountsMismatch,
    #[msg("Vault account does not match the leg")]
    VaultMismatch,
    #[msg("Price account is not owned by the Pyth receiver")]
    BadOracleOwner, // 6015
    #[msg("Oracle price is stale or unavailable")]
    StalePrice,
    #[msg("Oracle confidence too wide")]
    OracleConfidence,
    #[msg("Oracle price is not positive")]
    NonPositivePrice,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Deposit below minimum")]
    DepositTooSmall, // 6020
    #[msg("Deposit would exceed the Pot cap")]
    DepositCapExceeded,
    #[msg("Fewer shares than min_shares_out")]
    SlippageShares,
    #[msg("Fewer assets than min_assets_out")]
    SlippageAssets,
    #[msg("Nothing to redeem")]
    ZeroShares,
    #[msg("Referrer cannot be the depositor")]
    SelfReferral, // 6025
    #[msg("Token account owner mismatch")]
    TokenOwnerMismatch,
    #[msg("Token account mint mismatch")]
    TokenMintMismatch,
    #[msg("A rebalance is already open")]
    RebalanceOpen,
    #[msg("No rebalance is open")]
    RebalanceNotOpen,
    #[msg("Rebalance must be opened and closed in the same transaction")]
    RebalanceWrongSlot, // 6030
    #[msg("Instruction must be called at transaction level, not via CPI")]
    CpiNotAllowed,
    #[msg("rebalance_close must follow rebalance_open in the same transaction")]
    MissingClose,
    #[msg("Invalid leg index")]
    InvalidLeg,
    #[msg("Leg is not overweight; nothing to sell")]
    NotOverweight,
    #[msg("Trade would push the sold leg below its target")]
    OvershootOut, // 6035
    #[msg("Trade would push the bought leg above its target")]
    OvershootIn,
    #[msg("Trade exceeds max_trade_bps of NAV")]
    TradeTooLarge,
    #[msg("Received less than min_in")]
    RebalanceSlippage,
    #[msg("Zero amount")]
    ZeroAmount,
    #[msg("Leg count mismatch")]
    LegCountMismatch, // 6040
    #[msg("Leg is within the rebalance deadband")]
    WithinDeadband,
    #[msg("Rebalance cooldown has not elapsed")]
    Cooldown,
    #[msg("max_price_age_secs must be between 1 and the protocol limit")]
    PriceAgeOutOfRange,
    #[msg("Not the USDC mint this build accepts")]
    BadUsdcMint,
    #[msg("No pending admin, or signer is not the pending admin")]
    NotPendingAdmin, // 6045
    #[msg("Update changes nothing")]
    NothingToUpdate,
    #[msg("Admin proposal expired; propose again")]
    PendingAdminExpired,
    #[msg("A feed change needs a price update account for the new feed")]
    MissingPriceUpdate,
    #[msg("Config is already in the current layout")]
    ConfigAlreadyMigrated,
    #[msg("Signer is not the program upgrade authority")]
    NotUpgradeAuthority, // 6050
    #[msg("Unused since v2: freezable mints are listed and a frozen leg becomes a claim on exit")]
    FreezableMint,
    #[msg("Amount exceeds the vault balance")]
    InsufficientVaultBalance,
    #[msg("Mint uses a Token-2022 extension the Pot cannot hold safely")]
    UnsupportedExtension, // 6053
    #[msg("A leg cannot move right now (issuer pause, freeze or transfer hook); exit in kind, its share becomes a claim")]
    LegBlocked,
    #[msg("A blocked leg needs its claim account, in leg order, after the leg accounts")]
    MissingClaimAccount, // 6055
    #[msg("Claim account does not match this Pot, holder and leg")]
    ClaimMismatch,
    #[msg("Account is not owned by the SPL Token or Token-2022 program")]
    BadTokenProgram,
    #[msg("Issuer multiplier is not a positive finite number")]
    BadMultiplier,
    #[msg("Program-owned price feeds do not exist in this build")]
    PriceFeedDisabled, // 6059
    #[msg("Price account is for a different feed")]
    FeedMismatch, // 6060
    #[msg("Price moved more than the oracle allows in one update")]
    OracleMoveTooLarge,
    #[msg("Oracle confidence must be between 1 bps and the 2% the program accepts")]
    OracleConfOutOfRange,
    #[msg("Price exponent is outside the supported range or differs from the feed's")]
    BadOracleExpo,
    #[msg("Publish time is in the future or older than the price being replaced")]
    BadPublishTime,
}
