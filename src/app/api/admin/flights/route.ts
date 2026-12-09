import { NextRequest } from "next/server";
import { z } from "zod";
import { config } from "@/lib/config";
import { db } from "@/lib/db";
import { HttpError, handle, json, requireAdmin } from "@/lib/api";
import { createDemoFlight } from "@/lib/demoFlights";
import { ledger } from "@/lib/ledger";
import { usageToday } from "@/lib/quota";

// GET: daftar penerbangan uji beserta status akun Flight-nya dan flag cek manual.
export const GET = handle(async (req: NextRequest) => {
  requireAdmin(req);
  const flights = await db.testFlight.findMany({ orderBy: { createdAt: "desc" }, take: 30 });
  const L = ledger();
  const rows = await Promise.all(
    flights.map(async (f) => ({
      ...f,
      onchain: await L.getFlight(f.flightKey),
      activePolicies: (await L.activePolicyIds(f.flightKey)).length,
    })),
  );
  const reviews = await db.flightReview.findMany({ where: { resolved: false }, orderBy: { createdAt: "desc" }, take: 20 });
  return json({ flights: rows, reviews, ledgerMode: config.ledgerMode, usage: await usageToday() });
});

const Body = z.object({
  origin: z.string().length(3),
  destination: z.string().length(3),
  departInMinutes: z.number().int().min(5).max(7 * 24 * 60),
  weather: z.enum(["clear", "moderate", "bad", "severe"]).nullish(),
});

// POST: buat penerbangan uji (kode ZZ) dengan jadwal sekian menit dari sekarang.
export const POST = handle(async (req: NextRequest) => {
  requireAdmin(req);
  if (!config.demoMode) throw new HttpError(400, "DEMO_MODE is off.");
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Enter origin, destination (3-letter codes), and departure time.");
  return json(await createDemoFlight(body.data));
});
