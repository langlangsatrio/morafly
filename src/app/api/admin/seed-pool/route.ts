import { NextRequest } from "next/server";
import { z } from "zod";
import { config } from "@/lib/config";
import { HttpError, handle, json, requireAdmin } from "@/lib/api";
import { simLedger } from "@/lib/ledger";

const Body = z.object({ amount: z.number().positive().max(1_000_000) });

// POST: isi kolam simulasi dengan modal dari LP demo, supaya ada kapasitas untuk dijual.
export const POST = handle(async (req: NextRequest) => {
  requireAdmin(req);
  if (config.ledgerMode !== "sim") throw new HttpError(400, "Simulation mode only. On-chain, deposit via /pool.");
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Invalid amount.");
  return json(await simLedger.deposit("demo-lp", Math.round(body.data.amount * 1e6)));
});
