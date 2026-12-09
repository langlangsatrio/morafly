use anchor_lang::prelude::*;

#[error_code]
pub enum CoverError {
    #[msg("Pool is paused")]
    Paused,
    #[msg("Only the pool authority can do this")]
    NotAuthority,
    #[msg("Only the keeper can update flights")]
    NotKeeper,
    #[msg("Missing or invalid Ed25519 quote signature instruction")]
    BadQuoteSignature,
    #[msg("Quote does not match the instruction arguments")]
    QuoteMismatch,
    #[msg("Quote expired, request a new one")]
    QuoteExpired,
    #[msg("Multiplier out of range")]
    MultiplierOutOfRange,
    #[msg("Minimum premium is 1 USDC")]
    PremiumTooSmall,
    #[msg("Payout does not match premium x multiplier")]
    PayoutMismatch,
    #[msg("Payout exceeds the per-policy cap")]
    PayoutOverCap,
    #[msg("Demo mode is off")]
    DemoDisabled,
    #[msg("Cover must be bought at least 24 hours before departure")]
    TooLateToBuy,
    #[msg("The pool does not have enough free capital for this payout")]
    InsufficientFreeCapital,
    #[msg("Payout exceeds 5% of free pool capital")]
    PolicyOverPoolShare,
    #[msg("Cover capacity for this flight is full")]
    FlightCapacityFull,
    #[msg("Quote schedule does not match the flight record")]
    ScheduleMismatch,
    #[msg("This flight is already delayed, cancelled, or departed")]
    FlightNotOpen,
    #[msg("Flight is already final")]
    FlightFinal,
    #[msg("Invalid flight status")]
    InvalidStatus,
    #[msg("Policy is not active")]
    PolicyNotActive,
    #[msg("Nothing to settle yet")]
    NothingToSettle,
    #[msg("Minimum deposit is 1 USDC")]
    DepositTooSmall,
    #[msg("Invalid share amount")]
    InvalidShares,
    #[msg("No withdrawal request")]
    NoWithdrawal,
    #[msg("Cooldown has not ended")]
    CooldownActive,
    #[msg("Math overflow")]
    Overflow,
    #[msg("Invalid configuration value")]
    InvalidConfig,
    #[msg("Account belongs to a different pool")]
    WrongPool,
    #[msg("Withdrawals are paid out by the keeper; you can withdraw yourself after one more cooldown")]
    WithdrawByKeeper,
    #[msg("Only the position owner or the keeper can withdraw")]
    NotLpOwner,
    // Pasar sekunder. Ditambahkan di akhir supaya kode error yang sudah ada tidak bergeser.
    #[msg("Only the cover owner can list it")]
    NotPolicyOwner,
    #[msg("Price must be above zero and below the payout")]
    InvalidPrice,
    #[msg("Listing must expire in the future and no later than 24 hours before departure")]
    InvalidListingExpiry,
    #[msg("Trading is closed for this cover (flight delayed, final, or within 24 hours of departure)")]
    TradingClosed,
    #[msg("This listing has expired")]
    ListingExpired,
    #[msg("The listing price changed; refresh and try again")]
    PriceChanged,
    #[msg("The seller no longer owns this cover")]
    SellerNotOwner,
    #[msg("You cannot buy your own listing")]
    CannotBuyOwn,
    #[msg("Only the seller can cancel an active listing")]
    NotSeller,
    // Santunan dalam token pilihan. Ditambahkan di akhir supaya kode error yang sudah ada tidak bergeser.
    #[msg("This cover pays in its chosen token; the keeper delivers it first, USDC settlement opens after the grace period")]
    TokenPayoutPending,
    #[msg("Only a cover that pays out now can be settled in a token")]
    NotAPayout,
    #[msg("Token payout needs a non-USDC payout token and an amount above zero")]
    InvalidTokenPayout,
}
