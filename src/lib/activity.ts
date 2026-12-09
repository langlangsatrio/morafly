import { PublicKey, type VersionedTransactionResponse } from "@solana/web3.js";
import type { BN } from "@coral-xyz/anchor";
import idlJson from "@/idl/mora.json";
import { config } from "./config";
import { db } from "./db";
import { fromBaseUnits } from "./desk";
import { policyIdsByAddress, programEvents } from "./ledger/chain";
import { connection, explorerTx, pdas, programId } from "./solana";
import { testSymbol, testTokenByMint } from "./testTokens";

// Riwayat uang per wallet (halaman Activity). Satu transaksi dibaca sekali: event program menentukan apa yang terjadi
// dan nilainya dalam USDC (premi, harga jual, santunan), perubahan saldo token wallet menunjukkan apa yang benar-benar
// keluar atau masuk (mis. −48,26 tJUP untuk premi $10, +23,5 juta tBONK untuk santunan $46).

export type ActivityKind =
  | "cover_bought"
  | "cover_bought_resale"
  | "cover_sold"
  | "listed"
  | "unlisted"
  | "payout"
  | "refund"
  | "lp_deposit"
  | "lp_withdraw"
  | "test_tokens";

export type TokenMove = { symbol: string; mint: string; amount: string };

type Row = { wallet: string; kind: ActivityKind; policy?: string; usd?: bigint; price?: bigint; pool?: string };

// Instruksi LP tidak memancarkan event: dikenali dari discriminator, pemiliknya dari posisi akun "owner" di IDL.
const LP_IX = (idlJson as { instructions: { name: string; discriminator: number[]; accounts: { name: string }[] }[] }).instructions
  .filter((i) => i.name === "deposit_lp" || i.name === "withdraw_lp")
  .map((i) => ({
    kind: (i.name === "deposit_lp" ? "lp_deposit" : "lp_withdraw") as ActivityKind,
    disc: Buffer.from(i.discriminator),
    owner: i.accounts.findIndex((a) => a.name === "owner"),
    pool: i.accounts.findIndex((a) => a.name === "pool"),
  }));

const big = (v: BN | number | bigint) => BigInt(v.toString());
const b58 = (v: PublicKey | string) => (typeof v === "string" ? v : v.toBase58());

export const symbolForMint = (mint: string) => {
  if (mint === config.usdcMint) return "USDC";
  const t = testTokenByMint(mint);
  return t ? testSymbol(t.symbol) : `${mint.slice(0, 4)}…`;
};

// Perubahan saldo token per pemilik: owner → mint → { delta, decimals }.
function tokenDeltas(tx: VersionedTransactionResponse) {
  const out = new Map<string, Map<string, { delta: bigint; decimals: number }>>();
  const pre = new Map((tx.meta?.preTokenBalances ?? []).map((b) => [b.accountIndex, b]));
  const post = new Map((tx.meta?.postTokenBalances ?? []).map((b) => [b.accountIndex, b]));
  for (const i of new Set([...pre.keys(), ...post.keys()])) {
    const a = pre.get(i);
    const b = post.get(i);
    const owner = b?.owner ?? a?.owner;
    const mint = b?.mint ?? a?.mint;
    if (!owner || !mint) continue;
    const delta = BigInt(b?.uiTokenAmount.amount ?? "0") - BigInt(a?.uiTokenAmount.amount ?? "0");
    const byMint = out.get(owner) ?? new Map();
    const cur = byMint.get(mint);
    byMint.set(mint, { delta: (cur?.delta ?? BigInt(0)) + delta, decimals: b?.uiTokenAmount.decimals ?? a!.uiTokenAmount.decimals });
    out.set(owner, byMint);
  }
  return out;
}

function movesOf(deltas: ReturnType<typeof tokenDeltas>, wallet: string): TokenMove[] {
  return [...(deltas.get(wallet) ?? new Map<string, { delta: bigint; decimals: number }>())]
    .filter(([, d]) => d.delta !== BigInt(0))
    .map(([mint, d]) => ({
      mint,
      symbol: symbolForMint(mint),
      amount: `${d.delta < BigInt(0) ? "-" : "+"}${fromBaseUnits(d.delta < BigInt(0) ? -d.delta : d.delta, d.decimals)}`,
    }));
}

