// Uji alur penuh mode chain lewat API web, dengan transaksi Solana sungguhan:
// faucet → beli polis (wallet uji menandatangani transaksi) → simulasi delay → santunan cair on-chain.
// Butuh: validator/devnet dengan program + `npm run chain:setup`, lalu web mode chain hidup.
//   BASE=http://localhost:3200 npm run smoke:chain
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Connection, Keypair, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, getAccount } from "@solana/spl-token";

const BASE = process.env.BASE ?? "http://localhost:3200";
const ADMIN = process.env.ADMIN_TOKEN ?? "";
let failures = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? "✓" : "✗"} ${name}${detail !== undefined ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!ok) failures++;
};

async function call(path: string, init: { method?: string; json?: unknown; body?: BodyInit; admin?: boolean } = {}) {
  const res = await fetch(BASE + path, {
    method: init.method ?? (init.json || init.body ? "POST" : "GET"),
    headers: { ...(init.json ? { "content-type": "application/json" } : {}), ...(init.admin ? { "x-admin-token": ADMIN } : {}) },
    body: init.json ? JSON.stringify(init.json) : init.body,
  });
  const text = await res.text();
  try {
    return { status: res.status, body: JSON.parse(text) as any };
  } catch {
    return { status: res.status, body: text as any };
  }
}

async function signAndSend(kp: Keypair, b64: string) {
  const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
  tx.sign([kp]);
  return call("/api/tx/send", { json: { tx: Buffer.from(tx.serialize()).toString("base64") } });
}

async function main() {
  const cfg = (await call("/api/config")).body;
  if (cfg.ledgerMode !== "chain") throw new Error("Server tidak dalam mode chain");
  const conn = new Connection(process.env.CHAIN_RPC_URL ?? "http://127.0.0.1:8899", "confirmed");
  const mint = new PublicKey(cfg.usdcMint);
  const buyer = Keypair.generate();
  const wallet = buyer.publicKey.toBase58();
  const usdcBal = async () => {
    try {
      return Number((await getAccount(conn, getAssociatedTokenAddressSync(mint, buyer.publicKey))).amount);
    } catch {
      return 0;
    }
  };

  const f = await call("/api/demo/faucet", { json: { wallet } });
  check("faucet: USDC uji + SOL", f.status === 200, f.body);
  check("saldo USDC 200", (await usdcBal()) === 200_000_000);

  async function buy(dest: string) {
    const flight = (await call("/api/admin/flights", { admin: true, json: { origin: "CGK", destination: dest, departInMinutes: 120 } })).body;
    const eml = await fetch(BASE + "/api/admin/eticket", {
      method: "POST",
      headers: { "content-type": "application/json", "x-admin-token": ADMIN },
      body: JSON.stringify({ flightKey: flight.flightKey, passenger: "SANTOSO/BUDI MR" }),
    }).then((r) => r.text());
    const search = await call(`/api/flights/search?flight=${flight.flightNumber}&date=${flight.date}`);
    check(`${flight.flightNumber}: bisa dibeli, data kolam dari chain`, search.body.eligible === true, search.body.reason ?? search.body.offer?.maxPayout);
    const fd = new FormData();
    fd.append("file", new Blob([eml]), "e.eml");
    fd.append("flightKey", flight.flightKey);
    const ticket = await call("/api/tickets/verify", { body: fd });
    const quote = await call("/api/quote", {
      json: { flightKey: flight.flightKey, ticketHash: ticket.body.ticketHash, premium: 10, payToken: cfg.usdcMint, payoutMint: cfg.usdcMint, wallet },
    });
    check("quote", quote.status === 200, quote.body.error ?? `santunan ${quote.body.payout / 1e6} USDC`);
    const tx = await call("/api/tx/buy", { json: { quoteId: quote.body.id, wallet } });
    check("transaksi beli dirakit server", tx.body.mode === "chain" && !!tx.body.tx, tx.body.error);
    const before = await usdcBal();
    const sent = await signAndSend(buyer, tx.body.tx);
    check("transaksi create_policy terkonfirmasi", sent.status === 200, sent.body.error ?? sent.body.signature?.slice(0, 16));
    check("premi 10 USDC ditarik dari wallet", before - (await usdcBal()) === 10_000_000);
    return { flight, policyId: tx.body.policyId as string, payout: quote.body.payout as number, key: tx.body.demoKey as string | undefined };
  }

  // Skenario 1: telat 65 menit → cair on-chain
  const a = await buy("DPS");
  let pol = await call(`/api/policies/${a.policyId}`);
  check("polis terbaca dari akun on-chain", pol.body.policy?.status === "active" && pol.body.flight?.isDemo === true, pol.body.error);
  const pool1 = (await call("/api/pool")).body.pool;
  check("kolam: santunan dikunci", pool1.locked === a.payout, pool1);
  let before = await usdcBal();
  let sim = await call("/api/demo/simulate", { json: { policyId: a.policyId, scenario: "depart" } });
  check("simulate tanpa kunci pembeli ditolak", sim.status === 403, sim.body.error);
  sim = await call("/api/demo/simulate", { json: { policyId: a.policyId, scenario: "delay30", key: a.key } });
  check("delay 30: belum cair", sim.body.detail?.policy.status === "active", sim.body.error ?? sim.body.log);
  sim = await call("/api/demo/simulate", { json: { policyId: a.policyId, scenario: "delay65", key: a.key } });
  check("delay 65: keeper update_flight + settle_policy on-chain", sim.body.detail?.policy.status === "paid", sim.body.error ?? sim.body.log);
  check("santunan masuk wallet", (await usdcBal()) - before === a.payout, `${((await usdcBal()) - before) / 1e6} USDC`);
  pol = await call(`/api/policies/${a.policyId}`);
  check("riwayat berisi tanda tangan transaksi asli", !!pol.body.history?.[0]?.explorer, pol.body.history?.[0]?.explorer);

  // Skenario 2: berangkat tepat waktu → ditutup, kuncian lepas
  const b = await buy("SIN");
  before = await usdcBal();
  sim = await call("/api/demo/simulate", { json: { policyId: b.policyId, scenario: "depart", key: b.key } });
  check("berangkat tepat waktu: polis ditutup", sim.body.detail?.policy.status === "closed", sim.body.error ?? sim.body.log);
  check("tidak ada santunan", (await usdcBal()) === before);
  check("kuncian kolam kembali 0", (await call("/api/pool")).body.pool.locked === 0);

  // LP lewat web
  const dep = await call("/api/pool/tx", { json: { action: "deposit", wallet, amount: 50_000_000 } });
  const depSent = await signAndSend(buyer, dep.body.tx);
  check("LP setor 50 USDC lewat transaksi", depSent.status === 200, depSent.body.error);
  const lp = (await call(`/api/pool?wallet=${wallet}`)).body.lp;
  check("posisi LP terbaca", lp?.shares > 0, lp);

  const list = await call(`/api/policies?wallet=${wallet}`);
  check("daftar polis wallet", list.body.policies?.length === 2, list.body.policies?.map((p: any) => p.policy.status));

  console.log(failures ? `\n${failures} cek gagal` : "\nSemua cek lolos");
  process.exit(failures ? 1 : 0);
}

main();
