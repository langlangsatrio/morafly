import { createHash } from "node:crypto";
import { Connection, Keypair, PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  unpackAccount,
} from "@solana/spl-token";
import bs58 from "bs58";
import { HttpError } from "./api";
import { config, deskMode } from "./config";
import { db } from "./db";
import { LedgerError } from "./ledger/types";

// Saldo token tiruan pembeli. Akun token belum ada = 0. Galat RPC tidak dianggap saldo kosong: dulu RPC yang
// sibuk membuat pembeli melihat "You need X and have 0" padahal saldonya cukup.
export async function testTokenBalance(conn: Connection, mint: PublicKey, owner: PublicKey): Promise<bigint> {
  const ata = getAssociatedTokenAddressSync(mint, owner);
  const info = await conn.getAccountInfo(ata).catch(() => {
    throw new HttpError(503, "Solana devnet is busy right now. Try again in a few seconds.");
  });
  return info ? unpackAccount(ata, info).amount : BigInt(0);
}

// Meja tukar demo (devnet, SWAP_MODE=desk). Di mainnet Jupiter menukar token; di devnet tidak ada pasar untuk
// token tiruan, jadi meja ini menukarnya dengan harga CoinGecko token aslinya:
//   bayar:  pembeli mengirim token tiruan ke meja, meja mencetak USDC uji senilai premi, lalu create_policy
//           menarik premi itu. Semuanya dalam satu transaksi, dengan jumlah token dari quote yang ditandatangani.
//   cair:   meja mencetak token tiruan ke keeper, lalu settle_policy_in_token membayar USDC santunan ke keeper
//           dan keeper mengirim token itu ke pemilik polis (lihat chain.ts settlePolicy).
// Kunci meja = mint authority USDC uji dan semua token tiruan (DEMO_USDC_MINT_AUTHORITY).

export function deskKeypair(): Keypair {
  const s = process.env.DEMO_USDC_MINT_AUTHORITY?.trim();
  if (!s) throw new Error("DEMO_USDC_MINT_AUTHORITY is not set");
  return Keypair.fromSecretKey(bs58.decode(s));
}

const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);

/** Jumlah token senilai `usdMicro` (mikro-USD) pada harga `priceUsd`, dalam satuan terkecil token. */
export function tokenUnitsForUsd(usdMicro: number, priceUsd: number, decimals: number, round: "up" | "down"): bigint {
  const units = (usdMicro / 1e6 / priceUsd) * 10 ** decimals;
  return BigInt(round === "up" ? Math.ceil(units) : Math.floor(units));
}

/** Satuan terkecil → desimal tanpa nol di belakang: 123450000n, 5 → "1234.5". */
export function fromBaseUnits(v: bigint, decimals: number): string {
  const s = v.toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

/** Desimal (string) → satuan terkecil, tanpa float. Digit di belakang `decimals` dibulatkan ke atas. */
export function toBaseUnits(amount: string, decimals: number): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  if (!m) throw new Error(`Invalid token amount: ${amount}`);
  const frac = m[2] ?? "";
  let v = BigInt(m[1] + frac.slice(0, decimals).padEnd(decimals, "0"));
  if (/[1-9]/.test(frac.slice(decimals))) v += BigInt(1);
  return v;
}

/** Instruksi bayar lewat meja: token tiruan pembeli → meja, meja mencetak premi dalam USDC uji ke pembeli.
 *  Transaksinya (dengan Ed25519 + create_policy) mepet batas 1232 byte, jadi ATA hanya dibuat kalau belum ada. */
