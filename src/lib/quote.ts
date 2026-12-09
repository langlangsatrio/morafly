import nacl from "tweetnacl";
import bs58 from "bs58";
import { PublicKey } from "@solana/web3.js";
import { config } from "./config";
import { flightKeyHash } from "./flightKey";

// Format pesan quote yang ditandatangani server dan dicek program on-chain
// (lewat instruksi Ed25519 + instructions sysvar). Little-endian, 169 byte:
//
//   0   "DCQ1"            4   tag + versi
//   4   flight_key_hash   32  sha256(flight_key)
//   36  scheduled_dep     8   i64, detik unix
//   44  multiplier_bps    4   u32
//   48  premium           8   u64, mikro-USDC
//   56  payout            8   u64, mikro-USDC
//   64  ticket_hash       32
//   96  buyer             32  pubkey wallet pembeli
//   128 payout_mint       32  token pencairan (USDC atau memecoin)
//   160 is_demo           1   u8
//   161 expires_at        8   i64, detik unix
export const QUOTE_TAG = Buffer.from("DCQ1");
export const QUOTE_LEN = 169;

export type QuoteFields = {
  flightKey: string;
  scheduledDep: number;
  multiplierBps: number;
  premium: number;
  payout: number;
  ticketHash: string; // hex
  buyer: string; // base58
  payoutMint: string; // base58
  isDemo: boolean;
  expiresAt: number;
};

export function encodeQuote(q: QuoteFields): Buffer {
  const b = Buffer.alloc(QUOTE_LEN);
  QUOTE_TAG.copy(b, 0);
  flightKeyHash(q.flightKey).copy(b, 4);
  b.writeBigInt64LE(BigInt(q.scheduledDep), 36);
  b.writeUInt32LE(q.multiplierBps, 44);
  b.writeBigUInt64LE(BigInt(q.premium), 48);
  b.writeBigUInt64LE(BigInt(q.payout), 56);
  Buffer.from(q.ticketHash, "hex").copy(b, 64);
  new PublicKey(q.buyer).toBuffer().copy(b, 96);
  new PublicKey(q.payoutMint).toBuffer().copy(b, 128);
  b.writeUInt8(q.isDemo ? 1 : 0, 160);
  b.writeBigInt64LE(BigInt(q.expiresAt), 161);
  return b;
}

function signerKeypair() {
  if (!config.quoteSignerSecret) throw new Error("QUOTE_SIGNER_SECRET is not set (npm run keys)");
  return nacl.sign.keyPair.fromSecretKey(bs58.decode(config.quoteSignerSecret));
}

export function quoteSignerPublicKey() {
  return new PublicKey(signerKeypair().publicKey);
}

export function signQuote(q: QuoteFields) {
  const message = encodeQuote(q);
  const signature = nacl.sign.detached(message, signerKeypair().secretKey);
  return { message, signature: Buffer.from(signature) };
}

export function verifyQuoteSignature(message: Buffer, signature: Buffer) {
  return nacl.sign.detached.verify(message, signature, signerKeypair().publicKey);
}

// Pesan yang ditandatangani wallet pembeli/LP di mode simulasi (pengganti tanda tangan transaksi).
export function walletActionMessage(action: string, fields: Record<string, string | number>) {
  const lines = [`mora.fly (simulation): ${action}`];
  for (const [k, v] of Object.entries(fields)) lines.push(`${k}: ${v}`);
  return lines.join("\n");
}

export function verifyWalletSignature(wallet: string, message: string, signatureB58: string) {
  try {
    return nacl.sign.detached.verify(
      new TextEncoder().encode(message),
      bs58.decode(signatureB58),
      new PublicKey(wallet).toBytes(),
    );
  } catch {
    return false;
  }
}
