import { NextRequest } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { HttpError, handle, json, rateLimit } from "@/lib/api";
import { walletActivity } from "@/lib/activity";
import { config } from "@/lib/config";

// GET /api/activity?wallet=: uang yang keluar dan masuk wallet lewat mora.fly (beli, jual, santunan, refund, pool),
// terbaru dulu, plus ringkasan belanja vs terima untuk cover.
export const GET = handle(async (req: NextRequest) => {
  rateLimit(req, "activity", 60, 60_000);
  const wallet = req.nextUrl.searchParams.get("wallet") ?? "";
  try {
    new PublicKey(wallet);
  } catch {
    throw new HttpError(400, "A valid wallet parameter is required.");
  }
  if (config.ledgerMode !== "chain") return json({ supported: false, summary: null, items: [] });
  return json({ supported: true, ...(await walletActivity(wallet)) });
});
