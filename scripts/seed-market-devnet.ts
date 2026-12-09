// Isi halaman Market di devnet dengan aktivitas nyata (semua transaksi sungguhan lewat API web yang sama dengan UI):
//   Penerbangan 1 (CGK → DPS, ramai): 3 penjual, 3 pembeli, harga naik dari waktu ke waktu, 3 terjual, 2 masih dijual.
//   Penerbangan 2 (CGK → SIN, sepi): 1 listing, tanpa riwayat (tanpa grafik).
// Wallet demo didanai langsung oleh DEMO_USDC_MINT_AUTHORITY (faucet web dibatasi 3 wallet per IP per hari).
// Penerbangan uji (kode ZZ): TIDAK memanggil AirLabs/AviationStack.
//   npm run seed:market:devnet   (server: npm run start:devnet)
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  VersionedTransaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import bs58 from "bs58";

const BASE = process.env.BASE ?? "http://localhost:3300";
const RPC = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const ADMIN = process.env.ADMIN_TOKEN ?? "";
const PREMIUM = 10;
const STEP_MS = Number(process.env.STEP_MS ?? 12_000); // jeda antar langkah, supaya titik di grafik tidak menumpuk
const ex = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// RPC publik devnet sering 429: coba lagi dengan jeda yang makin panjang.
async function retry<T>(fn: () => Promise<T>, tries = 6): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const msg = (e as Error).message;
      if (i >= tries - 1 || !/429|Too Many|rate|blockhash|timed out|not confirmed/i.test(msg)) throw e;
      await sleep(2000 * 2 ** i);
    }
  }
}

async function call(path: string, init: { json?: unknown; body?: BodyInit; admin?: boolean } = {}) {
  return retry(() => callOnce(path, init));
}

async function callOnce(path: string, init: { json?: unknown; body?: BodyInit; admin?: boolean }) {
  const res = await fetch(BASE + path, {
    method: init.json || init.body ? "POST" : "GET",
    headers: { ...(init.json ? { "content-type": "application/json" } : {}), ...(init.admin ? { "x-admin-token": ADMIN } : {}) },
    body: init.json ? JSON.stringify(init.json) : init.body,
  });
  const text = await res.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {}
  if (!res.ok) throw new Error(`${path} → ${res.status} ${typeof body === "string" ? body.slice(0, 200) : body.error}`);
  return body;
}

async function signAndSend(kp: Keypair, b64: string) {
  const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
  tx.sign([kp]);
  return (await call("/api/tx/send", { json: { tx: Buffer.from(tx.serialize()).toString("base64") } })).signature as string;
}

