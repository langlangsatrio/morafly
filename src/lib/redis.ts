// Redis opsional lewat REST API Upstash (juga yang dipasang integrasi Upstash di Vercel). Tanpa dependensi: cukup fetch.
//
// Di Vercel tiap instance serverless punya memorinya sendiri, jadi cache di memori hanya menolong satu instance.
// Redis membuat hasil yang mahal (mis. isi halaman Market, yang butuh beberapa panggilan RPC) dipakai bersama
// oleh semua instance. Tanpa env-nya, semua fungsi di sini diam (null / no-op) dan pemanggil jatuh ke cache memori.
// Redis yang lambat atau mati tidak boleh membuat halaman ikut gagal: setiap error ditelan dan dianggap "tidak ada".

const TIMEOUT_MS = 1500;

function creds() {
  const url = (process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL)?.trim();
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN)?.trim();
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

export const redisEnabled = () => creds() !== null;

let warned = false;
async function command(args: (string | number)[]): Promise<unknown> {
  const c = creds();
  if (!c) return null;
  try {
    const res = await fetch(c.url, {
      method: "POST",
      headers: { authorization: `Bearer ${c.token}`, "content-type": "application/json" },
      body: JSON.stringify(args),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => null)) as { result?: unknown; error?: string } | null;
    if (!res.ok || !body || body.error) throw new Error(body?.error ?? `HTTP ${res.status}`);
    return body.result ?? null;
  } catch (e) {
    if (!warned) console.warn("redis:", (e as Error).message);
    warned = true;
    return null;
  }
}

export async function redisGetJson<T>(key: string): Promise<T | null> {
  const raw = await command(["GET", key]);
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function redisSetJson(key: string, value: unknown, ttlMs: number) {
  await command(["SET", key, JSON.stringify(value), "PX", ttlMs]);
}

export async function redisDel(key: string) {
  await command(["DEL", key]);
}
