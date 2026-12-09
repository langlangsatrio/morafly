use anchor_lang::prelude::*;

// Urutan field Policy dipakai filter memcmp di web (owner @8, flight @40, status @160, pool @178). Jangan diubah sembarangan.
//
// Flight dan Policy terikat ke satu Pool (field `pool` + seed). Tanpa ini, keeper dari pool lain
// (initialize_pool terbuka untuk siapa saja) bisa mengubah status penerbangan milik kolam ini.

#[account]
#[derive(InitSpace)]
pub struct Pool {
    pub authority: Pubkey,
    pub usdc_mint: Pubkey,
    pub vault: Pubkey,
    pub treasury: Pubkey, // token account USDC penerima biaya protokol
    pub quote_signer: Pubkey,
    pub keeper: Pubkey,
    pub total_assets: u64, // milik LP (tidak termasuk biaya protokol)
    pub locked: u64,       // santunan yang dikunci untuk polis aktif
    pub total_shares: u64,
    pub fees_total: u64,
    pub fee_bps: u16,
    pub max_payout_per_policy: u64,
    pub max_policy_bps_of_free: u16,
    pub max_flight_bps_of_pool: u16,
    pub min_multiplier_bps: u32,
    pub max_multiplier_bps: u32,
    pub withdraw_cooldown: i64,
    pub demo_enabled: bool,
    pub paused: bool,
    pub bump: u8,
    pub vault_bump: u8,
    // Cadangan premi belum diperoleh: premi bersih polis aktif. Sudah ada di vault dan ikut
    // total_assets, tapi baru jadi milik LP setelah polis selesai. Harga share memakai nav().
    pub unearned: u64,
    pub premiums_total: u64, // premi bersih yang pernah masuk (untuk statistik LP)
    pub payouts_total: u64,  // santunan yang pernah dibayar
    pub created_at: i64,
}

impl Pool {
    pub fn free(&self) -> u64 {
        self.total_assets.saturating_sub(self.locked)
    }
    /// Nilai milik LP untuk setor/tarik: aset dikurangi premi yang risikonya belum selesai.
    pub fn nav(&self) -> u64 {
        self.total_assets.saturating_sub(self.unearned)
    }
}

#[account]
#[derive(InitSpace)]
pub struct LpPosition {
    pub owner: Pubkey,
    pub pool: Pubkey,
    pub shares: u64,
    pub pending_shares: u64,
    pub unlock_at: i64,
    pub bump: u8,
}

pub mod flight_status {
    pub const SCHEDULED: u8 = 0;
    pub const DELAYED: u8 = 1;
    pub const DEPARTED: u8 = 2;
    pub const CANCELLED: u8 = 3;
    // Batal, tapi hasilnya tidak bisa ditentukan (dipasang admin lewat cek manual): premi bersih dikembalikan.
    pub const VOID: u8 = 4;
}

#[account]
#[derive(InitSpace)]
pub struct Flight {
    pub flight_key_hash: [u8; 32],
    pub scheduled_dep: i64,
    pub delay_minutes: u32,
    pub status: u8,
    pub triggered: bool, // pernah telat >= 60 menit; tidak bisa kembali false
    pub cancelled_at: i64, // 0 = belum pernah batal
    pub is_final: bool,
    pub total_locked: u64,
    pub is_demo: bool,
    pub last_update: i64,
    pub bump: u8,
    // Pool pemilik akun ini (juga bagian dari seed). Di akhir supaya offset field lain tidak bergeser.
    pub pool: Pubkey,
}

pub mod policy_status {
    pub const ACTIVE: u8 = 0;
    pub const PAID: u8 = 1;
    pub const CLOSED: u8 = 2;
    pub const REFUNDED: u8 = 3;
}

#[account]
#[derive(InitSpace)]
pub struct Policy {
    pub owner: Pubkey,
    pub flight: Pubkey,
    pub ticket_hash: [u8; 32],
    pub premium: u64,
    pub payout: u64,
    pub payout_mint: Pubkey,
    pub created_at: i64,
    pub status: u8,
    pub settled_at: i64,
    pub bump: u8,
    pub net_premium: u64, // premi setelah biaya protokol; dilepas dari cadangan saat polis selesai
    pub pool: Pubkey,     // pool pemilik polis (juga bagian dari seed); @178
}

// Pasar sekunder: pemegang polis boleh menjual covernya dengan harga tetap. Satu listing per polis.
// Pembelian pertama tetap butuh e-ticket; risiko kolam tidak berubah karena santunan dan kunciannya sama.
// Offset untuk filter memcmp di web: policy @8, seller @40, pool @72.
#[account]
#[derive(InitSpace)]
pub struct Listing {
    pub policy: Pubkey,
    pub seller: Pubkey,
    pub pool: Pubkey,
    pub price: u64, // mikro-USDC yang dibayar pembeli; penjual menerima price − biaya jual-beli
    pub expires_at: i64,
    pub created_at: i64,
    pub bump: u8,
}

#[event]
pub struct PolicyListed {
    pub policy: Pubkey,
    pub seller: Pubkey,
    pub price: u64,
    pub expires_at: i64,
}

#[event]
pub struct ListingCancelled {
    pub policy: Pubkey,
    pub seller: Pubkey,
}

#[event]
pub struct PolicyTransferred {
    pub policy: Pubkey,
    pub from: Pubkey,
    pub to: Pubkey,
    pub price: u64,
    pub fee: u64,
}

#[event]
pub struct PolicyCreated {
    pub policy: Pubkey,
    pub owner: Pubkey,
    pub flight: Pubkey,
    pub premium: u64,
    pub payout: u64,
}

#[event]
pub struct PolicyPaid {
    pub policy: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
}

// Santunan diantar dalam token pilihan pemilik: `usdc` keluar dari vault ke keeper, `amount_out` token
// `mint` masuk ke pemilik, dengan harga saat cair.
#[event]
pub struct PayoutDelivered {
    pub policy: Pubkey,
    pub owner: Pubkey,
    pub usdc: u64,
    pub mint: Pubkey,
    pub amount_out: u64,
}

#[event]
pub struct PolicyRefunded {
    pub policy: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
    pub expired: bool,
}

#[event]
pub struct PolicyClosed {
    pub policy: Pubkey,
    pub expired: bool,
}

#[event]
pub struct FlightUpdated {
    pub flight: Pubkey,
    pub delay_minutes: u32,
    pub status: u8,
    pub triggered: bool,
}
