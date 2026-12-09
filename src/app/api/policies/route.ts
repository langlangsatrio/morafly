import { NextRequest } from "next/server";
import { HttpError, handle, json } from "@/lib/api";
import { ledger } from "@/lib/ledger";
import { policyDetail } from "@/lib/policyDetail";

// GET /api/policies?wallet=: polis milik wallet dan riwayat pencairannya.
export const GET = handle(async (req: NextRequest) => {
  const wallet = req.nextUrl.searchParams.get("wallet");
  if (!wallet) throw new HttpError(400, "wallet parameter is required.");
  const policies = await ledger().listPolicies(wallet);
  // Info pasar per polis butuh satu panggilan RPC per polis: hanya di halaman polis, bukan di daftar.
  return json({ policies: await Promise.all(policies.map((p) => policyDetail(p, { market: false }))) });
});
