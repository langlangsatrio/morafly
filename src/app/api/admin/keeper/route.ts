import { NextRequest } from "next/server";
import { handle, json, requireAdmin } from "@/lib/api";
import { keeperTick } from "@/lib/keeper";

// POST: jalankan satu putaran keeper sekarang (supaya demo tidak menunggu interval worker).
export const POST = handle(async (req: NextRequest) => {
  requireAdmin(req);
  return json({ log: await keeperTick() });
});
