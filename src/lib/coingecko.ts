import { config } from "./config";
import { db } from "./db";
import { spend } from "./quota";

// Harga dan saringan token lewat CoinGecko on-chain API (data DEX Solana).
// Setiap layar yang menampilkan data ini wajib mencantumkan "Data by CoinGecko API".

export type TokenInfo = {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  priceUsd: number;
  volume24hUsd: number;
  liquidityUsd: number;
  imageUrl: string | null;
  eligible: boolean;
  reason?: string;
};

// Kandidat token bayar/cair (mint mainnet). Saringan volume & likuiditas diterapkan di atasnya.
export const CANDIDATES: { mint: string; symbol: string; decimals: number }[] = [
  { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", symbol: "USDC", decimals: 6 },
  { mint: "So11111111111111111111111111111111111111112", symbol: "SOL", decimals: 9 },
  { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", symbol: "BONK", decimals: 5 },
  { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", symbol: "WIF", decimals: 6 },
  { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", symbol: "JUP", decimals: 6 },
  { mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", symbol: "POPCAT", decimals: 9 },
  { mint: "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN", symbol: "TRUMP", decimals: 6 },
  { mint: "MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5", symbol: "MEW", decimals: 5 },
  { mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", symbol: "FARTCOIN", decimals: 6 },
  { mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL", symbol: "JTO", decimals: 9 },
];

export const USDC_MAINNET = CANDIDATES[0].mint;

export const filterRules = {
  minVolume24hUsd: Number(process.env.TOKEN_MIN_VOLUME_USD ?? 100_000),
  minLiquidityUsd: Number(process.env.TOKEN_MIN_LIQUIDITY_USD ?? 250_000),
};

// Harga contoh kalau COINGECKO_API_KEY belum diisi. Ditandai "offline" di tampilan.
const OFFLINE: Record<string, [number, number, number]> = {
  USDC: [1, 900_000_000, 400_000_000],
  SOL: [140, 2_500_000_000, 600_000_000],
  BONK: [0.000018, 60_000_000, 25_000_000],
  WIF: [0.9, 120_000_000, 20_000_000],
  JUP: [0.5, 40_000_000, 15_000_000],
  POPCAT: [0.3, 20_000_000, 8_000_000],
  TRUMP: [8, 150_000_000, 120_000_000],
  MEW: [0.003, 6_000_000, 3_000_000],
  FARTCOIN: [0.7, 90_000_000, 15_000_000],
  JTO: [1.8, 25_000_000, 9_000_000],
};

export function coingeckoOnline() {
  return !!config.coingeckoKey;
}

function apiBase() {
  return config.coingeckoPlan === "demo"
    ? { url: "https://api.coingecko.com/api/v3", header: "x-cg-demo-api-key" }
    : { url: "https://pro-api.coingecko.com/api/v3", header: "x-cg-pro-api-key" };
}

type CgToken = {
  attributes: {
    address: string;
    name: string;
    symbol: string;
    decimals: number;
    image_url: string | null;
    price_usd: string | null;
    volume_usd?: { h24?: string | null };
    total_reserve_in_usd?: string | null;
  };
};

// Gambar token hanya dari host CoinGecko/GeckoTerminal. URL lain (dari metadata token) bisa
// membocorkan IP pengunjung ke host yang tidak dikenal.
function safeImage(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const ok = u.protocol === "https:" && /(^|\.)(coingecko\.com|geckoterminal\.com)$/.test(u.hostname);
    return ok ? u.toString() : null;
  } catch {
    return null;
  }
}

function judge(t: Omit<TokenInfo, "eligible" | "reason">): TokenInfo {
  if (!(t.priceUsd > 0)) return { ...t, eligible: false, reason: "no price available" };
  if (t.volume24hUsd < filterRules.minVolume24hUsd)
    return { ...t, eligible: false, reason: "24h volume too low" };
  if (t.liquidityUsd < filterRules.minLiquidityUsd)
    return { ...t, eligible: false, reason: "liquidity too low" };
  return { ...t, eligible: true };
}

async function fetchOnchain(mints: string[]): Promise<TokenInfo[]> {
  const { url, header } = apiBase();
  await spend("coingecko");
  const res = await fetch(`${url}/onchain/networks/solana/tokens/multi/${mints.join(",")}`, {
    headers: { [header]: config.coingeckoKey, accept: "application/json" },
    cache: "no-store",
    // Refresh yang menggantung tidak boleh menahan halaman atau langkah bayar.
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`CoinGecko ${res.status}`);
  const json = (await res.json()) as { data?: CgToken[] };
  return (json.data ?? []).map((d) => {
    const a = d.attributes;
    const cand = CANDIDATES.find((c) => c.mint === a.address);
    return judge({
      mint: a.address,
      symbol: (cand?.symbol ?? a.symbol).toUpperCase(),
      name: a.name,
      decimals: a.decimals ?? cand?.decimals ?? 6,
      priceUsd: Number(a.price_usd ?? 0),
      volume24hUsd: Number(a.volume_usd?.h24 ?? 0),
      liquidityUsd: Number(a.total_reserve_in_usd ?? 0),
      imageUrl: safeImage(a.image_url),
    });
  });
}

function offline(mints: string[]): TokenInfo[] {
  return mints
    .map((m) => CANDIDATES.find((c) => c.mint === m))
    .filter((c): c is (typeof CANDIDATES)[number] => !!c)
    .map((c) => {
      const [p, v, l] = OFFLINE[c.symbol] ?? [0, 0, 0];
      return judge({
        mint: c.mint,
        symbol: c.symbol,
        name: c.symbol,
        decimals: c.decimals,
        priceUsd: p,
        volume24hUsd: v,
        liquidityUsd: l,
        imageUrl: null,
      });
    });
}

// Cache dua lapis (memori + tabel ApiCache) supaya semua instance server berbagi hasil yang sama.
// Satu panggilan /tokens/multi mengambil semua kandidat sekaligus.
const CACHE_KEY = "cg:solana-candidates";
const LIST_MAX_AGE_MS = Number(process.env.COINGECKO_LIST_CACHE_SEC ?? 600) * 1000; // tampilan: 10 menit
const QUOTE_MAX_AGE_MS = 60_000; // quote & pencairan: harga paling tua 60 detik

type Snapshot = { at: number; tokens: TokenInfo[] };
let memo: Snapshot | null = null;
let inflight: Promise<Snapshot> | null = null;

async function readSnapshot(): Promise<Snapshot | null> {
  if (memo) return memo;
  const row = await db.apiCache.findUnique({ where: { key: CACHE_KEY } });
  if (!row) return null;
  memo = { at: row.fetchedAt.getTime(), tokens: row.value as unknown as TokenInfo[] };
  return memo;
}

// Ambil ulang dari CoinGecko. Permintaan yang datang bersamaan menunggu satu panggilan yang sama.
function refresh(): Promise<Snapshot> {
  inflight ??= (async () => {
    try {
      const tokens = await fetchOnchain(CANDIDATES.map((c) => c.mint));
      const snap = { at: Date.now(), tokens };
      const value = JSON.parse(JSON.stringify(tokens));
      await db.apiCache.upsert({
        where: { key: CACHE_KEY },
        update: { value, fetchedAt: new Date(snap.at) },
        create: { key: CACHE_KEY, value, fetchedAt: new Date(snap.at) },
      });
      memo = snap;
      return snap;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

async function snapshot(maxAgeMs: number): Promise<Snapshot | null> {
  const cur = await readSnapshot();
  if (cur && Date.now() - cur.at < maxAgeMs) return cur;
  try {
    return await refresh();
  } catch (e) {
    console.warn("[coingecko]", (e as Error).message);
    return cur; // pakai data lama kalau ada (kuota habis / API error)
  }
}

// Daftar token kandidat beserta hasil saringan.
export async function listTokens(): Promise<{ tokens: TokenInfo[]; online: boolean; fetchedAt: string | null }> {
  if (!coingeckoOnline()) return { tokens: offline(CANDIDATES.map((c) => c.mint)), online: false, fetchedAt: null };
  const snap = await snapshot(LIST_MAX_AGE_MS);
  if (!snap) return { tokens: offline(CANDIDATES.map((c) => c.mint)), online: false, fetchedAt: null };
  return { tokens: snap.tokens, online: true, fetchedAt: new Date(snap.at).toISOString() };
}

// Harga untuk quote atau pencairan: paling tua 60 detik. Kalau gagal diperbarui, data lebih dari
// 5 menit tidak dipakai untuk uang.
export async function freshToken(mint: string): Promise<TokenInfo | null> {
  if (!coingeckoOnline()) return offline([mint])[0] ?? null;
  const snap = await snapshot(QUOTE_MAX_AGE_MS);
  if (!snap || Date.now() - snap.at > 5 * 60_000) return null;
  return snap.tokens.find((t) => t.mint === mint) ?? null;
}
