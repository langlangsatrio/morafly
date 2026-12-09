use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::instructions::{load_current_index_checked, load_instruction_at_checked};

use crate::errors::CoverError;

pub const ED25519_PROGRAM_ID: Pubkey = pubkey!("Ed25519SigVerify111111111111111111111111111");
pub const QUOTE_TAG: &[u8; 4] = b"DCQ1";
pub const QUOTE_LEN: usize = 169;

// Layout pesan quote (sama persis dengan src/lib/quote.ts di web):
//   0 "DCQ1" | 4 flight_key_hash | 36 scheduled_dep i64 | 44 multiplier_bps u32 | 48 premium u64
//   56 payout u64 | 64 ticket_hash | 96 buyer | 128 payout_mint | 160 is_demo u8 | 161 expires_at i64
#[allow(clippy::too_many_arguments)]
pub fn encode_quote(
    flight_key_hash: &[u8; 32],
    scheduled_dep: i64,
    multiplier_bps: u32,
    premium: u64,
    payout: u64,
    ticket_hash: &[u8; 32],
    buyer: &Pubkey,
    payout_mint: &Pubkey,
    is_demo: bool,
    expires_at: i64,
) -> [u8; QUOTE_LEN] {
    let mut b = [0u8; QUOTE_LEN];
    b[0..4].copy_from_slice(QUOTE_TAG);
    b[4..36].copy_from_slice(flight_key_hash);
    b[36..44].copy_from_slice(&scheduled_dep.to_le_bytes());
    b[44..48].copy_from_slice(&multiplier_bps.to_le_bytes());
    b[48..56].copy_from_slice(&premium.to_le_bytes());
    b[56..64].copy_from_slice(&payout.to_le_bytes());
    b[64..96].copy_from_slice(ticket_hash);
    b[96..128].copy_from_slice(buyer.as_ref());
    b[128..160].copy_from_slice(payout_mint.as_ref());
    b[160] = is_demo as u8;
    b[161..169].copy_from_slice(&expires_at.to_le_bytes());
    b
}

fn read_u16(data: &[u8], at: usize) -> Result<u16> {
    let bytes = data.get(at..at + 2).ok_or(CoverError::BadQuoteSignature)?;
    Ok(u16::from_le_bytes([bytes[0], bytes[1]]))
}

/// Pastikan instruksi tepat sebelum instruksi ini adalah verifikasi Ed25519 dengan
/// satu tanda tangan dari `signer` atas `expected` (pesan quote). Runtime sudah memverifikasi
/// tanda tangannya; di sini kita memastikan kunci dan pesannya yang benar, dan semua offset
/// menunjuk ke data instruksi Ed25519 itu sendiri (bukan instruksi lain).
pub fn verify_quote_signature(instructions: &AccountInfo, signer: &Pubkey, expected: &[u8]) -> Result<()> {
    let current = load_current_index_checked(instructions)? as usize;
    require!(current > 0, CoverError::BadQuoteSignature);
    let ix = load_instruction_at_checked(current - 1, instructions)?;
    require_keys_eq!(ix.program_id, ED25519_PROGRAM_ID, CoverError::BadQuoteSignature);
    require!(ix.accounts.is_empty(), CoverError::BadQuoteSignature);

    let data = &ix.data;
    require!(data.len() >= 16 && data[0] == 1, CoverError::BadQuoteSignature);
    // Ed25519SignatureOffsets mulai di byte 2
    let sig_offset = read_u16(data, 2)? as usize;
    let sig_ix = read_u16(data, 4)?;
    let pk_offset = read_u16(data, 6)? as usize;
    let pk_ix = read_u16(data, 8)?;
    let msg_offset = read_u16(data, 10)? as usize;
    let msg_size = read_u16(data, 12)? as usize;
    let msg_ix = read_u16(data, 14)?;
    require!(
        sig_ix == u16::MAX && pk_ix == u16::MAX && msg_ix == u16::MAX,
        CoverError::BadQuoteSignature
    );
    require!(data.len() >= sig_offset + 64, CoverError::BadQuoteSignature);

    let pk = data.get(pk_offset..pk_offset + 32).ok_or(CoverError::BadQuoteSignature)?;
    require!(pk == signer.as_ref(), CoverError::BadQuoteSignature);

    let msg = data.get(msg_offset..msg_offset + msg_size).ok_or(CoverError::BadQuoteSignature)?;
    require!(msg == expected, CoverError::QuoteMismatch);
    Ok(())
}
