// Simulasi satu polis dari awal sampai cair di devnet, lewat API web yang sama dengan UI.
// Penerbangan uji (kode ZZ): TIDAK memanggil AirLabs/AviationStack sama sekali.
//   SCENARIO=delay65|cancel|depart npm run demo:devnet   (server: npm run start:devnet)
//   MIRROR=GA402 MIRROR_DATE=YYYY-MM-DD npm run demo:devnet   → demo dari penerbangan asli (data asli, hasil simulasi)
//   PAY=BONK PAYOUT=WIF npm run demo:devnet   → bayar dan cair dalam token tiruan (server SWAP_MODE=desk)
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Connection, Keypair, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { testTokenFor } from "../src/lib/testTokens";

const BASE = process.env.BASE ?? "http://localhost:3300";
const RPC = process.env.CHAIN_RPC_URL ?? "https://api.devnet.solana.com";
const ADMIN = process.env.ADMIN_TOKEN ?? "";
const SCENARIO = (process.env.SCENARIO ?? "delay65") as "delay65" | "cancel" | "depart";
const PREMIUM = Number(process.env.PREMIUM ?? 10);
const PAY = (process.env.PAY ?? "USDC").toUpperCase();
const PAYOUT = (process.env.PAYOUT ?? "USDC").toUpperCase();
const ex = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

async function call(path: string, init: { json?: unknown; body?: BodyInit; admin?: boolean } = {}) {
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

async function main() {
  const cfg = await call("/api/config");
  if (cfg.ledgerMode !== "chain") throw new Error("Server tidak dalam mode chain");
  const conn = new Connection(RPC, "confirmed");
  const mint = new PublicKey(cfg.usdcMint);
  const buyer = Keypair.generate();
  const wallet = buyer.publicKey.toBase58();
  const bal = async (m: PublicKey, decimals: number) => {
    try {
      return Number((await getAccount(conn, getAssociatedTokenAddressSync(m, buyer.publicKey))).amount) / 10 ** decimals;
    } catch {
      return 0;
    }
  };
  const usdc = () => bal(mint, 6);
  // Token bayar / cair: mint mainnet dari daftar CoinGecko, token tiruannya dari src/lib/testTokens.devnet.json.
  const { tokens } = await call("/api/tokens");
  const pick = (sym: string) => {
    if (sym === "USDC") return { real: cfg.usdcMint, label: "tUSDC", balance: usdc };
    const real = tokens.find((t: any) => t.symbol === sym)?.mint;
    const tt = real && testTokenFor(real);
    if (!tt) throw new Error(`Tidak ada token tiruan untuk ${sym}`);
    return { real, label: `t${sym}`, balance: () => bal(new PublicKey(tt.mint), tt.decimals) };
  };
  const pay = pick(PAY);
  const payout = pick(PAYOUT);
  console.log(`Wallet pembeli (baru): ${wallet}`);

  const faucet = await call("/api/demo/faucet", { json: { wallet } });
  console.log(`1. Faucet → ${await usdc()} tUSDC${(faucet.tokens ?? []).map((t: any) => `, ${t.amount} ${t.symbol}`).join("")} + SOL untuk fee`);

  // MIRROR=GA402 MIRROR_DATE=2026-12-09: penerbangan demo yang meniru penerbangan asli (rute + jadwal asli,
  // hasil disimulasikan). Memakai cache pencarian kalau penerbangan itu baru dicari; kalau tidak, 1 panggilan AirLabs.
  const flight = process.env.MIRROR
    ? await call("/api/demo/flight", { json: { mirror: { flightNumber: process.env.MIRROR, date: process.env.MIRROR_DATE } } })
    : await call("/api/admin/flights", { admin: true, json: { origin: "CGK", destination: "DPS", departInMinutes: 120, weather: process.env.WEATHER || null } });
  console.log(
    flight.mirrorOf
      ? `2. Demo dari penerbangan asli ${flight.mirrorOf} (internal ${flight.flightNumber}) ${flight.date}`
      : `2. Penerbangan uji ${flight.flightNumber} ${flight.date}, CGK→DPS, berangkat 2 jam lagi`,
  );

  const eml = await fetch(BASE + "/api/admin/eticket", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-token": ADMIN },
    body: JSON.stringify({ flightKey: flight.flightKey, passenger: "SANTOSO/BUDI MR" }),
  }).then((r) => r.text());
  const fd = new FormData();
  fd.append("file", new Blob([eml]), "e.eml");
  fd.append("flightKey", flight.flightKey);
  const ticket = await call("/api/tickets/verify", { body: fd });
  console.log(`3. E-tiket diverifikasi (DKIM), ticket_hash ${ticket.ticketHash.slice(0, 12)}…`);

  const search = await call(`/api/flights/search?flight=${flight.flightNumber}&date=${flight.date}`);
  const quote = await call("/api/quote", {
    json: { flightKey: flight.flightKey, ticketHash: ticket.ticketHash, premium: PREMIUM, payToken: pay.real, payoutMint: payout.real, wallet },
  });
  console.log(`4. Quote: premi ${PREMIUM} USDC = ${quote.payTokenAmt} ${quote.payTokenSymbol} (harga CoinGecko $${quote.priceUsd}) → santunan ${quote.payout / 1e6} USDC dalam ${payout.label} (${(quote.payout / 1e6 / PREMIUM).toFixed(1)}×, rute ${search.flight?.origin ?? "?"}→${search.flight?.destination ?? "?"})`);

  const payBefore = await pay.balance();
  const built = await call("/api/tx/buy", { json: { quoteId: quote.id, wallet } });
  const tx = VersionedTransaction.deserialize(Buffer.from(built.tx, "base64"));
  tx.sign([buyer]); // seperti wallet: pembeli dulu, meja tukar menandatangani di /api/tx/send
  const sent = await call("/api/tx/send", { json: { tx: Buffer.from(tx.serialize()).toString("base64") } });
  console.log(`5. create_policy ditandatangani pembeli → ${pay.label} ${payBefore} → ${await pay.balance()}\n   ${ex(sent.signature)}`);

  const before = await payout.balance();
  const sim = await call("/api/demo/simulate", { json: { policyId: built.policyId, scenario: SCENARIO, key: built.demoKey } });
  const status = sim.detail?.policy.status;
  console.log(`6. Simulasi "${SCENARIO}" → keeper:`);
  for (const l of sim.log ?? []) console.log(`   - ${l.action}: ${l.detail ?? ""}`);
  console.log(`7. Status polis: ${status}; ${payout.label} ${before} → ${await payout.balance()}`);

  const pol = await call(`/api/policies/${built.policyId}`);
  console.log("\nRiwayat on-chain:");
  for (const h of pol.history ?? []) console.log(`   ${h.label ?? h.kind ?? ""} ${h.explorer ?? ""}`);
  console.log(`\nHalaman polis: ${BASE}/policy/${built.policyId}`);
}

main().catch((e) => {
  console.error("Gagal:", e.message);
  process.exit(1);
});
