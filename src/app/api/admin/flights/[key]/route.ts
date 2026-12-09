import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { HttpError, handle, json, requireAdmin } from "@/lib/api";

const Body = z.object({
  delayMinutes: z.number().int().min(0).max(24 * 60).optional(),
  status: z.enum(["scheduled", "delayed", "departed", "cancelled"]).optional(),
});

// PATCH: atur delay/status penerbangan uji. Keeper membacanya seperti data API penerbangan asli.
export const PATCH = handle(async (req: NextRequest, ctx: RouteContext<"/api/admin/flights/[key]">) => {
  requireAdmin(req);
  const { key } = await ctx.params;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Invalid data.");
  const f = await db.testFlight.findUnique({ where: { flightKey: key } });
  if (!f) throw new HttpError(404, "Demo flight not found.");
  const delayMinutes = body.data.delayMinutes ?? f.delayMinutes;
  let status = body.data.status ?? f.status;
  if (!body.data.status && status === "scheduled" && delayMinutes > 0) status = "delayed";
  if (!body.data.status && status === "delayed" && delayMinutes === 0) status = "scheduled";
  const updated = await db.testFlight.update({
    where: { flightKey: key },
    data: {
      delayMinutes,
      status,
      cancelledAt: status === "cancelled" ? (f.cancelledAt ?? new Date()) : null,
    },
  });
  return json(updated);
});
