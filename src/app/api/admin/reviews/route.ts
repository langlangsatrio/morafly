import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { HttpError, handle, json, requireAdmin } from "@/lib/api";
import { settleAll, type TickLog } from "@/lib/keeper";
import { ledger } from "@/lib/ledger";

const Body = z.object({
  flightKey: z.string().min(3).max(40),
  // void = batal, waktu pengumuman tidak diketahui: premi bersih dikembalikan.
  status: z.enum(["delayed", "departed", "cancelled", "void"]),
  delayMinutes: z.number().int().min(0).max(24 * 60).default(0),
  // Waktu pembatalan diumumkan (ISO). Sebelum polis dibeli = polis ditutup tanpa bayar.
  cancelledAt: z.string().datetime().nullish(),
});

// POST /api/admin/reviews: selesaikan penerbangan yang ditandai keeper untuk cek manual
// (sumber beda jauh, tidak ada data, atau pembatalan yang waktunya tidak diketahui).
// Hasilnya ditulis lewat jalur yang sama dengan keeper: update_flight lalu settle_policy.
export const POST = handle(async (req: NextRequest) => {
  requireAdmin(req);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Enter the flight, outcome, and delay.");
  const { flightKey, status, delayMinutes, cancelledAt } = body.data;
  const L = ledger();
  const f = await L.getFlight(flightKey);
  if (!f) throw new HttpError(404, "No flight account for this flight key.");
  const log: TickLog = [];
  if (!f.isFinal) {
    const tx = await L.updateFlight({
      flightKey,
      delayMinutes,
      status,
      cancelledAt: status === "cancelled" && cancelledAt ? new Date(cancelledAt) : null,
    });
    log.push({ flightKey, action: "update_flight", detail: `${status}, ${delayMinutes} min (manual, ${tx})` });
  }
  await settleAll(flightKey, log);
  await db.flightReview.updateMany({ where: { flightKey, resolved: false }, data: { resolved: true } });
  return json({ log });
});
