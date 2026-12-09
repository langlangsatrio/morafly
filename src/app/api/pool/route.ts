import { NextRequest } from "next/server";
import { withdrawCooldownSec } from "@/lib/config";
import { handle, json } from "@/lib/api";
import { ledger } from "@/lib/ledger";

// GET /api/pool?wallet=: nilai kolam, dana terkunci, dana bebas, imbal hasil, dan posisi LP wallet.
export const GET = handle(async (req: NextRequest) => {
  const wallet = req.nextUrl.searchParams.get("wallet");
  const L = ledger();
  const pool = await L.getPool();
  const [lp, lps] = await Promise.all([wallet ? L.getLp(wallet) : null, L.listLps(10)]);
  return json({
    pool,
    // Imbal hasil sejak awal = kenaikan nilai 1 share (premi bersih masuk, santunan keluar).
    returnSinceStart: pool.totalShares ? pool.sharePrice - 1 : 0,
    lp,
    lps: lps.lps,
    lpCount: lps.count,
    withdrawCooldownSec: withdrawCooldownSec(),
    // Penarikan dibayar keeper setelah masa tunggu; pemilik boleh menarik sendiri setelah satu masa tunggu lagi.
    ownerWithdrawAfterSec: withdrawCooldownSec(),
  });
});
