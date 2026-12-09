import { db } from "./db";

// Penjaga kuota API eksternal. Setiap panggilan ke CoinGecko / AirLabs / AviationStack harus lewat spend().
// Batas harian bisa diatur lewat env; nilai bawaan sengaja rendah karena paket kita terbatas.
//
// Satu hitungan per provider per hari, tapi dua plafon:
//   - keeper (menentukan uang): boleh sampai batas harian penuh
//   - publik (pencarian, quote): berhenti lebih awal, menyisakan cadangan untuk keeper
// Tanpa cadangan, beberapa pencarian nomor ngawur bisa menghabiskan kuota dan keeper jadi buta.

export type Provider = "coingecko" | "airlabs" | "aviationstack" | "openmeteo" | "faucet" | "demoflight" | "demoticket";
export type Purpose = "keeper" | "public";

const DEFAULT_PER_DAY: Record<Provider, number> = {
  coingecko: 300,
  airlabs: 30, // paket gratis ~1.000/bulan
  aviationstack: 3, // paket gratis ~100/bulan
  openmeteo: 500, // gratis tanpa kunci; tetap dibatasi dan di-cache per bandara per jam
  faucet: 100, // klaim USDC uji per hari (semua wallet), supaya SOL mint authority tidak terkuras
  demoflight: 200, // penerbangan demo publik per hari
  // e-tiket demo publik per hari = batas polis demo per hari. Membatasi seberapa cepat kolam bisa dikuras
  // dengan beli polis demo lalu simulate "delay" berulang-ulang (di mode sim tanpa dana sama sekali).
  demoticket: 300,
};

// Bagian kuota yang hanya boleh dipakai keeper.
const DEFAULT_KEEPER_RESERVE: Record<Provider, number> = {
  coingecko: 0,
  airlabs: 20,
  aviationstack: 3, // seluruhnya: hanya untuk konfirmasi keeper
  openmeteo: 0,
  faucet: 0,
  demoflight: 0,
  demoticket: 0,
};

const envNum = (name: string) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 ? v : null;
};

export function dailyLimit(p: Provider) {
  return envNum(`${p.toUpperCase()}_MAX_PER_DAY`) ?? DEFAULT_PER_DAY[p];
}

export function keeperReserve(p: Provider) {
  return Math.min(dailyLimit(p), envNum(`${p.toUpperCase()}_KEEPER_RESERVE`) ?? DEFAULT_KEEPER_RESERVE[p]);
}

export class QuotaExceeded extends Error {
  constructor(public provider: Provider) {
    super(`Daily ${provider} call budget used up.`);
  }
}

const today = () => new Date().toISOString().slice(0, 10);

// Tambah hitungan secara atomik; tolak kalau sudah mencapai plafon untuk keperluan ini.
export async function spend(p: Provider, purpose: Purpose = "public") {
  const limit = purpose === "keeper" ? dailyLimit(p) : dailyLimit(p) - keeperReserve(p);
  if (limit <= 0) throw new QuotaExceeded(p);
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "ApiUsage" (provider, day, count) VALUES (${p}, ${today()}, 1)
    ON CONFLICT (provider, day) DO UPDATE SET count = "ApiUsage".count + 1
    WHERE "ApiUsage".count < ${limit}
    RETURNING count`;
  if (rows.length === 0) throw new QuotaExceeded(p);
}

export async function usageToday() {
  const rows = await db.apiUsage.findMany({ where: { day: today() } });
  return (["coingecko", "airlabs", "aviationstack", "openmeteo", "faucet", "demoflight", "demoticket"] as Provider[]).map((p) => ({
    provider: p,
    used: rows.find((r) => r.provider === p)?.count ?? 0,
    limit: dailyLimit(p),
    keeperReserve: keeperReserve(p),
  }));
}
