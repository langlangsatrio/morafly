//! mora.fly: proteksi delay pesawat.
//! Satu ambang: telat >= 60 menit atau batal (diumumkan setelah polis dibeli, dalam 7 hari sebelum
//! berangkat) = santunan penuh. Kolam hanya menyimpan USDC. Logika ini cerminan src/lib/ledger/rules.ts.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

pub mod errors;
pub mod quote;
pub mod state;

use errors::CoverError;
use state::*;

declare_id!("AniwQTYNkp4Y3QmWattzLTX4KhwG3HHgS6dePv8L8utn");

pub const MIN_PREMIUM: u64 = 1_000_000; // 1 USDC
pub const MIN_DEPOSIT: u64 = 1_000_000;
pub const THRESHOLD_MINUTES: u32 = 60;
pub const BUY_CUTOFF_SECS: i64 = 24 * 3600;
pub const CANCEL_WINDOW_SECS: i64 = 7 * 24 * 3600;
// Belum final 7 hari setelah jadwal (keeper tidak pernah dapat data final) = premi bersih dikembalikan.
// Cukup lama untuk cek manual; dan karena hasilnya refund, LP tidak untung dengan memaksa kedaluwarsa.
pub const EXPIRE_AFTER_SECS: i64 = 7 * 24 * 3600;
// Biaya jual-beli di pasar sekunder, dari harga, ke treasury. Konstanta (bukan field Pool) supaya akun
// Pool yang sudah ada tidak perlu dimigrasi.
pub const RESALE_FEE_BPS: u16 = 100; // 1%
// Polis yang cair dalam token pilihan (bukan USDC) diantar keeper lewat settle_policy_in_token. Selama jendela ini
// sejak data penerbangan terakhir ditulis, hanya keeper yang boleh mencairkannya lewat settle_policy (USDC).
// Setelahnya siapa pun boleh, supaya pemilik tetap dibayar (dalam USDC) kalau keeper mati.
pub const TOKEN_PAYOUT_GRACE_SECS: i64 = 3600;
const BPS: u128 = 10_000;

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct InitPoolParams {
    pub quote_signer: Pubkey,
    pub keeper: Pubkey,
    pub fee_bps: u16,
    pub max_payout_per_policy: u64,
    pub max_policy_bps_of_free: u16,
    pub max_flight_bps_of_pool: u16,
    pub min_multiplier_bps: u32,
    pub max_multiplier_bps: u32,
    pub withdraw_cooldown: i64,
    pub demo_enabled: bool,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Default)]
