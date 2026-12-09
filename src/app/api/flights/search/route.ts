import { NextRequest } from "next/server";
import { handle, json, rateLimit } from "@/lib/api";
import { eligibility, lookupFlight, offerFor } from "@/lib/offer";

// GET /api/flights/search?flight=GA402&date=2026-12-20
// Cari penerbangan, cek masih bisa dibeli, dan kembalikan penawaran (pengali, rentang premi).
export const GET = handle(async (req: NextRequest) => {
  rateLimit(req, "search", 30, 60_000);
  const flight = req.nextUrl.searchParams.get("flight") ?? "";
  const date = req.nextUrl.searchParams.get("date") ?? "";
  const info = await lookupFlight(flight, date);
  const elig = await eligibility(info);
  const offer = elig.eligible ? await offerFor(info) : null;
  return json({
    flight: { ...info, scheduledDep: info.scheduledDep.toISOString(), cancelledAt: info.cancelledAt?.toISOString() ?? null },
    ...elig,
    offer,
  });
});
