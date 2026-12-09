import { NextRequest } from "next/server";
import { z } from "zod";
import { config } from "@/lib/config";
import { db } from "@/lib/db";
import { checkDemoControlKey } from "@/lib/demoControl";
import { HttpError, handle, json, rateLimit } from "@/lib/api";
import { keeperTickFlight } from "@/lib/keeper";
import { ledger } from "@/lib/ledger";
import { policyDetail } from "@/lib/policyDetail";

const Body = z.object({
  policyId: z.string().regex(/^[0-9a-f]{64}$/),
  scenario: z.enum(["delay30", "delay65", "cancel", "depart"]),
  // Kunci dari pembelian (lihat demoControl.ts): hanya browser pembeli yang boleh mengubah penerbangan demonya.
  key: z.string().max(64).nullish(),
});

const SCENARIOS = {
  delay30: { delayMinutes: 30, status: "delayed" },
  delay65: { delayMinutes: 65, status: "delayed" },
  cancel: { delayMinutes: 0, status: "cancelled" },
  depart: { delayMinutes: 0, status: "departed" },
} as const;

// POST /api/demo/simulate: hanya untuk penerbangan uji (kode ZZ) saat DEMO_MODE aktif.
// Mengubah status penerbangan uji, lalu menjalankan keeper untuk penerbangan itu saja.
// Pencairan tetap lewat jalur keeper → update_flight → settle_policy yang sama dengan data asli.
export const POST = handle(async (req: NextRequest) => {
  if (!config.demoMode) throw new HttpError(404, "Demo mode is off.");
  rateLimit(req, "simulate", 20, 60_000);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Invalid request.");
  const policy = await ledger().getPolicy(body.data.policyId);
  if (!policy) throw new HttpError(404, "Policy not found.");
  // Kunci terikat ke pemilik saat ini: setelah cover terjual, kunci penjual tidak berlaku lagi.
  if (!checkDemoControlKey(policy.id, policy.owner, body.data.key ?? undefined)) {
    throw new HttpError(403, "Demo controls belong to the current owner of this cover. Unlock them with that wallet.");
  }
  const test = await db.testFlight.findUnique({ where: { flightKey: policy.flightKey } });
  if (!test) throw new HttpError(400, "Simulation only works on demo flights (ZZ).");
  if (policy.status !== "active") throw new HttpError(400, "This policy is already settled.");

  const s = SCENARIOS[body.data.scenario];
  await db.testFlight.update({
    where: { flightKey: test.flightKey },
    data: {
      delayMinutes: s.delayMinutes,
      status: s.status,
      cancelledAt: s.status === "cancelled" ? (test.cancelledAt ?? new Date()) : null,
    },
  });
  const log = await keeperTickFlight(test.flightKey);
  const updated = await ledger().getPolicy(policy.id);
  return json({ log, detail: updated ? await policyDetail(updated) : null });
});