pub struct UpdateConfigParams {
    pub new_authority: Option<Pubkey>,
    pub quote_signer: Option<Pubkey>,
    pub keeper: Option<Pubkey>,
    pub fee_bps: Option<u16>,
    pub max_payout_per_policy: Option<u64>,
    pub max_policy_bps_of_free: Option<u16>,
    pub max_flight_bps_of_pool: Option<u16>,
    pub min_multiplier_bps: Option<u32>,
    pub max_multiplier_bps: Option<u32>,
    pub withdraw_cooldown: Option<i64>,
    pub demo_enabled: Option<bool>,
    pub paused: Option<bool>,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct CreatePolicyArgs {
    pub flight_key_hash: [u8; 32],
    pub ticket_hash: [u8; 32],
    pub scheduled_dep: i64,
    pub multiplier_bps: u32,
    pub premium: u64,
    pub payout: u64,
    pub payout_mint: Pubkey,
    pub is_demo: bool,
    pub expires_at: i64,
}

fn bps_of(amount: u64, bps: u16) -> u64 {
    ((amount as u128 * bps as u128) / BPS) as u64
}

fn validate_config(p: &Pool) -> Result<()> {
    require!(p.fee_bps <= 5_000, CoverError::InvalidConfig);
    require!(p.max_policy_bps_of_free <= 10_000 && p.max_flight_bps_of_pool <= 10_000, CoverError::InvalidConfig);
    require!(p.min_multiplier_bps >= 10_000 && p.min_multiplier_bps <= p.max_multiplier_bps, CoverError::InvalidConfig);
    require!(p.withdraw_cooldown >= 0, CoverError::InvalidConfig);
    Ok(())
}

/// Cover boleh diperjualbelikan selama pembeli tidak bisa tahu lebih banyak daripada penjual: belum final,
/// belum ada delay apa pun yang tercatat, dan (kecuali penerbangan demo) paling lambat 24 jam sebelum
/// jadwal berangkat, sama dengan batas beli polis baru. Di dalam 24 jam terakhir kabar delay atau batal
/// beredar lebih cepat daripada tulisan keeper, jadi listing lama bisa disambar.
fn trading_open(flight: &Flight, now: i64) -> bool {
    !flight.is_final
        && !flight.triggered
        && flight.delay_minutes == 0
        && flight.status == flight_status::SCHEDULED
        && (flight.is_demo || now < flight.scheduled_dep - BUY_CUTOFF_SECS)
}

/// Hasil penyelesaian polis aktif: (cair, refund, kedaluwarsa). Gagal kalau belum ada yang bisa diselesaikan.
fn settle_outcome(policy: &Policy, flight: &Flight, now: i64) -> Result<(bool, bool, bool)> {
    let cancel_counts = flight.status == flight_status::CANCELLED
        && flight.cancelled_at >= policy.created_at
        && flight.cancelled_at >= flight.scheduled_dep - CANCEL_WINDOW_SECS;
    let pay = flight.triggered || cancel_counts;
    let expired = !pay && !flight.is_final && now > flight.scheduled_dep + EXPIRE_AFTER_SECS;
    require!(pay || flight.is_final || expired, CoverError::NothingToSettle);
    // Refund premi bersih (biaya protokol tidak kembali) kalau hasilnya tidak bisa ditentukan:
    // batal dengan waktu pengumuman tidak diketahui (VOID), atau tidak pernah ada data final.
    let refund = !pay && (flight.status == flight_status::VOID || expired);
    Ok((pay, refund, expired))
}

fn transfer_from_vault<'info>(
    token_program: &Program<'info, Token>,
    vault: &Account<'info, TokenAccount>,
    mint: &Account<'info, Mint>,
    to: &Account<'info, TokenAccount>,
    pool: &Account<'info, Pool>,
    amount: u64,
) -> Result<()> {
    let seeds: &[&[u8]] = &[b"pool", pool.usdc_mint.as_ref(), &[pool.bump]];
    token::transfer_checked(
        CpiContext::new_with_signer(
            token_program.to_account_info(),
            TransferChecked {
                from: vault.to_account_info(),
                mint: mint.to_account_info(),
                to: to.to_account_info(),
                authority: pool.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        mint.decimals,
    )
}

#[program]
pub mod mora {
    use super::*;

    pub fn initialize_pool(ctx: Context<InitializePool>, params: InitPoolParams) -> Result<()> {
        let pool = &mut ctx.accounts.pool;
        pool.authority = ctx.accounts.authority.key();
        pool.usdc_mint = ctx.accounts.usdc_mint.key();
        pool.vault = ctx.accounts.vault.key();
        pool.treasury = ctx.accounts.treasury.key();
        pool.quote_signer = params.quote_signer;
        pool.keeper = params.keeper;
        pool.fee_bps = params.fee_bps;
        pool.max_payout_per_policy = params.max_payout_per_policy;
        pool.max_policy_bps_of_free = params.max_policy_bps_of_free;
        pool.max_flight_bps_of_pool = params.max_flight_bps_of_pool;
        pool.min_multiplier_bps = params.min_multiplier_bps;
        pool.max_multiplier_bps = params.max_multiplier_bps;
        pool.withdraw_cooldown = params.withdraw_cooldown;
        pool.demo_enabled = params.demo_enabled;
        pool.bump = ctx.bumps.pool;
        pool.vault_bump = ctx.bumps.vault;
        pool.created_at = Clock::get()?.unix_timestamp;
        validate_config(pool)
    }

    pub fn update_config(ctx: Context<UpdateConfig>, p: UpdateConfigParams) -> Result<()> {
        let pool = &mut ctx.accounts.pool;
        if let Some(v) = p.new_authority { pool.authority = v; }
        if let Some(v) = p.quote_signer { pool.quote_signer = v; }
        if let Some(v) = p.keeper { pool.keeper = v; }
        if let Some(v) = p.fee_bps { pool.fee_bps = v; }
        if let Some(v) = p.max_payout_per_policy { pool.max_payout_per_policy = v; }
        if let Some(v) = p.max_policy_bps_of_free { pool.max_policy_bps_of_free = v; }
        if let Some(v) = p.max_flight_bps_of_pool { pool.max_flight_bps_of_pool = v; }
        if let Some(v) = p.min_multiplier_bps { pool.min_multiplier_bps = v; }
        if let Some(v) = p.max_multiplier_bps { pool.max_multiplier_bps = v; }
        if let Some(v) = p.withdraw_cooldown { pool.withdraw_cooldown = v; }
        if let Some(v) = p.demo_enabled { pool.demo_enabled = v; }
        if let Some(v) = p.paused { pool.paused = v; }
        validate_config(pool)
    }

    pub fn deposit_lp(ctx: Context<DepositLp>, amount: u64) -> Result<()> {
        require!(amount >= MIN_DEPOSIT, CoverError::DepositTooSmall);
        let pool = &mut ctx.accounts.pool;
        require!(!pool.paused, CoverError::Paused);
        // Harga share memakai nav(): penyetor baru tidak membeli premi yang risikonya belum selesai.
        let nav = pool.nav();
        let shares = if pool.total_shares == 0 {
            amount
        } else {
            require!(nav > 0, CoverError::InvalidShares);
            ((amount as u128 * pool.total_shares as u128) / nav as u128) as u64
        };
        require!(shares > 0, CoverError::InvalidShares);

        token::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked {
                    from: ctx.accounts.owner_usdc.to_account_info(),
                    mint: ctx.accounts.usdc_mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            amount,
            ctx.accounts.usdc_mint.decimals,
        )?;

        pool.total_assets = pool.total_assets.checked_add(amount).ok_or(CoverError::Overflow)?;
        pool.total_shares = pool.total_shares.checked_add(shares).ok_or(CoverError::Overflow)?;
        let lp = &mut ctx.accounts.lp_position;
        if lp.owner == Pubkey::default() {
            lp.owner = ctx.accounts.owner.key();
            lp.pool = pool.key();
            lp.bump = ctx.bumps.lp_position;
        }
        lp.shares = lp.shares.checked_add(shares).ok_or(CoverError::Overflow)?;
        Ok(())
    }

    pub fn request_withdraw(ctx: Context<RequestWithdraw>, shares: u64) -> Result<()> {
        let lp = &mut ctx.accounts.lp_position;
        require!(shares > 0 && shares <= lp.shares, CoverError::InvalidShares);
        lp.pending_shares = shares;
        lp.unlock_at = Clock::get()?.unix_timestamp + ctx.accounts.pool.withdraw_cooldown;
        Ok(())
    }

    pub fn withdraw_lp(ctx: Context<WithdrawLp>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let shares = ctx.accounts.lp_position.pending_shares;
        require!(shares > 0, CoverError::NoWithdrawal);
        require!(now >= ctx.accounts.lp_position.unlock_at, CoverError::CooldownActive);
        // Penarikan dieksekusi keeper pada putarannya sendiri, setelah data penerbangan diperbarui, supaya LP
        // tidak bisa memilih saat keluar (mis. tepat sebelum delay yang sudah terlihat dicairkan).
        // Kalau keeper mati, pemilik boleh menarik sendiri setelah satu masa tunggu lagi.
        let pool = &ctx.accounts.pool;
        let caller = ctx.accounts.caller.key();
        let by_keeper = caller == pool.keeper;
        if !by_keeper {
            require_keys_eq!(caller, ctx.accounts.owner.key(), CoverError::NotLpOwner);
            require!(
                now >= ctx.accounts.lp_position.unlock_at + pool.withdraw_cooldown,
                CoverError::WithdrawByKeeper
            );
        }
        // Jalur keeper: nav() (LP yang keluar tidak membawa premi polis aktif).
        // Jalur cadangan pemilik: free(), kasus terburuk (semua polis aktif dianggap cair). Pemilik memilih sendiri
        // saat keluarnya, jadi tanpa ini dia bisa keluar tepat sebelum delay yang sudah dia lihat (mis. selama
        // penerbangan menunggu cek manual) dibayar dari kolam. Kalau keeper memang mati, polis yang tidak final
        // di-refund setelah 7 hari, `locked` turun, dan free() kembali sama dengan nav().
        let value = if by_keeper { pool.nav() } else { pool.free() };
        let amount = ((shares as u128 * value as u128) / pool.total_shares as u128) as u64;
        require!(amount <= pool.free(), CoverError::InsufficientFreeCapital);

        transfer_from_vault(
            &ctx.accounts.token_program,
            &ctx.accounts.vault,
            &ctx.accounts.usdc_mint,
            &ctx.accounts.owner_usdc,
            &ctx.accounts.pool,
            amount,
        )?;

        let pool = &mut ctx.accounts.pool;
        pool.total_assets -= amount;
        pool.total_shares -= shares;
        let lp = &mut ctx.accounts.lp_position;
        lp.shares -= shares;
        lp.pending_shares = 0;
        lp.unlock_at = 0;
        Ok(())
    }

    pub fn create_policy(ctx: Context<CreatePolicy>, args: CreatePolicyArgs) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let pool = &ctx.accounts.pool;
        require!(!pool.paused, CoverError::Paused);

        // 1. Quote harus ditandatangani quote_signer, dan isinya sama dengan argumen + pembeli.
        let expected = quote::encode_quote(
            &args.flight_key_hash,
            args.scheduled_dep,
            args.multiplier_bps,
            args.premium,
            args.payout,
            &args.ticket_hash,
            &ctx.accounts.buyer.key(),
            &args.payout_mint,
            args.is_demo,
            args.expires_at,
        );
        quote::verify_quote_signature(&ctx.accounts.instructions_sysvar, &pool.quote_signer, &expected)?;

        // 2. Aturan polis
        require!(now <= args.expires_at, CoverError::QuoteExpired);
        require!(
            args.multiplier_bps >= pool.min_multiplier_bps && args.multiplier_bps <= pool.max_multiplier_bps,
            CoverError::MultiplierOutOfRange
        );
        require!(args.premium >= MIN_PREMIUM, CoverError::PremiumTooSmall);
        let expected_payout = ((args.premium as u128 * args.multiplier_bps as u128) / BPS) as u64;
        require!(args.payout == expected_payout, CoverError::PayoutMismatch);
        require!(args.payout <= pool.max_payout_per_policy, CoverError::PayoutOverCap);
        if args.is_demo {
            require!(pool.demo_enabled, CoverError::DemoDisabled);
        } else {
            require!(now <= args.scheduled_dep - BUY_CUTOFF_SECS, CoverError::TooLateToBuy);
        }

        // 3. Batas kolam
        let free = pool.free();
        require!(args.payout <= free, CoverError::InsufficientFreeCapital);
        require!(args.payout <= bps_of(free, pool.max_policy_bps_of_free), CoverError::PolicyOverPoolShare);

        // 4. Akun Flight milik pool ini: dibuat oleh pembeli pertama dengan jadwal dari quote yang ditandatangani.
        let pool_key = pool.key();
        let flight = &mut ctx.accounts.flight;
        if flight.flight_key_hash == [0u8; 32] {
            flight.flight_key_hash = args.flight_key_hash;
            flight.scheduled_dep = args.scheduled_dep;
            flight.status = flight_status::SCHEDULED;
            flight.is_demo = args.is_demo;
            flight.last_update = now;
            flight.bump = ctx.bumps.flight;
            flight.pool = pool_key;
        } else {
            require_keys_eq!(flight.pool, pool_key, CoverError::WrongPool);
            require!(flight.scheduled_dep == args.scheduled_dep, CoverError::ScheduleMismatch);
        }
        require!(
            !flight.is_final && !flight.triggered && flight.status != flight_status::CANCELLED,
            CoverError::FlightNotOpen
        );
        let flight_locked = flight.total_locked.checked_add(args.payout).ok_or(CoverError::Overflow)?;
        require!(
            flight_locked <= bps_of(pool.total_assets, pool.max_flight_bps_of_pool),
            CoverError::FlightCapacityFull
        );

        // 5. Tarik premi: bagian bersih ke vault, biaya protokol ke treasury.
        let fee = bps_of(args.premium, pool.fee_bps);
        let net = args.premium - fee;
        let decimals = ctx.accounts.usdc_mint.decimals;
        for (to, amount) in [(ctx.accounts.vault.to_account_info(), net), (ctx.accounts.treasury.to_account_info(), fee)] {
            if amount == 0 {
                continue;
            }
            token::transfer_checked(
                CpiContext::new(
                    ctx.accounts.token_program.to_account_info(),
                    TransferChecked {
                        from: ctx.accounts.buyer_usdc.to_account_info(),
                        mint: ctx.accounts.usdc_mint.to_account_info(),
                        to,
                        authority: ctx.accounts.buyer.to_account_info(),
                    },
                ),
                amount,
                decimals,
            )?;
        }

        flight.total_locked = flight_locked;
        let pool = &mut ctx.accounts.pool;
        pool.total_assets = pool.total_assets.checked_add(net).ok_or(CoverError::Overflow)?;
        pool.locked = pool.locked.checked_add(args.payout).ok_or(CoverError::Overflow)?;
        pool.unearned = pool.unearned.checked_add(net).ok_or(CoverError::Overflow)?;
        pool.premiums_total = pool.premiums_total.checked_add(net).ok_or(CoverError::Overflow)?;
        pool.fees_total = pool.fees_total.checked_add(fee).ok_or(CoverError::Overflow)?;

        let policy = &mut ctx.accounts.policy;
        policy.owner = ctx.accounts.buyer.key();
        policy.flight = ctx.accounts.flight.key();
        policy.ticket_hash = args.ticket_hash;
        policy.premium = args.premium;
        policy.payout = args.payout;
        policy.payout_mint = args.payout_mint;
        policy.created_at = now;
        policy.status = policy_status::ACTIVE;
        policy.bump = ctx.bumps.policy;
        policy.net_premium = net;
        policy.pool = pool.key();

        emit!(PolicyCreated {
            policy: policy.key(),
            owner: policy.owner,
            flight: policy.flight,
            premium: args.premium,
            payout: args.payout,
        });
        Ok(())
    }

    /// `cancelled_at`: waktu pembatalan diumumkan kalau diketahui (mis. hasil cek manual), 0 = sekarang.
    /// Pembatalan hanya dibayar kalau diumumkan setelah polis dibeli, jadi waktu ini menentukan.
    pub fn update_flight(ctx: Context<UpdateFlight>, delay_minutes: u32, status: u8, cancelled_at: i64) -> Result<()> {
        require!(status <= flight_status::VOID, CoverError::InvalidStatus);
        let now = Clock::get()?.unix_timestamp;
        let flight = &mut ctx.accounts.flight;
        require!(!flight.is_final, CoverError::FlightFinal);
        flight.delay_minutes = delay_minutes;
        flight.status = status;
        flight.triggered = flight.triggered || delay_minutes >= THRESHOLD_MINUTES;
        if status == flight_status::CANCELLED && flight.cancelled_at == 0 {
            flight.cancelled_at = if cancelled_at > 0 && cancelled_at <= now { cancelled_at } else { now };
        }
        flight.is_final =
            status == flight_status::DEPARTED || status == flight_status::CANCELLED || status == flight_status::VOID;
        flight.last_update = now;
        emit!(FlightUpdated {
            flight: flight.key(),
            delay_minutes,
            status,
            triggered: flight.triggered,
        });
        Ok(())
    }

    pub fn settle_policy(ctx: Context<SettlePolicy>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let policy = &ctx.accounts.policy;
        require!(policy.status == policy_status::ACTIVE, CoverError::PolicyNotActive);
        let flight = &ctx.accounts.flight;
        let payout = policy.payout;

        let (pay, refund, expired) = settle_outcome(policy, flight, now)?;
        // Cair dalam token pilihan: keeper mengantarnya dulu lewat settle_policy_in_token.
        let pool = &ctx.accounts.pool;
        if pay && policy.payout_mint != pool.usdc_mint && ctx.accounts.cranker.key() != pool.keeper {
            require!(now >= flight.last_update + TOKEN_PAYOUT_GRACE_SECS, CoverError::TokenPayoutPending);
        }
        let net = ctx.accounts.policy.net_premium;

        if pay || refund {
            transfer_from_vault(
                &ctx.accounts.token_program,
                &ctx.accounts.vault,
                &ctx.accounts.usdc_mint,
                &ctx.accounts.owner_usdc,
                &ctx.accounts.pool,
                if pay { payout } else { net },
            )?;
        }

        let pool = &mut ctx.accounts.pool;
        pool.locked -= payout;
        // Risiko selesai: premi bersih polis ini kini milik LP (atau menutup santunan yang baru dibayar).
        pool.unearned = pool.unearned.saturating_sub(net);
        if pay {
            pool.total_assets -= payout;
            pool.payouts_total = pool.payouts_total.checked_add(payout).ok_or(CoverError::Overflow)?;
        } else if refund {
            pool.total_assets -= net;
            pool.premiums_total = pool.premiums_total.saturating_sub(net);
        }
        let flight = &mut ctx.accounts.flight;
        flight.total_locked -= payout;
        let policy = &mut ctx.accounts.policy;
        policy.status = if pay {
            policy_status::PAID
        } else if refund {
            policy_status::REFUNDED
        } else {
            policy_status::CLOSED
        };
        policy.settled_at = now;

        if pay {
            emit!(PolicyPaid { policy: policy.key(), owner: policy.owner, amount: payout });
        } else if refund {
            emit!(PolicyRefunded { policy: policy.key(), owner: policy.owner, amount: net, expired });
        } else {
            emit!(PolicyClosed { policy: policy.key(), expired });
        }
        Ok(())
    }

    /// Santunan dalam token pilihan pemilik (mis. BONK). Hanya keeper, yang juga berperan sebagai meja tukar:
    /// dalam satu instruksi vault membayar santunan USDC ke keeper, dan keeper mengirim `amount_out` token
    /// `policy.payout_mint` ke pemilik polis saat itu. `amount_out` dihitung server dari harga CoinGecko saat cair.
    /// Pembukuan kolam sama persis dengan jalur cair di settle_policy. Refund dan tutup tetap lewat settle_policy.
    pub fn settle_policy_in_token(ctx: Context<SettlePolicyInToken>, amount_out: u64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let policy = &ctx.accounts.policy;
        require!(policy.status == policy_status::ACTIVE, CoverError::PolicyNotActive);
        require!(
            amount_out > 0 && policy.payout_mint != ctx.accounts.pool.usdc_mint,
            CoverError::InvalidTokenPayout
        );
        let (pay, _, _) = settle_outcome(policy, &ctx.accounts.flight, now)?;
        require!(pay, CoverError::NotAPayout);
        let payout = policy.payout;
        let net = policy.net_premium;

        // 1. Santunan USDC dari vault ke meja tukar (keeper).
        transfer_from_vault(
            &ctx.accounts.token_program,
            &ctx.accounts.vault,
            &ctx.accounts.usdc_mint,
            &ctx.accounts.keeper_usdc,
            &ctx.accounts.pool,
            payout,
        )?;
        // 2. Keeper mengantar token pilihan ke pemilik polis.
        token::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked {
                    from: ctx.accounts.keeper_payout.to_account_info(),
                    mint: ctx.accounts.payout_mint.to_account_info(),
                    to: ctx.accounts.owner_payout.to_account_info(),
                    authority: ctx.accounts.keeper.to_account_info(),
                },
            ),
            amount_out,
            ctx.accounts.payout_mint.decimals,
        )?;

        let pool = &mut ctx.accounts.pool;
        pool.locked -= payout;
        pool.unearned = pool.unearned.saturating_sub(net);
        pool.total_assets -= payout;
        pool.payouts_total = pool.payouts_total.checked_add(payout).ok_or(CoverError::Overflow)?;
        let flight = &mut ctx.accounts.flight;
        flight.total_locked -= payout;
        let policy = &mut ctx.accounts.policy;
        policy.status = policy_status::PAID;
        policy.settled_at = now;

        emit!(PolicyPaid { policy: policy.key(), owner: policy.owner, amount: payout });
        emit!(PayoutDelivered {
            policy: policy.key(),
            owner: policy.owner,
            usdc: payout,
            mint: policy.payout_mint,
            amount_out,
        });
        Ok(())
    }

    // ---- Pasar sekunder ----
    // Hanya memindahkan hak atas santunan antar-dompet. Tidak menyentuh vault, kuncian, atau cadangan kolam,
    // dan settle_policy tetap membayar ke policy.owner saat itu.

    pub fn list_policy(ctx: Context<ListPolicy>, price: u64, expires_at: i64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(!ctx.accounts.pool.paused, CoverError::Paused);
        let policy = &ctx.accounts.policy;
        let flight = &ctx.accounts.flight;
        require!(policy.status == policy_status::ACTIVE, CoverError::PolicyNotActive);
        require!(trading_open(flight, now), CoverError::TradingClosed);
        require!(price > 0 && price < policy.payout, CoverError::InvalidPrice);
        require!(
            expires_at > now && (flight.is_demo || expires_at <= flight.scheduled_dep - BUY_CUTOFF_SECS),
            CoverError::InvalidListingExpiry
        );

        let listing = &mut ctx.accounts.listing;
        listing.policy = policy.key();
        listing.seller = ctx.accounts.owner.key();
        listing.pool = ctx.accounts.pool.key();
        listing.price = price;
        listing.expires_at = expires_at;
        listing.created_at = now;
        listing.bump = ctx.bumps.listing;
        emit!(PolicyListed { policy: listing.policy, seller: listing.seller, price, expires_at });
        Ok(())
    }

    /// Penjual boleh membatalkan kapan saja. Siapa pun boleh membersihkan listing yang sudah basi
    /// (polis selesai, sudah pindah tangan, kedaluwarsa, atau perdagangan tutup); sewanya tetap kembali ke penjual.
    pub fn cancel_listing(ctx: Context<CancelListing>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let listing = &ctx.accounts.listing;
        if ctx.accounts.caller.key() != listing.seller {
            let policy = &ctx.accounts.policy;
            let stale = policy.status != policy_status::ACTIVE
                || policy.owner != listing.seller
                || now > listing.expires_at
                || !trading_open(&ctx.accounts.flight, now);
            require!(stale, CoverError::NotSeller);
        }
        emit!(ListingCancelled { policy: listing.policy, seller: listing.seller });
        Ok(())
    }

    /// `expected_price`: harga yang dilihat pembeli. Kalau penjual mengubahnya sebelum transaksi masuk, gagal.
    pub fn buy_listing(ctx: Context<BuyListing>, expected_price: u64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(!ctx.accounts.pool.paused, CoverError::Paused);
        let listing = &ctx.accounts.listing;
        let policy = &ctx.accounts.policy;
        let buyer = ctx.accounts.buyer.key();
        require!(policy.status == policy_status::ACTIVE, CoverError::PolicyNotActive);
        require_keys_eq!(policy.owner, listing.seller, CoverError::SellerNotOwner);
        require_keys_neq!(buyer, listing.seller, CoverError::CannotBuyOwn);
        require!(trading_open(&ctx.accounts.flight, now), CoverError::TradingClosed);
        require!(now <= listing.expires_at, CoverError::ListingExpired);
        require!(listing.price == expected_price, CoverError::PriceChanged);

        let price = listing.price;
        let fee = bps_of(price, RESALE_FEE_BPS);
        let decimals = ctx.accounts.usdc_mint.decimals;
        for (to, amount) in [
            (ctx.accounts.seller_usdc.to_account_info(), price - fee),
            (ctx.accounts.treasury.to_account_info(), fee),
        ] {
            if amount == 0 {
                continue;
            }
            token::transfer_checked(
                CpiContext::new(
                    ctx.accounts.token_program.to_account_info(),
                    TransferChecked {
                        from: ctx.accounts.buyer_usdc.to_account_info(),
                        mint: ctx.accounts.usdc_mint.to_account_info(),
                        to,
                        authority: ctx.accounts.buyer.to_account_info(),
                    },
                ),
                amount,
                decimals,
            )?;
        }

        let from = listing.seller;
        // Statistik biaya protokol mengikuti saldo treasury: biaya jual-beli ikut dicatat.
        let pool = &mut ctx.accounts.pool;
        pool.fees_total = pool.fees_total.checked_add(fee).ok_or(CoverError::Overflow)?;
        let policy = &mut ctx.accounts.policy;
        policy.owner = buyer;
        emit!(PolicyTransferred { policy: policy.key(), from, to: buyer, price, fee });
        Ok(())
    }
}