export async function deskPayIxs(
  conn: Connection,
  o: { buyer: PublicKey; testMint: PublicKey; decimals: number; amount: bigint; usdcMicro: number },
) {
  const desk = deskKeypair().publicKey;
  const usdc = new PublicKey(config.usdcMint);
  const [buyerUsdc, deskTok] = await conn.getMultipleAccountsInfo([ata(usdc, o.buyer), ata(o.testMint, desk)]);
  return [
    ...(buyerUsdc ? [] : [createAssociatedTokenAccountIdempotentInstruction(o.buyer, ata(usdc, o.buyer), o.buyer, usdc)]),
    ...(deskTok ? [] : [createAssociatedTokenAccountIdempotentInstruction(o.buyer, ata(o.testMint, desk), desk, o.testMint)]),
    createTransferCheckedInstruction(ata(o.testMint, o.buyer), o.testMint, ata(o.testMint, desk), o.buyer, o.amount, o.decimals),
    createMintToInstruction(usdc, ata(usdc, o.buyer), desk, o.usdcMicro),
  ];
}

/** Meja mencetak token tiruan ke `to` (sumber santunan keeper). */
export function deskMintIx(testMint: PublicKey, to: PublicKey, amount: bigint) {
  return createMintToInstruction(testMint, to, deskKeypair().publicKey, amount);
}

// ---- Tanda tangan meja untuk transaksi yang ditandatangani wallet ----
// Wallet menandatangani lebih dulu (sebagian wallet menambah instruksi saat menandatangani), lalu /api/tx/send
// menambah tanda tangan meja. Meja hanya menandatangani instruksi yang tadi dirakit server untuk quote ini, dan
// hanya kalau semua instruksi pasangannya (bayar token + create_policy) ada di transaksi yang sama: mencetak
// USDC tanpa membayar token, atau tanpa membeli polis, tidak bisa.

const ixHash = (ix: TransactionInstruction) =>
  createHash("sha256")
    .update(ix.programId.toBuffer())
    .update(Buffer.concat(ix.keys.map((k) => k.pubkey.toBuffer())))
    .update(ix.data)
    .digest("hex");

type Approval = { hashes: string[]; expiresAt: string };

export async function approveDeskBundle(ixs: TransactionInstruction[], expiresAt: Date) {
  const desk = deskKeypair().publicKey;
  const value: Approval = { hashes: ixs.map(ixHash), expiresAt: expiresAt.toISOString() };
  for (const ix of ixs.filter((i) => i.keys.some((k) => k.isSigner && k.pubkey.equals(desk)))) {
    const key = `desk:${ixHash(ix)}`;
    await db.apiCache.upsert({ where: { key }, create: { key, value }, update: { value, fetchedAt: new Date() } });
  }
}

/** Tambah tanda tangan meja kalau transaksi memintanya dan isinya disetujui. Mengembalikan kunci persetujuan
 *  yang dipakai (hapus dengan consumeDeskApprovals setelah transaksi masuk). */
export async function cosignWithDesk(tx: VersionedTransaction): Promise<string[]> {
  const secret = process.env.DEMO_USDC_MINT_AUTHORITY?.trim();
  if (!secret) return [];
  const desk = deskKeypair();
  const keys = tx.message.staticAccountKeys;
  const idx = keys.findIndex((k) => k.equals(desk.publicKey));
  if (idx < 0 || idx >= tx.message.header.numRequiredSignatures) return [];
  if (!deskMode() || tx.message.addressTableLookups.length > 0) throw new LedgerError("This swap is not available.");

  const ixs = TransactionMessage.decompile(tx.message).instructions;
  const present = new Set(ixs.map(ixHash));
  const used: string[] = [];
  for (const ix of ixs.filter((i) => i.keys.some((k) => k.pubkey.equals(desk.publicKey)))) {
    const key = `desk:${ixHash(ix)}`;
    const row = await db.apiCache.findUnique({ where: { key } });
    const a = row?.value as Approval | undefined;
    if (!a || new Date(a.expiresAt) < new Date() || !a.hashes.every((h) => present.has(h))) {
      throw new LedgerError("This swap was changed or has expired. Get a new quote.");
    }
    used.push(key);
  }
  tx.sign([desk]);
  return used;
}

export async function consumeDeskApprovals(keys: string[]) {
  if (keys.length) await db.apiCache.deleteMany({ where: { key: { in: keys } } });
}
