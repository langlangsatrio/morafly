import { NextRequest } from "next/server";
import { z } from "zod";
import { config } from "@/lib/config";
import { HttpError, dailyLimitPerIp, handle, rateLimit } from "@/lib/api";
import { QuotaExceeded, spend } from "@/lib/quota";
import { demoTicketFor } from "@/lib/demoFlights";
import { PASSENGER_RE } from "@/lib/ticket/demo";

const Body = z.object({
  flightKey: z.string().regex(/^ZZ\d{3}-\d{4}-\d{2}-\d{2}$/),
  passenger: z.string().trim().regex(PASSENGER_RE).default("DEMO/PASSENGER MR"),
});

// POST /api/demo/eticket: e-tiket demo bertanda tangan DKIM untuk penerbangan uji (ZZ) saja, tanpa token admin.
// Kunci demo hanya diterima verifikator saat DEMO_MODE, jadi tiket ini tidak berguna di luar demo.
export const POST = handle(async (req: NextRequest) => {
  if (!config.demoMode) throw new HttpError(404, "Demo mode is off.");
  rateLimit(req, "demo-eticket", 10, 60_000);
  const body = Body.safeParse(await req.json().catch(() => ({})));
  if (!body.success) {
    const bad = body.error.issues.some((i) => i.path[0] === "passenger");
    throw new HttpError(400, bad ? "Passenger name may only contain letters, spaces, and / . ' -" : "Pick a demo flight (ZZ) first.");
  }
  // Satu e-tiket demo = satu polis demo (kode booking acak, jadi tiket tidak pernah habis). Batas per IP
  // dan global per hari hanya penahan penyalahgunaan: cukup longgar untuk mencoba ratusan kali sehari.
  dailyLimitPerIp(req, "demo-eticket", 500);
  try {
    await spend("demoticket");
  } catch (e) {
    if (e instanceof QuotaExceeded) throw new HttpError(429, "Enough demo e-tickets for today. Try again tomorrow.");
    throw e;
  }
  const t = await demoTicketFor(body.data.flightKey, body.data.passenger);
  if (!t) throw new HttpError(404, "Demo flight not found.");
  return new Response(t.eml, {
    headers: { "content-type": "message/rfc822", "content-disposition": `attachment; filename="${t.filename}"` },
  });
});