#[derive(Accounts)]
pub struct InitializePool<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(init, payer = authority, space = 8 + Pool::INIT_SPACE, seeds = [b"pool", usdc_mint.key().as_ref()], bump)]
    pub pool: Account<'info, Pool>,
    #[account(
        init,
        payer = authority,
        token::mint = usdc_mint,
        token::authority = pool,
        seeds = [b"vault", pool.key().as_ref()],
        bump
    )]
    pub vault: Account<'info, TokenAccount>,
    #[account(token::mint = usdc_mint)]
    pub treasury: Account<'info, TokenAccount>,
    /// ProgramData program ini. Hanya upgrade authority yang boleh membuat pool, supaya alamat
    /// pool kanonik untuk sebuah mint (mis. USDC mainnet) tidak bisa diserobot orang lain.
    #[account(
        seeds = [crate::ID.as_ref()],
        bump,
        seeds::program = anchor_lang::solana_program::bpf_loader_upgradeable::ID,
        constraint = program_data.upgrade_authority_address == Some(authority.key()) @ CoverError::NotAuthority
    )]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority @ CoverError::NotAuthority)]
    pub pool: Account<'info, Pool>,
}

#[derive(Accounts)]
pub struct DepositLp<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, seeds = [b"pool", pool.usdc_mint.as_ref()], bump = pool.bump)]
    pub pool: Account<'info, Pool>,
    #[account(address = pool.usdc_mint)]
    pub usdc_mint: Account<'info, Mint>,
    #[account(
        init_if_needed,
        payer = owner,
        space = 8 + LpPosition::INIT_SPACE,
        seeds = [b"lp", pool.key().as_ref(), owner.key().as_ref()],
        bump
    )]
    pub lp_position: Account<'info, LpPosition>,
    #[account(mut, token::mint = usdc_mint, token::authority = owner)]
    pub owner_usdc: Account<'info, TokenAccount>,
    #[account(mut, address = pool.vault)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RequestWithdraw<'info> {
    pub owner: Signer<'info>,
    #[account(seeds = [b"pool", pool.usdc_mint.as_ref()], bump = pool.bump)]
    pub pool: Account<'info, Pool>,
    #[account(mut, seeds = [b"lp", pool.key().as_ref(), owner.key().as_ref()], bump = lp_position.bump, has_one = owner)]
    pub lp_position: Account<'info, LpPosition>,
}