async function main() {
  const cfg = await call("/api/config");
  if (cfg.ledgerMode !== "chain") throw new Error("Server tidak dalam mode chain");
  const secret = process.env.DEMO_USDC_MINT_AUTHORITY;
  if (!secret) throw new Error("DEMO_USDC_MINT_AUTHORITY belum diisi");
  const conn = new Connection(RPC, "confirmed");
  const authority = Keypair.fromSecretKey(bs58.decode(secret));
  const mint = new PublicKey(cfg.usdcMint);

  // Semua wallet didanai dalam dua transaksi (SOL + akun token, lalu mint), supaya RPC publik devnet tidak 429.
  const fundAll = async (names: string[]) => {
    const kps = names.map(() => Keypair.generate());
    const atas = kps.map((k) => getAssociatedTokenAddressSync(mint, k.publicKey));
    const tx1 = new Transaction();
    kps.forEach((k, i) => {
      tx1.add(SystemProgram.transfer({ fromPubkey: authority.publicKey, toPubkey: k.publicKey, lamports: 0.03 * LAMPORTS_PER_SOL }));
      tx1.add(createAssociatedTokenAccountIdempotentInstruction(authority.publicKey, atas[i], k.publicKey, mint));
    });
    await retry(() => sendAndConfirmTransaction(conn, tx1, [authority]));
    const tx2 = new Transaction();
    atas.forEach((a) => tx2.add(createMintToInstruction(mint, a, authority.publicKey, 40 * 1e6)));
    await retry(() => sendAndConfirmTransaction(conn, tx2, [authority]));
    names.forEach((n, i) => console.log(`   ${n}: ${kps[i].publicKey.toBase58()}`));
    return Object.fromEntries(names.map((n, i) => [n, kps[i]])) as Record<string, Keypair>;
  };

  const flight = async (origin: string, destination: string, departInMinutes: number) =>
    call("/api/admin/flights", { admin: true, json: { origin, destination, departInMinutes } });

  const cover = async (kp: Keypair, f: any, passenger: string) => {
    const eml = await fetch(BASE + "/api/admin/eticket", {
      method: "POST",
      headers: { "content-type": "application/json", "x-admin-token": ADMIN },
      body: JSON.stringify({ flightKey: f.flightKey, passenger }),
    }).then((r) => r.text());
    const fd = new FormData();
    fd.append("file", new Blob([eml]), "e.eml");
    fd.append("flightKey", f.flightKey);
    const ticket = await call("/api/tickets/verify", { body: fd });
    await call(`/api/flights/search?flight=${f.flightNumber}&date=${f.date}`);
    const quote = await call("/api/quote", {
      json: { flightKey: f.flightKey, ticketHash: ticket.ticketHash, premium: PREMIUM, payToken: cfg.usdcMint, payoutMint: cfg.usdcMint, wallet: kp.publicKey.toBase58() },
    });
    const built = await call("/api/tx/buy", { json: { quoteId: quote.id, wallet: kp.publicKey.toBase58() } });
    await signAndSend(kp, built.tx);
    console.log(`   ${passenger} beli cover ${f.flightNumber}: santunan ${(quote.payout / 1e6).toFixed(2)}`);
    return built.policyId as string;
  };

  const list = async (kp: Keypair, policyId: string, price: number, who: string) => {
    const t = await call("/api/market/tx", {
      json: { action: "list", wallet: kp.publicKey.toBase58(), policyId, price: price * 1e6, expiresAt: Math.floor(Date.now() / 1000) + 24 * 3600 },
    });
    console.log(`   ${who} pasang harga ${price}  ${ex(await signAndSend(kp, t.tx))}`);
    await sleep(STEP_MS);
  };

  const buy = async (kp: Keypair, policyId: string, price: number, who: string) => {
    const t = await call("/api/market/tx", { json: { action: "buy", wallet: kp.publicKey.toBase58(), policyId, expectedPrice: price * 1e6 } });
    console.log(`   ${who} beli seharga ${price}  ${ex(await signAndSend(kp, t.tx))}`);
    await sleep(STEP_MS);
  };

  console.log("1. Wallet demo");
  const W = await fundAll(["A1", "A2", "A3", "B1", "B2", "B3", "C1"]);

  console.log("2. Penerbangan");
  const busy = await flight("CGK", "DPS", 240);
  const quiet = await flight("CGK", "SIN", 300);
  console.log(`   ramai ${busy.flightNumber}, sepi ${quiet.flightNumber}`);

  console.log("3. Penumpang beli cover");
  const p1 = await cover(W.A1, busy, "WIJAYA/ANDI MR");
  const p2 = await cover(W.A2, busy, "LESTARI/DEWI MS");
  const p3 = await cover(W.A3, busy, "PRATAMA/RIZKY MR");
  const q1 = await cover(W.C1, quiet, "HALIM/SARI MS");

  console.log("4. Jual-beli (harga naik)");
  await list(W.A1, p1, 5, "A1");
  await buy(W.B1, p1, 5, "B1");
  await list(W.A2, p2, 6, "A2");
  await buy(W.B2, p2, 6, "B2");
  await list(W.B1, p1, 7.5, "B1");
  await buy(W.B3, p1, 7.5, "B3");
  await list(W.A3, p3, 8, "A3");
  await list(W.B2, p2, 9, "B2");
  await list(W.C1, q1, 3, "C1");

  const m = await call("/api/market");
  for (const g of m.flights) console.log(`   ${g.route?.flightNumber}: ${g.listings.length} dijual, ${g.sold} terjual, ${g.history.length} titik riwayat`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
