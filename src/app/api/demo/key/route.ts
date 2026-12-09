import { NextRequest } from "next/server";
import { z } from "zod";
import { config } from "@/lib/config";
import { db } from "@/lib/db";
import { DEMO_KEY_MAX_AGE_SEC, demoControlKey, demoKeyMessage } from "@/lib/demoControl";
import { HttpError, handle, json, rateLimit } from "@/lib/api";
import { ledger } from "@/lib/ledger";
import { verifyWalletSignature } from "@/lib/quote";

const Body = z.object({
  policyId: z.string().regex(/^[0-9a-f]{64}$/),
  wallet: z.string().max(64),
  issuedAt: z.number().int().optional(),
  signature: z.string().max(128).optional(),
});

// POST /api/demo/key: kunci tombol demo untuk PEMILIK SAAT INI (mis. setelah membeli cover di pasar sekunder).
// Tanpa signature: kembalikan pesan untuk ditandatangani wallet. Dengan signature: periksa tanda tangan
// dan kepemilikan on-chain, lalu berikan kuncinya. Signature transaksi pembelian tidak cukup sebagai bukti,
// karena signature itu publik di explorer.
export const POST = handle(async (req: NextRequest) => {
  if (!config.demoMode) throw new HttpError(404, "Demo mode is off.");
  rateLimit(req, "demo-key", 20, 60_000);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Invalid request.");
  const { policyId, wallet, issuedAt, signature } = body.data;

  const policy = await ledger().getPolicy(policyId);
  if (!policy) throw new HttpError(404, "Policy not found.");
  if (policy.owner !== wallet) throw new HttpError(403, "Only the current owner of this cover can unlock its demo controls.");
  if (!(await db.testFlight.findUnique({ where: { flightKey: policy.flightKey } }))) {
    throw new HttpError(400, "Demo controls only exist for demo flights (ZZ).");
  }

  if (!signature || !issuedAt) {
    const now = Math.floor(Date.now() / 1000);
    return json({ message: demoKeyMessage(policyId, wallet, now), issuedAt: now });
  }
  if (Math.abs(Math.floor(Date.now() / 1000) - issuedAt) > DEMO_KEY_MAX_AGE_SEC) {
    throw new HttpError(400, "The signed message expired. Try again.");
  }
  if (!verifyWalletSignature(wallet, demoKeyMessage(policyId, wallet, issuedAt), signature)) {
    throw new HttpError(401, "Invalid wallet signature.");
  }
  return json({ key: demoControlKey(policyId, wallet) });
});
