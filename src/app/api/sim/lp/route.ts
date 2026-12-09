import { NextRequest } from "next/server";
import { z } from "zod";
import { config } from "@/lib/config";
import { HttpError, handle, json } from "@/lib/api";
import { simLedger } from "@/lib/ledger";
import { db } from "@/lib/db";
import { verifyWalletSignature } from "@/lib/quote";
import { lpMessage } from "@/lib/simMessages";

const Body = z.object({
  action: z.enum(["deposit", "request_withdraw", "withdraw"]),
  wallet: z.string(),
  amount: z.number().int().nonnegative(),
  signature: z.string(),
  nonce: z.string().regex(/^[0-9a-f]{24}$/),
  issuedAt: z.number().int(),
});
const MAX_AGE_SEC = 5 * 60;

// POST /api/sim/lp: setor / ajukan tarik / tarik modal versi simulasi.
export const POST = handle(async (req: NextRequest) => {
  if (config.ledgerMode !== "sim") throw new HttpError(404, "Simulation mode is off.");
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Incomplete request.");
  const { action, wallet, amount, signature, nonce, issuedAt } = body.data;
  if (Math.abs(Date.now() / 1000 - issuedAt) > MAX_AGE_SEC) throw new HttpError(400, "This request expired. Try again.");
  if (!verifyWalletSignature(wallet, lpMessage(action, wallet, amount, nonce, issuedAt), signature)) {
    throw new HttpError(401, "Invalid wallet signature.");
  }
  // Satu tanda tangan satu kali: nonce yang sudah dipakai ditolak (kunci unik di ApiCache).
  try {
    await db.apiCache.create({ data: { key: `simlp:${nonce}`, value: { wallet, action } } });
  } catch {
    throw new HttpError(409, "This signed request was already used.");
  }
  if (action === "deposit") return json(await simLedger.deposit(wallet, amount));
  if (action === "request_withdraw") return json(await simLedger.requestWithdraw(wallet, amount));
  return json(await simLedger.withdraw(wallet));
});
