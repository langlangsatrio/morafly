import { NextRequest } from "next/server";
import { z } from "zod";
import { config } from "@/lib/config";
import { db } from "@/lib/db";
import { demoControlKey } from "@/lib/demoControl";
import { HttpError, handle, json } from "@/lib/api";
import { simLedger } from "@/lib/ledger";
import { verifyWalletSignature } from "@/lib/quote";
import { buyMessage } from "@/lib/simMessages";

const Body = z.object({ quoteId: z.string(), wallet: z.string(), signature: z.string() });

// POST /api/sim/buy: create_policy versi simulasi. Wallet menandatangani pesan, bukan transaksi.
export const POST = handle(async (req: NextRequest) => {
  if (config.ledgerMode !== "sim") throw new HttpError(404, "Simulation mode is off.");
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Incomplete request.");
  const q = await db.quote.findUnique({ where: { id: body.data.quoteId } });
  if (!q) throw new HttpError(404, "Quote not found.");
  if (!verifyWalletSignature(body.data.wallet, buyMessage(q), body.data.signature)) {
    throw new HttpError(401, "Invalid wallet signature.");
  }
  const r = await simLedger.createPolicy(q.id, body.data.wallet);
  return json({ ...r, demoKey: q.isDemo ? demoControlKey(r.policyId, body.data.wallet) : undefined });
});
