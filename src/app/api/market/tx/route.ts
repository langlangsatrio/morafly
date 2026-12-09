import { NextRequest } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { config } from "@/lib/config";
import { HttpError, handle, json, rateLimit } from "@/lib/api";
import { chainLedger } from "@/lib/ledger";
import { tradingOpen } from "@/lib/ledger/rules";

const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("list"),
    wallet: z.string().max(64),
    policyId: z.string().regex(/^[0-9a-f]{64}$/),
    price: z.number().int().positive(), // mikro-USDC
    expiresAt: z.number().int().positive(), // detik unix
  }),
  z.object({ action: z.literal("cancel"), wallet: z.string().max(64), policyId: z.string().regex(/^[0-9a-f]{64}$/) }),
  z.object({
    action: z.literal("buy"),
    wallet: z.string().max(64),
    policyId: z.string().regex(/^[0-9a-f]{64}$/),
    expectedPrice: z.number().int().positive(),
  }),
]);

const pubkey = (s: string) => {
  try {
    return new PublicKey(s);
  } catch {
    throw new HttpError(400, "Invalid wallet address.");
  }
};

// POST /api/market/tx: transaksi pasar sekunder (pasang, batalkan, beli) untuk ditandatangani wallet.
// Aturan sebenarnya ada di program; cek di sini hanya supaya pengguna dapat pesan jelas sebelum menandatangani.
export const POST = handle(async (req: NextRequest) => {
  if (config.ledgerMode !== "chain") throw new HttpError(400, "Reselling covers needs on-chain mode.");
  rateLimit(req, "market-tx", 20, 60_000);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Incomplete request.");
  const b = body.data;
  const wallet = pubkey(b.wallet);

  const policy = await chainLedger.getPolicy(b.policyId);
  if (!policy) throw new HttpError(404, "Policy not found.");
  if (b.action === "cancel") return json({ mode: "chain", tx: await chainLedger.buildCancelListingTx(wallet, b.policyId) });

  if (policy.status !== "active") throw new HttpError(400, "This cover is already settled.");
  const flight = await chainLedger.getFlight(policy.flightKey);
  if (!flight || !tradingOpen({ ...flight, scheduledDep: new Date(flight.scheduledDep) }, new Date())) {
    throw new HttpError(400, "Trading is closed for this cover: the flight is delayed, final, or within 24 hours of departure.");
  }

  if (b.action === "list") {
    if (policy.owner !== b.wallet) throw new HttpError(403, "Only the owner of this cover can sell it.");
    if (b.price >= policy.payout) throw new HttpError(400, "Price must be below the payout.");
    return json({ mode: "chain", tx: await chainLedger.buildListTx(wallet, b.policyId, b.price, b.expiresAt) });
  }

  const listing = await chainLedger.getListing(b.policyId, policy, flight);
  if (!listing?.live) throw new HttpError(400, "This cover is no longer for sale.");
  if (listing.seller === b.wallet) throw new HttpError(400, "You already own this cover.");
  if (listing.price !== b.expectedPrice) throw new HttpError(409, "The price changed. Refresh to see the new price.");
  return json({ mode: "chain", tx: await chainLedger.buildBuyListingTx(wallet, b.policyId, b.expectedPrice) });
});
