// Pasar sekunder di devnet, dari awal sampai cair, lewat API web yang sama dengan UI:
//   A beli cover (e-ticket demo) → A pasang harga → B beli → kunci demo A ditolak → B buka kunci dengan
//   tanda tangan wallet → delay 65 menit → santunan ke B, bukan ke A.
// Penerbangan uji (kode ZZ): TIDAK memanggil AirLabs/AviationStack.
//   npm run demo:resale:devnet   (server: npm run start:devnet)
//   LIST_ONLY=1 PRICE=4 npm run demo:resale:devnet   → hanya A beli + pasang harga (mengisi halaman Market)
//   PAY=JUP PAYOUT=BONK npm run demo:resale:devnet   → A bayar dengan token tiruan, santunan ke B dalam token tiruan
//   RESALE_PAY=WIF npm run demo:resale:devnet        → B membeli listing dengan token tiruan (BONK/WIF/JUP dari faucet)
//   (server SWAP_MODE=desk)
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Connection, Keypair, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { testTokenFor } from "../src/lib/testTokens";

const BASE = process.env.BASE ?? "http://localhost:3300";
const RPC = process.env.CHAIN_RPC_URL ?? "https://api.devnet.solana.com";
const ADMIN = process.env.ADMIN_TOKEN ?? "";
const PREMIUM = Number(process.env.PREMIUM ?? 10);
const PRICE = Number(process.env.PRICE ?? 4);
const PAY = (process.env.PAY ?? "USDC").toUpperCase();
const PAYOUT = (process.env.PAYOUT ?? "USDC").toUpperCase();
const ex = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

async function call(path: string, init: { json?: unknown; body?: BodyInit; admin?: boolean; allowError?: boolean } = {}) {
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
  if (!res.ok && !init.allowError) throw new Error(`${path} → ${res.status} ${typeof body === "string" ? body.slice(0, 200) : body.error}`);
  return init.allowError ? { status: res.status, body } : body;
}

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  if (!ok) failures++;
  console.log(`   ${ok ? "✓" : "✗"} ${label}${ok || detail === undefined ? "" : ` (${JSON.stringify(detail)})`}`);
}

async function signAndSend(kp: Keypair, b64: string) {
  const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
  tx.sign([kp]);
  const r = await call("/api/tx/send", { json: { tx: Buffer.from(tx.serialize()).toString("base64") } });
  return r.signature as string;
}

