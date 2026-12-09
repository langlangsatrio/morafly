import { NextRequest } from "next/server";
import { z } from "zod";
import { HttpError, handle, requireAdmin } from "@/lib/api";
import { demoTicketFor } from "@/lib/demoFlights";
import { PASSENGER_RE } from "@/lib/ticket/demo";

const Body = z.object({ flightKey: z.string(), passenger: z.string().trim().regex(PASSENGER_RE) });

// POST: buat e-tiket .eml bertanda tangan DKIM untuk penerbangan uji.
export const POST = handle(async (req: NextRequest) => {
  requireAdmin(req);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Enter a passenger name (letters, spaces, and / . ' - only).");
  const t = await demoTicketFor(body.data.flightKey, body.data.passenger);
  if (!t) throw new HttpError(404, "Demo flight not found.");
  return new Response(t.eml, {
    headers: { "content-type": "message/rfc822", "content-disposition": `attachment; filename="${t.filename}"` },
  });
});
