import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { config } from "@/lib/config";
import { HttpError, handle, json, rateLimit } from "@/lib/api";
import { chainLedger } from "@/lib/ledger";
import { lpMessage } from "@/lib/simMessages";

const Body = z.object({
  action: z.enum(["deposit", "request_withdraw", "withdraw"]),
  wallet: z.string(),
  amount: z.number().int().nonnegative(), // mikro-USDC untuk setor, shares untuk ajukan tarik
});

// POST /api/pool/tx: transaksi LP untuk ditandatangani wallet (atau pesan, di mode simulasi).
export const POST = handle(async (req: NextRequest) => {
  rateLimit(req, "pool-tx", 20, 60_000);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Incomplete request.");
  const { action, wallet, amount } = body.data;
  if (config.ledgerMode === "sim") {
    const nonce = randomBytes(12).toString("hex");
    const issuedAt = Math.floor(Date.now() / 1000);
    return json({ mode: "sim", message: lpMessage(action, wallet, amount, nonce, issuedAt), nonce, issuedAt });
  }
  return json({ mode: "chain", tx: await chainLedger.buildLpTx(action, new PublicKey(wallet), amount) });
});
