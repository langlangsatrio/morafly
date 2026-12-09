// Uji alur penuh mode simulasi lewat API: isi kolam → buat penerbangan uji → e-tiket → quote → beli
// → delay 65 menit → keeper → santunan cair. Jalankan saat `npm run dev` hidup:
//   BASE=http://localhost:3000 npm run smoke
/* eslint-disable @typescript-eslint/no-explicit-any -- skrip uji, respons API dibaca longgar */
import nacl from "tweetnacl";
import bs58 from "bs58";
import { Keypair } from "@solana/web3.js";

const BASE = process.env.BASE ?? "http://localhost:3000";
const ADMIN = process.env.ADMIN_TOKEN ?? "";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const buyer = Keypair.generate();
const wallet = buyer.publicKey.toBase58();
const sign = (msg: string) => bs58.encode(nacl.sign.detached(new TextEncoder().encode(msg), buyer.secretKey));

let failures = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? "✓" : "✗"} ${name}${detail !== undefined ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!ok) failures++;
}

async function call<T = any>(path: string, init: RequestInit & { json?: unknown; admin?: boolean } = {}): Promise<{ status: number; body: T }> {
  const { json, admin, ...rest } = init;
  const res = await fetch(BASE + path, {
    ...rest,
    headers: {
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
      ...(admin ? { "x-admin-token": ADMIN } : {}),
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const text = await res.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {}
  return { status: res.status, body };
}

async function buyPolicy(flightKey: string, flightNumber: string, date: string, payToken: string, payoutMint: string) {
  const eml = await fetch(BASE + "/api/admin/eticket", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-token": ADMIN },
    body: JSON.stringify({ flightKey, passenger: "SANTOSO/BUDI MR" }),
  }).then((r) => r.text());
  check("e-tiket uji dibuat", eml.includes("DKIM-Signature"));

  const search = await call(`/api/flights/search?flight=${flightNumber}&date=${date}`);
  check("cari penerbangan: bisa dibeli", search.body.eligible === true, search.body.reason);
  const offer = search.body.offer;

  const fd = new FormData();
  fd.append("file", new Blob([eml], { type: "message/rfc822" }), "etiket.eml");
  fd.append("flightKey", flightKey);
  const ticket = await call("/api/tickets/verify", { method: "POST", body: fd });
  check("e-tiket lolos DKIM", ticket.status === 200, ticket.body.error ?? ticket.body.issuer);

  const premium = Math.round((offer.range.min + offer.range.max) / 2 / offer.range.step) * offer.range.step;
  const quote = await call("/api/quote", {
    method: "POST",
    json: { flightKey, ticketHash: ticket.body.ticketHash, premium: premium / 1e6, payToken, payoutMint, wallet },
  });
  check("quote ditandatangani", quote.status === 200, quote.body.error ?? `${quote.body.payTokenAmt} ${quote.body.payTokenSymbol} → santunan ${quote.body.payout / 1e6} USDC`);

  const tx = await call("/api/tx/buy", { method: "POST", json: { quoteId: quote.body.id, wallet } });
  check("pesan beli untuk wallet", tx.body.mode === "sim", tx.body.error);
  const bought = await call("/api/sim/buy", { method: "POST", json: { quoteId: quote.body.id, wallet, signature: sign(tx.body.message) } });
  check("polis dibuat", bought.status === 200, bought.body.error ?? bought.body.policyId?.slice(0, 12));

  const reuse = await call("/api/tickets/verify", { method: "POST", body: fd });
  check("e-tiket yang sama ditolak", reuse.status === 409, reuse.body.error);
  const replay = await call("/api/sim/buy", { method: "POST", json: { quoteId: quote.body.id, wallet, signature: sign(tx.body.message) } });
  check("quote tidak bisa dipakai dua kali", replay.status === 400, replay.body.error);
  return { policyId: bought.body.policyId as string, payout: quote.body.payout as number, demoKey: bought.body.demoKey as string | undefined };
}

async function main() {
  if (!ADMIN) throw new Error("Set ADMIN_TOKEN (dari .env.local)");
  const seed = await call("/api/admin/seed-pool", { method: "POST", admin: true, json: { amount: 5000 } });
  check("kolam diisi 5000 USDC", seed.status === 200, seed.body.error);

  // Skenario 1: telat 65 menit → cair penuh, dalam BONK
  const f1 = (await call("/api/admin/flights", { method: "POST", admin: true, json: { origin: "CGK", destination: "DPS", departInMinutes: 120 } })).body;
  const p1 = await buyPolicy(f1.flightKey, f1.flightNumber, f1.date, BONK, BONK);
  const poolBefore = (await call("/api/pool")).body.pool;

  await call(`/api/admin/flights/${f1.flightKey}`, { method: "PATCH", admin: true, json: { delayMinutes: 30 } });
  await call("/api/admin/keeper", { method: "POST", admin: true });
  let pol = (await call(`/api/policies/${p1.policyId}`)).body;
  check("telat 30 menit: belum cair", pol.policy.status === "active" && pol.flight.delayMinutes === 30, pol.flight);

  await call(`/api/admin/flights/${f1.flightKey}`, { method: "PATCH", admin: true, json: { delayMinutes: 65 } });
  const k = (await call("/api/admin/keeper", { method: "POST", admin: true })).body;
  pol = (await call(`/api/policies/${p1.policyId}`)).body;
  check("telat 65 menit: santunan cair", pol.policy.status === "paid", k.log);
  check("dicairkan dalam BONK pakai harga saat cair", pol.history[0]?.payoutSymbol === "BONK", pol.history[0]);
  const poolAfter = (await call("/api/pool")).body.pool;
  check(
    "kolam berkurang sebesar santunan, kuncian dilepas",
    poolBefore.totalAssets - poolAfter.totalAssets === p1.payout && poolBefore.locked - poolAfter.locked === p1.payout,
    { before: poolBefore, after: poolAfter },
  );

  // Skenario 2: berangkat tepat waktu → tidak cair, kuncian dilepas, premi jadi untung kolam
  const f2 = (await call("/api/admin/flights", { method: "POST", admin: true, json: { origin: "CGK", destination: "SIN", departInMinutes: 90 } })).body;
  const p2 = await buyPolicy(f2.flightKey, f2.flightNumber, f2.date, USDC, USDC);
  await call(`/api/admin/flights/${f2.flightKey}`, { method: "PATCH", admin: true, json: { status: "departed" } });
  await call("/api/admin/keeper", { method: "POST", admin: true });
  pol = (await call(`/api/policies/${p2.policyId}`)).body;
  check("berangkat tepat waktu: polis ditutup tanpa santunan", pol.policy.status === "closed", pol.history);

  // Skenario 3: batal → cair penuh
  const f3 = (await call("/api/admin/flights", { method: "POST", admin: true, json: { origin: "CGK", destination: "SUB", departInMinutes: 200 } })).body;
  const p3 = await buyPolicy(f3.flightKey, f3.flightNumber, f3.date, USDC, USDC);
  await call(`/api/admin/flights/${f3.flightKey}`, { method: "PATCH", admin: true, json: { status: "cancelled" } });
  await call("/api/admin/keeper", { method: "POST", admin: true });
  pol = (await call(`/api/policies/${p3.policyId}`)).body;
  check("batal setelah polis dibeli: santunan cair", pol.policy.status === "paid", pol.history);

  // Skenario 4: tombol "simulate" di halaman polis (tanpa token admin)
  const f4 = (await call("/api/admin/flights", { method: "POST", admin: true, json: { origin: "CGK", destination: "UPG", departInMinutes: 150 } })).body;
  const p4 = await buyPolicy(f4.flightKey, f4.flightNumber, f4.date, USDC, USDC);
  check("pembelian polis demo memberi kunci tombol demo", typeof p4.demoKey === "string" && p4.demoKey.length === 32);
  let sim = await call("/api/demo/simulate", { method: "POST", json: { policyId: p4.policyId, scenario: "depart" } });
  check("simulate tanpa kunci (orang lain) ditolak", sim.status === 403, sim.body.error);
  sim = await call("/api/demo/simulate", { method: "POST", json: { policyId: p4.policyId, scenario: "depart", key: "0".repeat(32) } });
  check("simulate dengan kunci salah ditolak", sim.status === 403, sim.body.error);
  sim = await call("/api/demo/simulate", { method: "POST", json: { policyId: p4.policyId, scenario: "delay30", key: p4.demoKey } });
  check("simulate delay 30: belum cair", sim.body.detail?.policy.status === "active", sim.body.error ?? sim.body.log);
  sim = await call("/api/demo/simulate", { method: "POST", json: { policyId: p4.policyId, scenario: "delay65", key: p4.demoKey } });
  check("simulate delay 65: cair", sim.body.detail?.policy.status === "paid", sim.body.error ?? sim.body.log);
  sim = await call("/api/demo/simulate", { method: "POST", json: { policyId: p4.policyId, scenario: "cancel", key: p4.demoKey } });
  check("simulate pada polis yang sudah cair ditolak", sim.status === 400, sim.body.error);

  // E-tiket demo publik: nama penumpang tidak boleh memuat nomor penerbangan/tanggal (tiket palsu untuk penerbangan asli)
  const forged = await call("/api/demo/eticket", { method: "POST", json: { flightKey: f4.flightKey, passenger: `A GA402 ${f4.date}` } });
  check("e-tiket demo dengan nama berisi nomor penerbangan ditolak", forged.status === 400, forged.body.error);
  const okTicket = await fetch(BASE + "/api/demo/eticket", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ flightKey: f4.flightKey, passenger: "O'NEIL/ANNA-MARIE MS" }),
  });
  check("e-tiket demo dengan nama biasa tetap dibuat", okTicket.status === 200 && (await okTicket.text()).includes("DKIM-Signature"));

  // Penerbangan yang sudah telat tidak bisa dibeli
  const s = await call(`/api/flights/search?flight=${f1.flightNumber}&date=${f1.date}`);
  check("penerbangan yang sudah telat tidak bisa dibeli", s.body.eligible === false, s.body.reason);

  // LP: setor, ajukan tarik, tarik sebelum masa tunggu ditolak. Pesan yang ditandatangani memuat nonce + waktu terbit.
  const lp = async (action: string, amount: number) => {
    const p = (await call("/api/pool/tx", { method: "POST", json: { action, wallet, amount } })).body;
    const json = { action, wallet, amount, signature: sign(p.message), nonce: p.nonce, issuedAt: p.issuedAt };
    return { res: await call("/api/sim/lp", { method: "POST", json }), json };
  };
  const dep = await lp("deposit", 100_000_000);
  check("LP setor 100 USDC", dep.res.status === 200, dep.res.body.error ?? `${dep.res.body.shares} shares`);
  const replay = await call("/api/sim/lp", { method: "POST", json: dep.json });
  check("tanda tangan yang sama tidak bisa dipakai ulang", replay.status === 409, replay.body.error);
  const shares = dep.res.body.shares;
  const req = await lp("request_withdraw", shares);
  check("LP ajukan tarik", req.res.status === 200, req.res.body.error ?? req.res.body.unlockAt);
  const w = await lp("withdraw", 0);
  check("tarik sebelum masa tunggu ditolak", w.res.status === 400, w.res.body.error);

  const fresh = (await call("/api/pool/tx", { method: "POST", json: { action: "deposit", wallet, amount: 1_000_000 } })).body;
  const bad = await call("/api/sim/lp", {
    method: "POST",
    json: { action: "deposit", wallet, amount: 1_000_000, signature: sign("pesan lain"), nonce: fresh.nonce, issuedAt: fresh.issuedAt },
  });
  check("tanda tangan wallet palsu ditolak", bad.status === 401, bad.body.error);

  console.log(failures ? `\n${failures} cek gagal` : "\nSemua cek lolos");
  process.exit(failures ? 1 : 0);
}

main();
