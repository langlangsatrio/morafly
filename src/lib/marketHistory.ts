import type { VersionedTransaction, VersionedTransactionResponse } from "@solana/web3.js";
import idlJson from "@/idl/mora.json";
import { config } from "./config";
import { db } from "./db";
import { chainLedger, marketEventsFromLogs } from "./ledger/chain";
import type { ListingView, PolicyView } from "./ledger/types";
import { connection, programId } from "./solana";

// Riwayat pasar sekunder per penerbangan, untuk grafik harga di halaman Market.
// Sumbernya event program pada transaksi yang di-relay /api/tx/send, plus listing yang sedang terlihat di chain
// (supaya listing yang dipasang di luar relay tetap tercatat). Harga dinormalkan ke santunan: price / payout.

export type MarketPoint = { at: string; kind: "listed" | "sold"; price: number; payout: number };

const MARKET_IX = (idlJson as { instructions: { name: string; discriminator: number[] }[] }).instructions
  .filter((i) => i.name === "list_policy" || i.name === "buy_listing")
  .map((i) => Buffer.from(i.discriminator));

// Hanya transaksi yang memanggil list_policy / buy_listing yang perlu dibaca ulang (hemat panggilan RPC).
export function touchesMarket(tx: VersionedTransaction) {
  const keys = tx.message.staticAccountKeys;
  const pid = programId().toBase58();
  return tx.message.compiledInstructions.some(
    (ix) => keys[ix.programIdIndex]?.toBase58() === pid && MARKET_IX.some((d) => Buffer.from(ix.data.subarray(0, 8)).equals(d)),
  );
}

const listedId = (policyId: string, createdAt: string) => `listed:${policyId}:${Math.floor(new Date(createdAt).getTime() / 1000)}`;

async function save(id: string, kind: "listed" | "sold", policy: PolicyView, price: number, at: Date) {
  await db.marketEvent.upsert({
    where: { id },
    create: { id, kind, policyId: policy.id, flightKey: policy.flightKey, price: BigInt(price), payout: BigInt(policy.payout), at },
    update: {},
  });
}

// `prefetched`: transaksi yang sudah dibaca pemanggil (null = belum bisa dibaca), supaya tidak dibaca dua kali.
export async function recordMarketTx(signature: string, prefetched?: VersionedTransactionResponse | null) {
  if (config.ledgerMode !== "chain") return;
  const tx =
    prefetched !== undefined
      ? prefetched
      : await connection().getTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
  if (!tx || tx.meta?.err) return;
  const at = new Date((tx.blockTime ?? Math.floor(Date.now() / 1000)) * 1000);
  for (const e of await marketEventsFromLogs(tx.meta?.logMessages ?? [])) {
    if (e.kind === "sold") {
      await save(`sold:${signature}`, "sold", e.policy, e.price, at);
    } else {
      // Pakai created_at akun listing sebagai kunci, sama dengan recordListings, supaya tidak tercatat dua kali.
      const l = await chainLedger.getListing(e.policy.id, e.policy, null);
      await save(listedId(e.policy.id, l?.createdAt ?? at.toISOString()), "listed", e.policy, e.price, l ? new Date(l.createdAt) : at);
    }
  }
}

// Listing yang sudah dicatat proses ini tidak ditulis lagi tiap kali halaman Market dimuat.
const recorded = new Set<string>();

export async function recordListings(rows: { listing: ListingView; policy: PolicyView }[]) {
  if (recorded.size > 5000) recorded.clear();
  await Promise.all(
    rows.map(async ({ listing, policy }) => {
      const id = listedId(policy.id, listing.createdAt);
      if (recorded.has(id)) return;
      await save(id, "listed", policy, listing.price, new Date(listing.createdAt));
      recorded.add(id);
    }),
  );
}

// Paling banyak HISTORY_PER_FLIGHT titik terbaru per penerbangan. Riwayat dikirim utuh di tiap respons /api/market,
// jadi tidak boleh tumbuh tanpa batas, dan satu penerbangan yang dibanjiri listing tidak boleh menggeser riwayat lainnya.
const HISTORY_PER_FLIGHT = 200;

export async function historyByFlight(flightKeys: string[]) {
  const rows = (
    await Promise.all(
      flightKeys.map(async (flightKey) =>
        (await db.marketEvent.findMany({ where: { flightKey }, orderBy: { at: "desc" }, take: HISTORY_PER_FLIGHT })).reverse(),
      ),
    )
  ).flat();
  const out = new Map<string, MarketPoint[]>();
  for (const r of rows) {
    const list = out.get(r.flightKey) ?? [];
    list.push({ at: r.at.toISOString(), kind: r.kind as MarketPoint["kind"], price: Number(r.price), payout: Number(r.payout) });
    out.set(r.flightKey, list);
  }
  return out;
}
