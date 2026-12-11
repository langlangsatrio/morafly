import { NextRequest } from "next/server";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import bs58 from "bs58";
import { z } from "zod";
import { config } from "@/lib/config";
import { HttpError, dailyLimitPerIp, handle, json, rateLimit } from "@/lib/api";
import { connection } from "@/lib/solana";
import { db } from "@/lib/db";
import { QuotaExceeded, spend } from "@/lib/quota";
import { deskMode } from "@/lib/config";
import { listTokens } from "@/lib/coingecko";
import { testSymbol, testTokenFor } from "@/lib/testTokens";
import { recordActivitySafe } from "@/lib/activity";

const Body = z.object({ wallet: z.string() });
const USDC_AMOUNT = 200;
// Cukup untuk rent akun polis + penerbangan + ATA dan beberapa transaksi.
const SOL_AMOUNT = 0.02;
const SOL_TOP_UP_BELOW = 0.01;
// Meja tukar demo: setiap token tiruan senilai ini (harga CoinGecko token asli), supaya bisa membayar dengan
// token apa pun. Di atas premi terbesar: santunan maks 100 USDC per polis dan premi selalu di bawah santunan.
const TEST_TOKEN_USD = 120;

// POST /api/demo/faucet: beri wallet USDC uji (mint milik proyek) dan sedikit SOL untuk biaya transaksi.
// Hanya untuk mode chain + DEMO_MODE, dan hanya kalau server memegang mint authority USDC uji.
// Satu klaim per wallet per hari, plus batas harian global (kuota "faucet"), supaya SOL mint authority
// tidak bisa dikuras dengan banyak wallet baru atau header IP palsu.
export const POST = handle(async (req: NextRequest) => {
  if (!config.demoMode || config.ledgerMode !== "chain") throw new HttpError(404, "Faucet is only available in on-chain demo mode.");
  const secret = process.env.DEMO_USDC_MINT_AUTHORITY;
  if (!secret) throw new HttpError(400, "Test USDC faucet is not configured.");
  rateLimit(req, "faucet", 5, 60_000);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Invalid request.");
  let owner: PublicKey;
  try {
    owner = new PublicKey(body.data.wallet);
  } catch {
    throw new HttpError(400, "Invalid wallet address.");
  }

  const claimKey = `faucet:${owner.toBase58()}:${new Date().toISOString().slice(0, 10)}`;
  if (await db.apiCache.findUnique({ where: { key: claimKey } })) {
    throw new HttpError(429, "This wallet already got test USDC today.");
  }
  // Wallet baru gratis dibuat: batasi juga per IP per hari, supaya plafon global tidak dihabiskan satu orang.
  dailyLimitPerIp(req, "faucet", 3);
  try {
    await spend("faucet");
  } catch (e) {
    if (e instanceof QuotaExceeded) throw new HttpError(429, "The test faucet is at its daily limit. Try again tomorrow.");
    throw e;
  }
  await db.apiCache.create({ data: { key: claimKey, value: true } });

  const conn = connection();
  const authority = Keypair.fromSecretKey(bs58.decode(secret));
  const mint = new PublicKey(config.usdcMint);

  try {
    // SOL secukupnya untuk rent akun polis dan biaya transaksi.
    let sol = 0;
    if ((await conn.getBalance(owner)) < SOL_TOP_UP_BELOW * LAMPORTS_PER_SOL) {
      const tx = new Transaction().add(
        SystemProgram.transfer({ fromPubkey: authority.publicKey, toPubkey: owner, lamports: SOL_AMOUNT * LAMPORTS_PER_SOL }),
      );
      await conn.sendTransaction(tx, [authority]);
      sol = SOL_AMOUNT;
    }
    // USDC uji + token tiruan dalam satu transaksi (ATA dibuat kalau belum ada, dibayar faucet).
    const tx = new Transaction();
    const give = (m: PublicKey, amount: bigint) => {
      const ata = getAssociatedTokenAddressSync(m, owner, true);
      tx.add(createAssociatedTokenAccountIdempotentInstruction(authority.publicKey, ata, owner, m));
      tx.add(createMintToInstruction(m, ata, authority.publicKey, amount));
    };
    give(mint, BigInt(USDC_AMOUNT * 1_000_000));
    const tokens: { symbol: string; amount: number }[] = [];
    if (deskMode()) {
      const prices = await listTokens().catch(() => null);
      for (const t of prices?.online ? prices.tokens : []) {
        const tt = testTokenFor(t.mint);
        if (!tt || !(t.priceUsd > 0)) continue;
        const amount = Math.floor(TEST_TOKEN_USD / t.priceUsd);
        give(new PublicKey(tt.mint), BigInt(amount) * BigInt(10) ** BigInt(tt.decimals));
        tokens.push({ symbol: testSymbol(tt.symbol), amount });
      }
    }
    const sig = await sendAndConfirmTransaction(conn, tx, [authority], { commitment: "confirmed" });
    await recordActivitySafe(sig, { fallback: { wallet: owner.toBase58(), kind: "test_tokens" } });
    return json({ usdc: USDC_AMOUNT, sol, tokens, tx: sig });
  } catch (e) {
    // Gagal di tengah jalan (mis. RPC 429): klaim hari ini dibatalkan supaya bisa dicoba lagi.
    await db.apiCache.delete({ where: { key: claimKey } }).catch(() => {});
    throw e;
  }
});
