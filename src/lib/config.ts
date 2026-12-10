// Konfigurasi server. Jangan diimpor dari komponen client.

function env(name: string, fallback = ""): string {
  return process.env[name]?.trim() || fallback;
}

export const USDC_DECIMALS = 6;
export const MICRO = 1_000_000;

export const config = {
  ledgerMode: env("LEDGER_MODE", "sim") as "sim" | "chain",
  cluster: env("SOLANA_CLUSTER", "devnet"),
  rpcUrl: env("SOLANA_RPC_URL", "https://api.devnet.solana.com"),
  // RPC cadangan, dipisah koma: dipakai bergiliran saat RPC utama menolak (429/5xx) atau membalas bukan JSON-RPC.
  rpcFallbackUrls: env("SOLANA_RPC_FALLBACK_URLS")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  programId: env("PROGRAM_ID"),
  usdcMint: env("USDC_MINT", "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"),

  demoMode: env("DEMO_MODE", "true") === "true",
  adminToken: env("ADMIN_TOKEN"),

  quoteSignerSecret: env("QUOTE_SIGNER_SECRET"),
  keeperSecret: env("KEEPER_SECRET"),
  demoDkimPrivateKey: env("DEMO_DKIM_PRIVATE_KEY"),

  coingeckoKey: env("COINGECKO_API_KEY"),
  coingeckoPlan: env("COINGECKO_PLAN", "pro") as "pro" | "demo",

  flightPrimary: env("FLIGHT_PRIMARY", "airlabs"),
  flightBackup: env("FLIGHT_BACKUP", "aviationstack"),
  airlabsKey: env("AIRLABS_API_KEY"),
  aviationstackKey: env("AVIATIONSTACK_API_KEY"),

  // none: hanya USDC (on-chain) | jupiter: tukar lewat Jupiter (mainnet)
  // desk: meja tukar demo (devnet): token tiruan ditukar dengan harga CoinGecko token aslinya
  swapMode: env("SWAP_MODE", "none") as "none" | "jupiter" | "desk",
  jupiterUrl: env("JUPITER_API_URL", "https://lite-api.jup.ag/swap/v1"),

  keeperIntervalSec: Number(env("KEEPER_INTERVAL_SEC", "120")),
};

// Aturan bisnis. Nilai yang sama nanti disimpan di akun Pool on-chain.
export const rules = {
  thresholdMinutes: 60, // satu ambang: telat >= 60 menit atau batal = cair penuh
  feeBps: 1000, // biaya protokol 10% dari premi
  minPremium: 1 * MICRO,
  maxPayoutPerPolicy: 100 * MICRO,
  maxPolicyBpsOfFree: 500, // santunan maks 5% dana bebas
  maxFlightBpsOfPool: 1500, // total santunan per penerbangan maks 15% kapasitas kolam
  // Risiko yang terjadi bersamaan (badai, bandara tutup): total santunan dari satu bandara asal
  // pada satu hari (UTC) maks 30% kolam. Dicek server sebelum quote ditandatangani.
  maxAirportDayBpsOfPool: 3000,
  // Kalau ramalan di bandara asal buruk (hujan lebat, angin kencang, badai petir), batasnya turun ke 15%.
  badWeatherAirportDayBpsOfPool: 1500,
  buyCutoffHours: 24, // beli paling lambat 24 jam sebelum berangkat (demo dikecualikan)
  cancelWindowDays: 7, // batal dihitung kalau diumumkan dalam 7 hari sebelum berangkat
  expireAfterHours: 7 * 24, // belum final 7 hari setelah jadwal = premi bersih dikembalikan (sama dengan EXPIRE_AFTER_SECS)
  withdrawCooldownSec: 3 * 24 * 3600,
  demoWithdrawCooldownSec: 5 * 60,
  quoteTtlSec: 60,
  targetLossRatio: 0.7, // sasaran rasio santunan ≈ 70% premi; rumus harga sebenarnya di pricing.ts (PRICING)
  minMultiplierBps: 20_000, // 2x
  maxMultiplierBps: 200_000, // 20x
  defaultMultiplierBps: 50_000, // 5x untuk rute tanpa data
  demoMultiplierBps: 50_000,
  maxSlippageBps: 100, // Jupiter ExactOut, slippage maks 1%
  maxPriceDeviationBps: 300, // harga Jupiter vs CoinGecko maks beda 3%
  disagreeMinutes: 20, // dua sumber dianggap beda jauh kalau selisih > 20 menit
  keeperWindowBeforeMin: 120,
  keeperWindowAfterMin: 360,
};

// Meja tukar demo hanya untuk mode on-chain di luar mainnet, dan hanya kalau server memegang kuncinya.
export function deskMode() {
  return (
    config.swapMode === "desk" &&
    config.ledgerMode === "chain" &&
    config.cluster !== "mainnet-beta" &&
    !!process.env.DEMO_USDC_MINT_AUTHORITY?.trim()
  );
}

export function withdrawCooldownSec() {
  return config.demoMode ? rules.demoWithdrawCooldownSec : rules.withdrawCooldownSec;
}
