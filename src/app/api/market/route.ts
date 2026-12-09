import { NextRequest } from "next/server";
import { config } from "@/lib/config";
import { handle, json, rateLimit } from "@/lib/api";
import { RESALE_FEE_BPS } from "@/lib/ledger/rules";
import { marketFeed } from "@/lib/marketFeed";
import { parseMarketQuery, queryMarket } from "@/lib/marketQuery";
import { sampleMarket, type MarketResponse } from "@/lib/marketSample";

// GET /api/market?q=&sort=&filter=&page=&size=: cover yang sedang dijual dan masih bisa dibeli (pasar sekunder),
// dikelompokkan per penerbangan, dengan riwayat harga (listing + penjualan) untuk grafik.
// Isi pasar di-cache dan dipakai bersama (marketFeed.ts, juga lewat Redis kalau ada); pencarian, saringan, urutan,
// dan halaman dihitung di atasnya per permintaan (marketQuery.ts).
// Mode simulasi tidak punya pasar: yang dikirim contoh (sample: true, enabled: false), lewat saringan yang sama.
export const GET = handle(async (req: NextRequest) => {
  rateLimit(req, "market", 60, 60_000);
  const query = parseMarketQuery(req.nextUrl.searchParams);
  if (config.ledgerMode !== "chain") return json({ ...queryMarket(sampleMarket(RESALE_FEE_BPS), query), enabled: false });
  const feed = (await marketFeed()) as unknown as MarketResponse;
  return json(queryMarket(feed, query));
});
