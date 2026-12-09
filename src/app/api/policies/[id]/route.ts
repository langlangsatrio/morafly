import { NextRequest } from "next/server";
import { HttpError, handle, json, rateLimit } from "@/lib/api";
import { ledger } from "@/lib/ledger";
import { policyDetail } from "@/lib/policyDetail";

// GET /api/policies/[id]: id = ticket_hash (hex), sama dengan seed akun Policy.
// Halaman polis memintanya tiap 5 detik; di mode on-chain tiap permintaan membaca beberapa akun lewat RPC.
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/policies/[id]">) => {
  rateLimit(req, "policy", 120, 60_000);
  const { id } = await ctx.params;
  if (!/^[0-9a-f]{64}$/.test(id)) throw new HttpError(400, "Invalid policy id.");
  const p = await ledger().getPolicy(id);
  if (!p) throw new HttpError(404, "Policy not found.");
  return json(await policyDetail(p));
});