// Transaksi yang baru terkonfirmasi kadang belum bisa dibaca beberapa detik pertama.
export async function fetchConfirmedTx(signature: string) {
  for (let i = 0; i < 4; i++) {
    const tx = await connection().getTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    if (tx) return tx;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}

/**
 * Catat aktivitas semua wallet yang terlibat di satu transaksi. Aman dipanggil berulang (id per tanda tangan).
 * `fallback`: untuk transaksi tanpa instruksi program (faucet), baris yang dicatat untuk wallet itu.
 */
export async function recordActivityTx(
  signature: string,
  opts: { tx?: VersionedTransactionResponse | null; fallback?: { wallet: string; kind: ActivityKind } } = {},
) {
  if (config.ledgerMode !== "chain") return 0;
  const tx = opts.tx ?? (await fetchConfirmedTx(signature));
  if (!tx || tx.meta?.err) return 0;

  const rows: Row[] = [];
  for (const { name, data } of programEvents(tx.meta?.logMessages ?? [])) {
    const policy = data.policy ? b58(data.policy) : undefined;
    if (name === "policycreated") rows.push({ wallet: b58(data.owner), kind: "cover_bought", policy, usd: -big(data.premium) });
    else if (name === "policytransferred") {
      rows.push({ wallet: b58(data.from), kind: "cover_sold", policy, usd: big(data.price) - big(data.fee) });
      rows.push({ wallet: b58(data.to), kind: "cover_bought_resale", policy, usd: -big(data.price) });
    } else if (name === "policylisted") rows.push({ wallet: b58(data.seller), kind: "listed", policy, price: big(data.price) });
    else if (name === "listingcancelled") rows.push({ wallet: b58(data.seller), kind: "unlisted", policy });
    else if (name === "policypaid") rows.push({ wallet: b58(data.owner), kind: "payout", policy, usd: big(data.amount) });
    else if (name === "policyrefunded") rows.push({ wallet: b58(data.owner), kind: "refund", policy, usd: big(data.amount) });
  }

  const deltas = tokenDeltas(tx);
  const msg = tx.transaction.message;
  const keys = msg.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses });
  const pid = programId().toBase58();
  for (const ix of msg.compiledInstructions) {
    if (keys.get(ix.programIdIndex)?.toBase58() !== pid) continue;
    const lp = LP_IX.find((l) => Buffer.from(ix.data.subarray(0, 8)).equals(l.disc));
    const owner = lp && keys.get(ix.accountKeyIndexes[lp.owner])?.toBase58();
    if (!lp || !owner) continue;
    const usdc = deltas.get(owner)?.get(config.usdcMint)?.delta ?? BigInt(0);
    rows.push({ wallet: owner, kind: lp.kind, usd: usdc, pool: keys.get(ix.accountKeyIndexes[lp.pool])?.toBase58() });
  }

  // Hanya pool yang dipakai app sekarang: pool lama di devnet memakai mint USDC lain dan tidak tampil di halaman mana pun.
  const ids = await policyIdsByAddress([...new Set(rows.flatMap((r) => (r.policy ? [r.policy] : [])))].map((p) => new PublicKey(p)));
  const current = pdas.pool().toBase58();
  const kept = rows.filter((r) => (r.policy ? ids.get(r.policy)?.pool === current : !r.pool || r.pool === current));
  if (!kept.length && opts.fallback) kept.push({ wallet: opts.fallback.wallet, kind: opts.fallback.kind });
  if (!kept.length) return 0;

  const at = new Date((tx.blockTime ?? Math.floor(Date.now() / 1000)) * 1000);
  const r = await db.activity.createMany({
    data: kept.map((row) => ({
      id: `${signature}:${row.wallet}:${row.kind}`,
      wallet: row.wallet,
      kind: row.kind,
      policyId: row.policy ? (ids.get(row.policy)?.id ?? null) : null,
      usd: row.usd ?? null,
      price: row.price ?? null,
      tokens: movesOf(deltas, row.wallet),
      tx: signature,
      at,
    })),
    skipDuplicates: true,
  });
  return r.count;
}

/** Pencatatan yang gagal tidak boleh menggagalkan transaksinya: cukup dicatat di log server. */
export const recordActivitySafe = (signature: string, opts?: Parameters<typeof recordActivityTx>[1]) =>
  recordActivityTx(signature, opts).catch((e) => {
    console.warn(`activity ${signature.slice(0, 8)}…:`, (e as Error).message);
    return 0;
  });

// Jenis yang dihitung di ringkasan (uang untuk cover). Token uji dan setoran pool tidak dihitung sebagai belanja.
const SPENT: ActivityKind[] = ["cover_bought", "cover_bought_resale"];
const RECEIVED: ActivityKind[] = ["payout", "refund", "cover_sold"];

export async function walletActivity(wallet: string, limit = 200) {
  const [rows, sums] = await Promise.all([
    db.activity.findMany({ where: { wallet }, orderBy: { at: "desc" }, take: limit }),
    db.activity.groupBy({ by: ["kind"], where: { wallet }, _sum: { usd: true }, _count: { _all: true } }),
  ]);
  const policyIds = [...new Set(rows.flatMap((r) => (r.policyId ? [r.policyId] : [])))];
  const tickets = policyIds.length ? await db.ticket.findMany({ where: { ticketHash: { in: policyIds } } }) : [];
  const flightOf = new Map(tickets.map((t) => [t.ticketHash, t.flightKey]));
  const flights = tickets.length
    ? await db.flightCache.findMany({ where: { flightKey: { in: [...new Set(tickets.map((t) => t.flightKey))] } } })
    : [];
  const route = new Map(flights.map((f) => [f.flightKey, { flightNumber: f.flightNumber, origin: f.origin, destination: f.destination }]));

  const total = (kinds: ActivityKind[]) =>
    sums.filter((s) => kinds.includes(s.kind as ActivityKind)).reduce((a, s) => a + Number(s._sum.usd ?? 0), 0);
  const spent = -total(SPENT);
  const received = total(RECEIVED);
  return {
    summary: { spent, received, net: received - spent, count: sums.reduce((a, s) => a + s._count._all, 0) },
    items: rows.map((r) => ({
      id: r.id,
      kind: r.kind as ActivityKind,
      policyId: r.policyId,
      flight: r.policyId ? (route.get(flightOf.get(r.policyId) ?? "") ?? null) : null,
      usd: r.usd === null ? null : Number(r.usd),
      price: r.price === null ? null : Number(r.price),
      tokens: r.tokens as TokenMove[],
      tx: r.tx,
      explorer: explorerTx(r.tx),
      at: r.at.toISOString(),
    })),
  };
}