#[derive(Accounts)]
pub struct WithdrawLp<'info> {
    /// Keeper (jalur normal) atau pemilik posisi (cadangan, setelah satu masa tunggu tambahan).
    #[account(mut)]
    pub caller: Signer<'info>,
    /// CHECK: pemilik posisi LP; hanya menerima dana (has_one di lp_position dan authority owner_usdc).
    pub owner: UncheckedAccount<'info>,
    #[account(mut, seeds = [b"pool", pool.usdc_mint.as_ref()], bump = pool.bump)]
    pub pool: Account<'info, Pool>,
    #[account(address = pool.usdc_mint)]
    pub usdc_mint: Account<'info, Mint>,
    #[account(mut, seeds = [b"lp", pool.key().as_ref(), owner.key().as_ref()], bump = lp_position.bump, has_one = owner)]
    pub lp_position: Account<'info, LpPosition>,
    #[account(mut, token::mint = usdc_mint, token::authority = owner)]
    pub owner_usdc: Account<'info, TokenAccount>,
    #[account(mut, address = pool.vault)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
#[instruction(args: CreatePolicyArgs)]
pub struct CreatePolicy<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,
    #[account(mut, seeds = [b"pool", pool.usdc_mint.as_ref()], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(address = pool.usdc_mint)]
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(
        init_if_needed,
        payer = buyer,
        space = 8 + Flight::INIT_SPACE,
        seeds = [b"flight", pool.key().as_ref(), args.flight_key_hash.as_ref()],
        bump
    )]
    pub flight: Box<Account<'info, Flight>>,
    // `init` gagal kalau akun sudah ada: satu tiket hanya bisa satu polis (per pool).
    #[account(
        init,
        payer = buyer,
        space = 8 + Policy::INIT_SPACE,
        seeds = [b"policy", pool.key().as_ref(), args.ticket_hash.as_ref()],
        bump
    )]
    pub policy: Box<Account<'info, Policy>>,
    #[account(mut, token::mint = usdc_mint, token::authority = buyer)]
    pub buyer_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = pool.vault)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = pool.treasury)]
    pub treasury: Box<Account<'info, TokenAccount>>,
    /// CHECK: sysvar instructions, dipakai untuk membaca instruksi Ed25519 sebelumnya.
    #[account(address = sysvar::instructions::ID)]
    pub instructions_sysvar: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateFlight<'info> {
    pub keeper: Signer<'info>,
    #[account(seeds = [b"pool", pool.usdc_mint.as_ref()], bump = pool.bump, has_one = keeper @ CoverError::NotKeeper)]
    pub pool: Account<'info, Pool>,
    // Keeper hanya boleh mengubah penerbangan milik pool-nya sendiri.
    #[account(
        mut,
        has_one = pool @ CoverError::WrongPool,
        seeds = [b"flight", pool.key().as_ref(), flight.flight_key_hash.as_ref()],
        bump = flight.bump
    )]
    pub flight: Account<'info, Flight>,
}

