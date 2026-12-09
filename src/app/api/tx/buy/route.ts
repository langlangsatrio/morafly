import { NextRequest } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { config, deskMode } from "@/lib/config";
import { db } from "@/lib/db";
import { demoControlKey } from "@/lib/demoControl";
import { HttpError, handle, json, rateLimit } from "@/lib/api";
import { USDC_MAINNET, freshToken } from "@/lib/coingecko";
import { planSwapToUsdc } from "@/lib/jupiter";
import { chainLedger } from "@/lib/ledger";
import { connection } from "@/lib/solana";
import { buyMessage } from "@/lib/simMessages";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { approveDeskBundle, deskPayIxs, fromBaseUnits, toBaseUnits } from "@/lib/desk";
import { testSymbol, testTokenFor } from "@/lib/testTokens";

const Body = z.object({ quoteId: z.string(), wallet: z.string() });

// POST /api/tx/buy: rakit transaksi (tukar Jupiter + Ed25519 quote + create_policy) untuk ditandatangani wallet.
// Mode simulasi: kembalikan pesan yang ditandatangani wallet sebagai pengganti transaksi.
export const POST = handle(async (req: NextRequest) => {
  rateLimit(req, "tx-buy", 20, 60_000);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Incomplete request.");
  const q = await db.quote.findUnique({ where: { id: body.data.quoteId } });
  if (!q || q.wallet !== body.data.wallet) throw new HttpError(404, "Quote not found.");
  if (q.usedAt) throw new HttpError(400, "Quote already used.");
  if (q.expiresAt < new Date()) throw new HttpError(400, "Quote expired, request a new one.");

  if (config.ledgerMode === "sim") {
    return json({ mode: "sim", message: buyMessage(q) });
  }

  const buyer = new PublicKey(q.wallet);
  const payWithUsdc = q.payToken === USDC_MAINNET || q.payToken === config.usdcMint;
  let swap;
  let deskBundle = false;
  if (!payWithUsdc && deskMode()) {
    // Meja tukar demo (devnet): bayar dengan token tiruan sejumlah yang tertulis di quote.
    const tt = testTokenFor(q.payToken);
    if (!tt) throw new HttpError(400, "On devnet you can pay with USDC or one of the test tokens.");
    const mint = new PublicKey(tt.mint);
    const amount = toBaseUnits(q.payTokenAmt, tt.decimals);
    const have = await connection()
      .getTokenAccountBalance(getAssociatedTokenAddressSync(mint, buyer))
      .then((r) => BigInt(r.value.amount))
      .catch(() => BigInt(0));
    if (have < amount) {
      throw new HttpError(
        400,
        `You need ${fromBaseUnits(amount, tt.decimals)} ${testSymbol(tt.symbol)} and have ${fromBaseUnits(have, tt.decimals)}. Get test tokens below.`,
      );
    }
    swap = {
      instructions: await deskPayIxs(connection(), { buyer, testMint: mint, decimals: tt.decimals, amount, usdcMicro: Number(q.premium) }),
      lookupTables: [],
    };
    deskBundle = true;
  } else if (!payWithUsdc) {
    if (config.swapMode !== "jupiter") {
      throw new HttpError(400, "Paying with tokens other than USDC needs Jupiter (mainnet). On devnet, pay with USDC.");
    }
    const t = await freshToken(q.payToken);
    if (!t) throw new HttpError(400, "Token price unavailable.");
    swap = await planSwapToUsdc({
      conn: connection(),
      user: buyer,
      inputMint: q.payToken,
      inputDecimals: t.decimals,
      usdcOut: Number(q.premium),
      cgPriceUsd: t.priceUsd,
    });
  }
  const tx = await chainLedger.buildCreatePolicyTx({
    quoteMessage: Buffer.from(q.message, "base64"),
    quoteSignature: Buffer.from(q.signature, "base64"),
    buyer,
    flightKey: q.flightKey,
    ticketHash: q.ticketHash,
    scheduledDep: Math.floor(q.scheduledDep.getTime() / 1000),
    multiplierBps: q.multiplierBps,
    premium: Number(q.premium),
    payout: Number(q.payout),
    payoutMint: q.payoutMint,
    isDemo: q.isDemo,
    expiresAt: Math.floor(q.expiresAt.getTime() / 1000),
    swap,
    // Meja tukar: /api/tx/send hanya menambah tanda tangan meja untuk instruksi yang dirakit di sini.
    onInstructions: deskBundle ? (ixs) => approveDeskBundle(ixs, new Date(q.expiresAt.getTime() + 120_000)) : undefined,
  });
  return json({ mode: "chain", tx, policyId: q.ticketHash, demoKey: q.isDemo ? demoControlKey(q.ticketHash, q.wallet) : undefined });
});
