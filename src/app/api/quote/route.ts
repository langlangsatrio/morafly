import { NextRequest } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { config, deskMode, rules } from "@/lib/config";
import { db } from "@/lib/db";
import { HttpError, handle, json, rateLimit } from "@/lib/api";
import { USDC_MAINNET, freshToken, listTokens } from "@/lib/coingecko";
import { eligibility, lookupFlightKey, offerFor } from "@/lib/offer";
import { payoutFor } from "@/lib/pricing";
import { signQuote } from "@/lib/quote";
import { toMicro } from "@/lib/money";
import { fromBaseUnits, tokenUnitsForUsd } from "@/lib/desk";
import { payableTestTokenFor, testSymbol, testTokenFor } from "@/lib/testTokens";

const Body = z.object({
  flightKey: z.string(),
  ticketHash: z.string().regex(/^[0-9a-f]{64}$/),
  premium: z.number().positive(), // USDC
  payToken: z.string(),
  payoutMint: z.string(),
  wallet: z.string(),
});

const isUsdc = (mint: string) => mint === USDC_MAINNET || mint === config.usdcMint;

// POST /api/quote: hitung santunan dan jumlah token, tandatangani Ed25519, berlaku 60 detik.
export const POST = handle(async (req: NextRequest) => {
  rateLimit(req, "quote", 20, 60_000);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Incomplete quote request.");
  const { flightKey, ticketHash, payToken, payoutMint, wallet } = body.data;
  try {
    new PublicKey(wallet);
  } catch {
    throw new HttpError(400, "Invalid wallet address.");
  }

  const ticket = await db.ticket.findUnique({ where: { ticketHash } });
  if (!ticket || ticket.flightKey !== flightKey) throw new HttpError(400, "Verify your e-ticket for this flight first.");

  const info = await lookupFlightKey(flightKey);
  const elig = await eligibility(info);
  if (!elig.eligible) throw new HttpError(400, elig.reason ?? "This flight cannot be covered.");
  const offer = await offerFor(info);
  if (!offer.forSale) throw new HttpError(400, offer.reason ?? "This flight cannot be priced right now.");
  if (!offer.capacityOk)
    throw new HttpError(
      400,
      offer.limitedBy === "airport-day"
        ? `Today's cover limit for flights from ${info.origin} is reached.`
        : "Pool capacity for this flight is currently full.",
    );

  const premium = Math.round(toMicro(body.data.premium) / offer.range.step) * offer.range.step;
  if (premium < offer.range.min || premium > offer.range.max)
    throw new HttpError(400, `Premium must be between ${offer.range.min / 1e6} and ${offer.range.max / 1e6} USDC.`);
  const payout = payoutFor(premium, offer.multiplierBps);
  if (payout > offer.maxPayout) throw new HttpError(400, "Payout exceeds the current limit.");

  // Token bayar dan token cair harus lolos saringan CoinGecko. Kalau keduanya USDC, daftar token tidak
  // dibutuhkan: langkah bayar tidak ikut menunggu (atau gagal karena) CoinGecko.
  const tokens = isUsdc(payToken) && isUsdc(payoutMint) ? [] : (await listTokens()).tokens;
  const allowed = (mint: string) => isUsdc(mint) || tokens.some((t) => t.mint === mint && t.eligible);
  if (!allowed(payToken)) throw new HttpError(400, "This payment token does not pass the liquidity filter.");
  if (!allowed(payoutMint)) throw new HttpError(400, "This payout token does not pass the liquidity filter.");
  // On-chain: santunan dalam token pilihan diantar keeper lewat settle_policy_in_token. Saat ini hanya meja tukar
  // demo (devnet) yang bisa mengantarnya; di mainnet pencairan tetap USDC. Jangan biarkan pembeli memilih token
  // yang tidak akan dia terima.
  const desk = deskMode();
  if (config.ledgerMode === "chain" && !isUsdc(payoutMint) && !(desk && testTokenFor(payoutMint))) {
    throw new HttpError(400, "On-chain payouts are in USDC for this token. Pick USDC as the payout token.");
  }
  if (desk && !isUsdc(payToken) && !payableTestTokenFor(payToken)) {
    throw new HttpError(400, "On devnet you can pay with USDC, tBONK, tWIF or tJUP.");
  }

  let payTokenAmt = (premium / 1e6).toFixed(6);
  let payTokenSymbol = "USDC";
  let priceUsd = 1;
  if (!isUsdc(payToken)) {
    const t = await freshToken(payToken);
    if (!t?.eligible) throw new HttpError(400, "Token price unavailable.");
    priceUsd = t.priceUsd;
    payTokenSymbol = t.symbol;
    const tt = desk ? testTokenFor(payToken) : null;
    if (tt) {
      // Meja tukar demo: tepat di harga CoinGecko token asli, dibulatkan ke atas ke satuan terkecil.
      payTokenSymbol = testSymbol(t.symbol);
      payTokenAmt = fromBaseUnits(tokenUnitsForUsd(premium, t.priceUsd, tt.decimals, "up"), tt.decimals);
    } else {
      // premi dalam USDC dibagi harga token; ditambah ruang slippage 1% (Jupiter ExactOut memakai yang perlu saja)
      payTokenAmt = (((premium / 1e6) / t.priceUsd) * (1 + rules.maxSlippageBps / 10_000)).toPrecision(8);
    }
  }

  const now = Math.floor(Date.now() / 1000);
  const fields = {
    flightKey,
    scheduledDep: Math.floor(info.scheduledDep.getTime() / 1000),
    multiplierBps: offer.multiplierBps,
    premium,
    payout,
    ticketHash,
    buyer: wallet,
    // Di devnet polis menyimpan mint token tiruan: itu yang diantar keeper saat cair.
    payoutMint: isUsdc(payoutMint) ? config.usdcMint : desk ? testTokenFor(payoutMint)!.mint : payoutMint,
    isDemo: info.isDemo,
    expiresAt: now + rules.quoteTtlSec,
  };
  const { message, signature } = signQuote(fields);
  const q = await db.quote.create({
    data: {
      wallet,
      flightKey,
      ticketHash,
      scheduledDep: info.scheduledDep,
      multiplierBps: fields.multiplierBps,
      premium: BigInt(premium),
      payout: BigInt(payout),
      payToken,
      payTokenAmt,
      payoutMint: fields.payoutMint,
      isDemo: info.isDemo,
      message: message.toString("base64"),
      signature: signature.toString("base64"),
      expiresAt: new Date(fields.expiresAt * 1000),
    },
  });
  return json({
    id: q.id,
    premium,
    payout,
    multiplierBps: fields.multiplierBps,
    payToken,
    payTokenSymbol,
    payTokenAmt,
    priceUsd,
    payoutMint: fields.payoutMint,
    expiresAt: new Date(fields.expiresAt * 1000).toISOString(),
    attribution: "Data by CoinGecko API",
  });
});