#[derive(Accounts)]
pub struct SettlePolicy<'info> {
    /// Siapa pun boleh memanggil; uang selalu ke pemilik polis.
    pub cranker: Signer<'info>,
    #[account(mut, seeds = [b"pool", pool.usdc_mint.as_ref()], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(address = pool.usdc_mint)]
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(mut, address = policy.flight, has_one = pool @ CoverError::WrongPool)]
    pub flight: Box<Account<'info, Flight>>,
    // Polis hanya bisa diselesaikan dengan pool pemiliknya (uang dan kuncian dari vault yang sama).
    #[account(
        mut,
        has_one = pool @ CoverError::WrongPool,
        seeds = [b"policy", pool.key().as_ref(), policy.ticket_hash.as_ref()],
        bump = policy.bump
    )]
    pub policy: Box<Account<'info, Policy>>,
    #[account(mut, token::mint = usdc_mint, token::authority = policy.owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = pool.vault)]
    pub vault: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct SettlePolicyInToken<'info> {
    /// Keeper pool ini, sekaligus meja tukar: menerima USDC santunan, mengirim token pilihan.
    pub keeper: Signer<'info>,
    #[account(mut, seeds = [b"pool", pool.usdc_mint.as_ref()], bump = pool.bump, has_one = keeper @ CoverError::NotKeeper)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(address = pool.usdc_mint)]
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(mut, address = policy.flight, has_one = pool @ CoverError::WrongPool)]
    pub flight: Box<Account<'info, Flight>>,
    #[account(
        mut,
        has_one = pool @ CoverError::WrongPool,
        seeds = [b"policy", pool.key().as_ref(), policy.ticket_hash.as_ref()],
        bump = policy.bump
    )]
    pub policy: Box<Account<'info, Policy>>,
    #[account(address = policy.payout_mint)]
    pub payout_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = usdc_mint, token::authority = keeper)]
    pub keeper_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = payout_mint, token::authority = keeper)]
    pub keeper_payout: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = payout_mint, token::authority = policy.owner)]
    pub owner_payout: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = pool.vault)]
    pub vault: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct ListPolicy<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [b"pool", pool.usdc_mint.as_ref()], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(address = policy.flight, has_one = pool @ CoverError::WrongPool)]
    pub flight: Box<Account<'info, Flight>>,
    #[account(
        has_one = pool @ CoverError::WrongPool,
        has_one = owner @ CoverError::NotPolicyOwner,
        seeds = [b"policy", pool.key().as_ref(), policy.ticket_hash.as_ref()],
        bump = policy.bump
    )]
    pub policy: Box<Account<'info, Policy>>,
    #[account(
        init,
        payer = owner,
        space = 8 + Listing::INIT_SPACE,
        seeds = [b"listing", policy.key().as_ref()],
        bump
    )]
    pub listing: Box<Account<'info, Listing>>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CancelListing<'info> {
    pub caller: Signer<'info>,
    /// CHECK: penjual; hanya menerima kembali sewa akun listing (has_one di listing).
    #[account(mut)]
    pub seller: UncheckedAccount<'info>,
    #[account(address = policy.flight)]
    pub flight: Box<Account<'info, Flight>>,
    #[account(seeds = [b"policy", policy.pool.as_ref(), policy.ticket_hash.as_ref()], bump = policy.bump)]
    pub policy: Box<Account<'info, Policy>>,
    #[account(
        mut,
        seeds = [b"listing", policy.key().as_ref()],
        bump = listing.bump,
        has_one = policy,
        has_one = seller,
        close = seller
    )]
    pub listing: Box<Account<'info, Listing>>,
}

#[derive(Accounts)]
pub struct BuyListing<'info> {
    pub buyer: Signer<'info>,
    /// CHECK: penjual; menerima harga (lewat seller_usdc) dan sewa listing (has_one di listing).
    #[account(mut)]
    pub seller: UncheckedAccount<'info>,
    #[account(mut, seeds = [b"pool", pool.usdc_mint.as_ref()], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(address = pool.usdc_mint)]
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(address = policy.flight, has_one = pool @ CoverError::WrongPool)]
    pub flight: Box<Account<'info, Flight>>,
    #[account(
        mut,
        has_one = pool @ CoverError::WrongPool,
        seeds = [b"policy", pool.key().as_ref(), policy.ticket_hash.as_ref()],
        bump = policy.bump
    )]
    pub policy: Box<Account<'info, Policy>>,
    #[account(
        mut,
        seeds = [b"listing", policy.key().as_ref()],
        bump = listing.bump,
        has_one = policy,
        has_one = seller,
        close = seller
    )]
    pub listing: Box<Account<'info, Listing>>,
    #[account(mut, token::mint = usdc_mint, token::authority = buyer)]
    pub buyer_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = usdc_mint, token::authority = seller)]
    pub seller_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = pool.treasury)]
    pub treasury: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}
