import { timingSafeEqual } from "node:crypto";
import { NextRequest, connection } from "next/server";
import { config } from "./config";
import { LedgerError } from "./ledger/types";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? Number(v) : v)), {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
}

// Bungkus handler: selalu dinamis (tidak di-prerender), error yang dikenal jadi pesan untuk pengguna, sisanya 500.
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A) => {
    await connection();
    try {
      return await fn(...args);
    } catch (e) {
      // Alasan penolakan dicatat supaya terlihat di log Vercel (dulu hanya kode 400 tanpa pesan).
      if (e instanceof HttpError) {
        if (e.status !== 404) console.warn(`[http ${e.status}] ${e.message}`);
        return json({ error: e.message }, { status: e.status });
      }
      if (e instanceof LedgerError) {
        console.warn(`[ledger 400] ${e.message}`);
        return json({ error: e.message }, { status: 400 });
      }
      console.error(e);
      return json({ error: "Something went wrong on the server." }, { status: 500 });
    }
  };
}

// Rate limit sederhana per IP (in-memory, cukup untuk satu instance).
const hits = new Map<string, { windowMs: number; times: number[] }>();
const ADMIN_WINDOW_MS = 10 * 60_000;
const DAY_MS = 24 * 3600_000;

// IP klien. Di belakang proxy (Vercel, Railway, nginx), entri TERAKHIR X-Forwarded-For ditambahkan proxy
// terdekat; entri awal bisa diisi sembarang oleh klien untuk menghindari batas. Tanpa proxy, header ini
// tetap bisa dipalsukan, jadi endpoint yang mahal juga punya batas harian global (lihat quota.ts).
export function clientIp(req: NextRequest) {
  const parts = req.headers.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  return parts.at(-1) || req.headers.get("x-real-ip") || "local";
}

export function rateLimit(req: NextRequest, bucket: string, max: number, windowMs: number, message?: string) {
  const key = `${bucket}:${clientIp(req)}`;
  const now = Date.now();
  // Bersihkan kunci yang jendelanya sudah lewat supaya map tidak tumbuh tanpa batas.
  // Tiap kunci memakai jendelanya sendiri, jadi batas harian tidak ikut terhapus oleh pembersihan.
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.times.length || now - v.times[v.times.length - 1] > v.windowMs) hits.delete(k);
  const times = (hits.get(key)?.times ?? []).filter((t) => now - t < windowMs);
  if (times.length >= max) throw new HttpError(429, message ?? "Too many requests, try again in a moment.");
  times.push(now);
  hits.set(key, { windowMs, times });
}

// Batas harian per IP untuk endpoint demo yang punya plafon global (faucet, penerbangan demo, e-tiket demo),
// supaya satu orang tidak bisa menghabiskan plafon global dan memblokir juri. Akses langsung tanpa proxy
// (IP "local"/loopback, mis. smoke test di mesin sendiri) tidak dibatasi per hari; plafon global tetap berlaku.
export function dailyLimitPerIp(req: NextRequest, bucket: string, max: number) {
  const ip = clientIp(req);
  if (ip === "local" || ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1") return;
  rateLimit(req, `${bucket}-day`, max, DAY_MS, "Daily demo limit reached for your network. Try again tomorrow.");
}

// Token admin: perbandingan waktu-konstan, dan percobaan salah dibatasi per IP (mencegah tebak-tebakan).
const failedAdmin = new Map<string, number[]>();
export function requireAdmin(req: NextRequest) {
  const ip = clientIp(req);
  const now = Date.now();
  const recent = (failedAdmin.get(ip) ?? []).filter((t) => now - t < ADMIN_WINDOW_MS);
  if (recent.length >= 10) throw new HttpError(429, "Too many wrong admin tokens. Wait 10 minutes.");
  const given = Buffer.from(req.headers.get("x-admin-token") ?? "");
  const want = Buffer.from(config.adminToken);
  const ok = want.length > 0 && given.length === want.length && timingSafeEqual(given, want);
  if (!ok) {
    recent.push(now);
    failedAdmin.set(ip, recent);
    throw new HttpError(401, "Wrong admin token.");
  }
}
