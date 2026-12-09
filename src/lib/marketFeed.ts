import { config } from "./config";
import { chainLedger } from "./ledger";
import { RESALE_FEE_BPS } from "./ledger/rules";
import { historyByFlight, recordListings } from "./marketHistory";
import { policyDetail, pricedOdds } from "./policyDetail";
import { redisDel, redisEnabled, redisGetJson, redisSetJson } from "./redis";

// Isi halaman Market (mode on-chain): cover yang sedang dijual, dikelompokkan per penerbangan, dengan riwayat harga.
//
// Menyusunnya butuh beberapa panggilan RPC (semua akun Listing, polisnya, penerbangannya) dan halaman Market
// memintanya lagi tiap 15 detik per tab. Jadi hasilnya dipakai bersama selama FEED_CACHE_MS, dan permintaan yang
// datang bersamaan menunggu satu penyusunan yang sama. Tanpa ini, beberapa tab terbuka cukup untuk membuat RPC
// membalas 429, dan beli, cair, dan keeper yang memakai RPC yang sama ikut macet.
//
// Dengan Redis (lib/redis.ts), hasilnya juga dibagi antar-instance serverless: instance yang baru bangun tidak
// menyusun ulang dari RPC. Cache memori di depannya lalu dibuat singkat supaya perubahan cepat terlihat di semua instance.
// Pencarian, saringan, urutan, dan halaman dihitung per permintaan di atas hasil ini (lib/marketQuery.ts).
const FEED_CACHE_MS = 10_000;
const MEMORY_MS_WITH_REDIS = 3_000;
const REDIS_KEY = `mora:market-feed:${config.cluster}:v1`;

async function build() {
  const rows = await chainLedger.listListings();
  await recordListings(rows).catch((e) => console.warn("market history:", (e as Error).message));
  const listings = await Promise.all(
    rows.map(async ({ listing, policy, flight }) => ({
      listing,
      pricedOdds: pricedOdds(policy),
      // flight sudah diambil listListings: jangan baca akun Flight sekali lagi per listing.
      detail: await policyDetail(policy, { market: false, flight }),
    })),
  );

  const byFlight = new Map<string, typeof listings>();
  for (const r of listings) byFlight.set(r.detail.policy.flightKey, [...(byFlight.get(r.detail.policy.flightKey) ?? []), r]);
  const history = await historyByFlight([...byFlight.keys()]);
  const flights = [...byFlight.entries()]
    .map(([flightKey, group]) => {
      const points = history.get(flightKey) ?? [];
      return {
        flightKey,
        route: group[0].detail.route,
        flight: group[0].detail.flight,
        modelOdds: group[0].pricedOdds,
        listings: group,
        history: points,
        sold: points.filter((p) => p.kind === "sold").length,
      };
    })
    // Penerbangan paling ramai dulu: terbanyak terjual, lalu terbanyak dijual.
    .sort((a, b) => b.sold - a.sold || b.listings.length - a.listings.length);

  return { enabled: true, feeBps: RESALE_FEE_BPS, listings, flights };
}

type Feed = Awaited<ReturnType<typeof build>>;
let cache: { at: number; value: Promise<Feed> } | null = null;

async function shared(): Promise<Feed> {
  const hit = await redisGetJson<Feed>(REDIS_KEY);
  if (hit) return hit;
  const fresh = await build();
  await redisSetJson(REDIS_KEY, fresh, FEED_CACHE_MS);
  return fresh;
}

export function marketFeed(): Promise<Feed> {
  const ttl = redisEnabled() ? MEMORY_MS_WITH_REDIS : FEED_CACHE_MS;
  if (cache && Date.now() - cache.at < ttl) return cache.value;
  const value = shared();
  cache = { at: Date.now(), value };
  // Penyusunan yang gagal tidak disimpan: permintaan berikutnya mencoba lagi.
  value.catch(() => {
    if (cache?.value === value) cache = null;
  });
  return value;
}

// Dipanggil setelah transaksi pasar (pasang, batal, beli) terkonfirmasi lewat relay, supaya halaman Market
// tidak menampilkan listing lama sampai cache habis (di instance ini dan, lewat Redis, di instance lain).
export async function invalidateMarketFeed() {
  cache = null;
  await redisDel(REDIS_KEY);
}
