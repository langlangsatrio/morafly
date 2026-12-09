import { config, rules } from "@/lib/config";
import { coingeckoOnline } from "@/lib/coingecko";
import { flightApiConfigured } from "@/lib/flights/providers";
import { handle, json } from "@/lib/api";

// Konfigurasi publik untuk frontend (tanpa kunci apa pun).
export const GET = handle(async () => {
  return json({
    ledgerMode: config.ledgerMode,
    cluster: config.cluster,
    demoMode: config.demoMode,
    usdcMint: config.usdcMint,
    swapMode: config.swapMode,
    programId: config.programId,
    coingeckoOnline: coingeckoOnline(),
    flightApiConfigured: flightApiConfigured(),
    thresholdMinutes: rules.thresholdMinutes,
    feeBps: rules.feeBps,
  });
});