async function main() {
  const cfg = await call("/api/config");
  if (cfg.ledgerMode !== "chain") throw new Error("Server tidak dalam mode chain");
  const conn = new Connection(RPC, "confirmed");
  const mint = new PublicKey(cfg.usdcMint);
  const usdc = async (k: Keypair) => {
    try {
      return Number((await getAccount(conn, getAssociatedTokenAddressSync(mint, k.publicKey))).amount);
    } catch {
      return 0;
    }
  };
  const fmt = (micro: number) => (micro / 1e6).toFixed(2);
  // Token bayar / cair: mint mainnet dari daftar CoinGecko, token tiruannya dari src/lib/testTokens.devnet.json.
  const { tokens } = await call("/api/tokens");
  const pick = (sym: string) => {
    if (sym === "USDC") return { real: cfg.usdcMint as string, label: "tUSDC", mint, decimals: 6 };
    const real = tokens.find((t: any) => t.symbol === sym)?.mint;
    const tt = real && testTokenFor(real);
    if (!tt) throw new Error(`Tidak ada token tiruan untuk ${sym}`);
    return { real: real as string, label: `t${sym}`, mint: new PublicKey(tt.mint), decimals: tt.decimals };
  };
  const pay = pick(PAY);
  const payout = pick(PAYOUT);
  const tok = async (k: Keypair, m: PublicKey) => {
    try {
      return (await getAccount(conn, getAssociatedTokenAddressSync(m, k.publicKey))).amount;
    } catch {
      return BigInt(0);
    }
  };
  const A = Keypair.generate();
  const B = Keypair.generate();
  const a = A.publicKey.toBase58();
  const b = B.publicKey.toBase58();
  console.log(`Penjual A: ${a}\nPembeli B: ${b}`);

  await call("/api/demo/faucet", { json: { wallet: a } });
  if (!process.env.LIST_ONLY) await call("/api/demo/faucet", { json: { wallet: b } });
  console.log(`1. Faucet → A ${fmt(await usdc(A))}, B ${fmt(await usdc(B))} tUSDC`);

  const flight = await call("/api/admin/flights", { admin: true, json: { origin: "CGK", destination: "DPS", departInMinutes: 120 } });
  const eml = await fetch(BASE + "/api/admin/eticket", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-token": ADMIN },
    body: JSON.stringify({ flightKey: flight.flightKey, passenger: "SANTOSO/BUDI MR" }),
  }).then((r) => r.text());
  const fd = new FormData();
  fd.append("file", new Blob([eml]), "e.eml");
  fd.append("flightKey", flight.flightKey);
  const ticket = await call("/api/tickets/verify", { body: fd });
  await call(`/api/flights/search?flight=${flight.flightNumber}&date=${flight.date}`);
  const quote = await call("/api/quote", {
    json: { flightKey: flight.flightKey, ticketHash: ticket.ticketHash, premium: PREMIUM, payToken: pay.real, payoutMint: payout.real, wallet: a },
  });
  const built = await call("/api/tx/buy", { json: { quoteId: quote.id, wallet: a } });
  const policyId = built.policyId as string;
  console.log(
    `2. A beli cover ${flight.flightNumber}: premi ${PREMIUM} USDC = ${quote.payTokenAmt} ${quote.payTokenSymbol} → santunan ${fmt(quote.payout)} USDC dalam ${payout.label}\n   ${ex(await signAndSend(A, built.tx))}`,
  );

  let detail = await call(`/api/policies/${policyId}`);
  check("halaman polis: perdagangan terbuka, belum ada listing", detail.market?.tradingOpen === true && detail.market?.listing === null, detail.market);
  const rejected = await call("/api/market/tx", { json: { action: "list", wallet: b, policyId, price: 1e6, expiresAt: Math.floor(Date.now() / 1000) + 3600 } , allowError: true });
  check("B tidak bisa menjual cover milik A", rejected.status === 403, rejected.body);

  const listTx = await call("/api/market/tx", { json: { action: "list", wallet: a, policyId, price: PRICE * 1e6, expiresAt: Math.floor(Date.now() / 1000) + 24 * 3600 } });
  console.log(`3. A pasang harga ${PRICE} tUSDC\n   ${ex(await signAndSend(A, listTx.tx))}`);
  // Cari per nomor penerbangan: daftar /api/market dibagi per halaman, listing baru belum tentu ada di halaman pertama.
  const market = await call(`/api/market?q=${encodeURIComponent(flight.flightNumber)}`);
  const row = market.listings.find((r: any) => r.listing.policyId === policyId);
  check("muncul di /api/market", !!row && row.listing.price === PRICE * 1e6 && row.listing.live, market.listings.length);
  console.log(`   odds dari harga ${(row?.listing.price / row?.detail.policy.payout * 100).toFixed(1)}% vs model ${(row?.pricedOdds * 100).toFixed(1)}%`);
  // LIST_ONLY=1: berhenti di sini, listing tetap terpasang 24 jam (mis. untuk mengisi halaman Market sebelum rekam video).
  if (process.env.LIST_ONLY) {
    console.log(`\nListing terpasang. Halaman polis: ${BASE}/policy/${policyId}`);
    return;
  }

  const stale = await call("/api/market/tx", { json: { action: "buy", wallet: b, policyId, expectedPrice: (PRICE - 1) * 1e6 }, allowError: true });
  check("harga yang dilihat pembeli harus sama", stale.status === 409, stale.body);

  const resalePay = process.env.RESALE_PAY ? pick(process.env.RESALE_PAY.toUpperCase()) : null;
  const [aBefore, bBefore] = [await usdc(A), await usdc(B)];
  const bPayTokBefore = resalePay ? await tok(B, resalePay.mint) : BigInt(0);
  const buyTx = await call("/api/market/tx", {
    json: { action: "buy", wallet: b, policyId, expectedPrice: PRICE * 1e6, ...(resalePay ? { payToken: resalePay.real } : {}) },
  });
  const via = resalePay ? ` dengan ${buyTx.paid?.amount} ${buyTx.paid?.symbol}` : "";
  console.log(`4. B beli cover dari A${via}\n   ${ex(await signAndSend(B, buyTx.tx))}`);
  const [aAfter, bAfter] = [await usdc(A), await usdc(B)];
  check(`A menerima ${fmt(PRICE * 1e6 * 0.99)} (harga − 1%)`, aAfter - aBefore === PRICE * 1e6 * 0.99, aAfter - aBefore);
  if (resalePay) {
    const spent = bPayTokBefore - (await tok(B, resalePay.mint));
    const quoted = BigInt(Math.round(Number(buyTx.paid.amount) * 10 ** resalePay.decimals));
    check(`B membayar ${buyTx.paid.amount} ${resalePay.label}`, spent === quoted, { spent: spent.toString(), quoted: quoted.toString() });
    check("USDC B tidak berubah (meja menukar tepat sebesar harga)", bAfter === bBefore, bBefore - bAfter);
  } else {
    check(`B membayar ${PRICE}`, bBefore - bAfter === PRICE * 1e6, bBefore - bAfter);
  }
  detail = await call(`/api/policies/${policyId}`);
  check("pemilik polis sekarang B, listing sudah tidak ada", detail.policy.owner === b && detail.market?.listing === null, detail.policy.owner);
  check("cover pindah ke daftar polis B", (await call(`/api/policies?wallet=${b}`)).policies.some((p: any) => p.policy.id === policyId));
  check("dan hilang dari daftar polis A", !(await call(`/api/policies?wallet=${a}`)).policies.some((p: any) => p.policy.id === policyId));
  check("tidak lagi dijual di /api/market", !(await call("/api/market")).listings.some((r: any) => r.listing.policyId === policyId));

  const oldKey = await call("/api/demo/simulate", { json: { policyId, scenario: "depart", key: built.demoKey }, allowError: true });
  check("kunci demo A (penjual) ditolak setelah cover terjual", oldKey.status === 403, oldKey.body);
  const notOwner = await call("/api/demo/key", { json: { policyId, wallet: a }, allowError: true });
  check("A tidak bisa meminta kunci baru", notOwner.status === 403, notOwner.body);

  const req = await call("/api/demo/key", { json: { policyId, wallet: b } });
  const sig = bs58.encode(nacl.sign.detached(new TextEncoder().encode(req.message), B.secretKey));
  const badSig = bs58.encode(nacl.sign.detached(new TextEncoder().encode(req.message), A.secretKey));
  const forged = await call("/api/demo/key", { json: { policyId, wallet: b, issuedAt: req.issuedAt, signature: badSig }, allowError: true });
  check("tanda tangan dompet lain ditolak", forged.status === 401, forged.body);
  const { key } = await call("/api/demo/key", { json: { policyId, wallet: b, issuedAt: req.issuedAt, signature: sig } });
  console.log("5. B membuka kunci demo dengan tanda tangan wallet");

  const bBeforePayout = await usdc(B);
  const aBeforePayout = await usdc(A);
  const bTokBefore = await tok(B, payout.mint);
  const aTokBefore = await tok(A, payout.mint);
  const sim = await call("/api/demo/simulate", { json: { policyId, scenario: "delay65", key } });
  console.log(`6. B simulasikan delay 65 menit → keeper:`);
  for (const l of sim.log ?? []) console.log(`   - ${l.action}: ${l.detail ?? ""}`);
  check("polis cair", sim.detail?.policy.status === "paid", sim.detail?.policy.status);
  let delivered = quote.payout / 1e6; // jumlah token yang masuk ke B
  if (PAYOUT === "USDC") {
    check(`santunan ${fmt(quote.payout)} ke B`, (await usdc(B)) - bBeforePayout === quote.payout, (await usdc(B)) - bBeforePayout);
    check("A tidak menerima apa-apa", (await usdc(A)) === aBeforePayout);
  } else {
    // Jumlah token yang diantar tercatat di riwayat polis (harga CoinGecko saat cair).
    const paid = (await call(`/api/policies/${policyId}`)).history?.find((h: any) => h.kind === "paid");
    const got = (await tok(B, payout.mint)) - bTokBefore;
    delivered = Number(got) / 10 ** payout.decimals;
    const expected = BigInt(Math.round(Number(paid?.tokenAmount ?? 0) * 10 ** payout.decimals));
    console.log(`   B menerima ${Number(got) / 10 ** payout.decimals} ${payout.label} (harga $${paid?.priceUsd})`);
    check(`santunan ke B dalam ${payout.label}, sesuai riwayat polis`, got > BigInt(0) && got === expected, { got: got.toString(), expected: expected.toString() });
    check("B tidak menerima USDC", (await usdc(B)) === bBeforePayout);
    check("A tidak menerima apa-apa", (await usdc(A)) === aBeforePayout && (await tok(A, payout.mint)) === aTokBefore);
  }

  // Halaman Activity: uang keluar-masuk tiap wallet tercatat sama dengan saldo yang benar-benar berubah.
  console.log("7. Halaman Activity");
  const actA = await call(`/api/activity?wallet=${a}`);
  const actB = await call(`/api/activity?wallet=${b}`);
  const of = (act: any, kind: string) => act.items.find((i: any) => i.kind === kind && i.policyId === policyId);
  const amt = (row: any, symbol: string) => Number(row?.tokens.find((t: any) => t.symbol === symbol)?.amount ?? NaN);
  const near = (x: number, y: number) => Math.abs(x - y) <= Math.abs(y) * 1e-9;
  check("A: token uji dari faucet", actA.items.some((i: any) => i.kind === "test_tokens"));
  const boughtA = of(actA, "cover_bought");
  check(`A: beli cover −${PREMIUM} USDC, dibayar ${quote.payTokenAmt} ${quote.payTokenSymbol}`, boughtA?.usd === -PREMIUM * 1e6 && near(amt(boughtA, pay.label === "tUSDC" ? "USDC" : pay.label), -Number(quote.payTokenAmt)), boughtA);
  check("A: pasang harga tercatat", of(actA, "listed")?.price === PRICE * 1e6);
  const soldA = of(actA, "cover_sold");
  check(`A: jual +${(PRICE * 0.99).toFixed(2)} USDC`, soldA?.usd === PRICE * 0.99 * 1e6 && near(amt(soldA, "USDC"), PRICE * 0.99), soldA);
  const boughtB = of(actB, "cover_bought_resale");
  check(
    `B: beli di pasar −${PRICE} USDC${resalePay ? `, dibayar ${buyTx.paid.amount} ${resalePay.label}` : ""}`,
    boughtB?.usd === -PRICE * 1e6 &&
      (resalePay ? near(amt(boughtB, resalePay.label), -Number(buyTx.paid.amount)) : near(amt(boughtB, "USDC"), -PRICE)),
    boughtB,
  );
  const paidB = of(actB, "payout");
  check(`B: santunan +${delivered} ${payout.label === "tUSDC" ? "USDC" : payout.label}`, paidB?.usd === quote.payout && near(amt(paidB, payout.label === "tUSDC" ? "USDC" : payout.label), delivered), paidB);
  check("A: tidak ada santunan", !of(actA, "payout"));
  check(`ringkasan B: belanja ${PRICE}, terima ${fmt(quote.payout)}`, actB.summary.spent === PRICE * 1e6 && actB.summary.received === quote.payout, actB.summary);

  console.log(`\nHalaman polis: ${BASE}/policy/${policyId}`);
  console.log(failures ? `\n${failures} cek GAGAL` : "\nSemua cek lolos");
  if (failures) process.exit(1);
}

main().catch((e) => {
  console.error("Gagal:", e.message);
  process.exit(1);
});
