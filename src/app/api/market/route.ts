import { NextRequest } from "next/server";
import { config } from "@/lib/config";
import { handle, json, rateLimit } from "@/lib/api";
import { RESALE_FEE_BPS } from "@/lib/ledger/rules";
import { marketFeed } from "@/lib/marketFeed";

// GET /api/market: cover yang sedang dijual dan masih bisa dibeli (pasar sekunder, hanya mode on-chain),
// dikelompokkan per penerbangan, dengan riwayat harga (listing + penjualan) untuk grafik.
// Hasilnya di-cache beberapa detik dan dipakai bersama (lihat marketFeed.ts).
export const GET = handle(async (req: NextRequest) => {
  if (config.ledgerMode !== "chain") return json({ enabled: false, feeBps: RESALE_FEE_BPS, listings: [], flights: [] });
  rateLimit(req, "market", 60, 60_000);
  return json(await marketFeed());
});
