import { Connection, Keypair, PublicKey, type ConnectionConfig } from "@solana/web3.js";
import bs58 from "bs58";
import { config } from "./config";
import { flightKeyHash } from "./flightKey";

// RPC gratis (publik, Chainstack, OnFinality) sering menolak saat ramai: 429, 5xx, error "RPS limit" di dalam
// JSON-RPC, atau HTTP 200 berisi teks biasa ("Backend error ..."). Coba lagi dengan jeda, bergiliran ke RPC cadangan.
const RPC_ATTEMPTS = 6;
const RPC_BACKOFF_MS = [250, 500, 1000, 1500, 2000];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function rateLimited(e: unknown) {
  if (!e || typeof e !== "object") return false;
  const { code, message } = e as { code?: number; message?: unknown };
  return code === 429 || code === -32005 || /rate limit|rps limit|too many requests/i.test(String(message ?? ""));
}

// Balasan JSON-RPC yang bisa dipakai (error biasa dari program tetap diteruskan apa adanya).
function usableRpcBody(text: string) {
  try {
    const j = JSON.parse(text);
    const items = Array.isArray(j) ? j : [j];
    return items.length > 0 && items.every((x) => x && typeof x === "object" && "jsonrpc" in x && !rateLimited(x.error));
  } catch {
    return false;
  }
}

const rpcFetch: NonNullable<ConnectionConfig["fetch"]> = async (_input, init) => {
  const urls = [config.rpcUrl, ...config.rpcFallbackUrls];
  let last: Response | null = null;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < RPC_ATTEMPTS; attempt++) {
    if (attempt > 0) await sleep(RPC_BACKOFF_MS[Math.min(attempt - 1, RPC_BACKOFF_MS.length - 1)]);
    try {
      const res = await fetch(urls[attempt % urls.length], init as RequestInit);
      const text = await res.text();
      const busy = res.status === 429 || res.status >= 500 || (res.ok && !usableRpcBody(text));
      // Teks biasa dengan HTTP 200 dilaporkan sebagai 503 supaya web3.js memberi pesan galat yang jelas.
      const status = busy && res.ok ? 503 : res.status;
      last = new Response(text, { status, statusText: busy && res.ok ? "RPC busy" : res.statusText, headers: res.headers });
      if (!busy) return last;
    } catch (e) {
      lastError = e;
    }
  }
  if (last) return last;
  throw lastError;
};

export function connection() {
  // Percobaan ulang ditangani rpcFetch, jadi percobaan ulang bawaan web3.js untuk 429 dimatikan.
  return new Connection(config.rpcUrl, { commitment: "confirmed", fetch: rpcFetch, disableRetryOnRateLimit: true });
}

export function programId() {
  if (!config.programId) throw new Error("PROGRAM_ID is not set");
  return new PublicKey(config.programId);
}

export function keeperKeypair() {
  if (!config.keeperSecret) throw new Error("KEEPER_SECRET is not set (npm run keys)");
  return Keypair.fromSecretKey(bs58.decode(config.keeperSecret));
}

// PDA, sesuai seed di program. Flight dan Policy terikat ke pool (seed menyertakan alamat pool).
const poolPda = () =>
  PublicKey.findProgramAddressSync([Buffer.from("pool"), new PublicKey(config.usdcMint).toBuffer()], programId())[0];

export const pdas = {
  pool: poolPda,
  vault: (pool: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("vault"), pool.toBuffer()], programId())[0],
  lp: (pool: PublicKey, owner: PublicKey) =>
    PublicKey.findProgramAddressSync([Buffer.from("lp"), pool.toBuffer(), owner.toBuffer()], programId())[0],
  flight: (flightKey: string, pool = poolPda()) =>
    PublicKey.findProgramAddressSync([Buffer.from("flight"), pool.toBuffer(), flightKeyHash(flightKey)], programId())[0],
  policy: (ticketHashHex: string, pool = poolPda()) =>
    PublicKey.findProgramAddressSync([Buffer.from("policy"), pool.toBuffer(), Buffer.from(ticketHashHex, "hex")], programId())[0],
  // Pasar sekunder: satu listing per polis.
  listing: (policy: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("listing"), policy.toBuffer()], programId())[0],
};

export function explorerTx(sig: string) {
  if (sig.startsWith("sim_")) return null;
  const c =
    config.cluster === "mainnet-beta"
      ? ""
      : config.cluster === "localnet"
        ? `?cluster=custom&customUrl=${encodeURIComponent(config.rpcUrl)}`
        : `?cluster=${config.cluster}`;
  return `https://explorer.solana.com/tx/${sig}${c}`;
}
