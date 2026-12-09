import { config } from "./config";
import { db } from "./db";
import { chainLedger, ledger, type FlightView, type PolicyView } from "./ledger";
import { RESALE_FEE_BPS, tradingOpen } from "./ledger/rules";
import { PRICING } from "./pricing";
import { explorerTx } from "./solana";

// Peluang yang dipakai saat polis dihargai: pengali = targetLossRatio / p, jadi p = targetLossRatio × premi / santunan.
// Ini batas atas model (lihat pricing.ts), bukan peluang rata-rata.
export const pricedOdds = (p: Pick<PolicyView, "premium" | "payout">) => (p.payout ? (PRICING.targetLossRatio * p.premium) / p.payout : 0);

// Info pasar sekunder untuk satu polis (hanya mode on-chain).
async function marketInfo(p: PolicyView, flight: FlightView | null) {
  if (config.ledgerMode !== "chain") return null;
  const open = p.status === "active" && !!flight && tradingOpen({ ...flight, scheduledDep: new Date(flight.scheduledDep) }, new Date());
  return {
    tradingOpen: open,
    listing: await chainLedger.getListing(p.id, p, flight),
    pricedOdds: pricedOdds(p),
    feeBps: RESALE_FEE_BPS,
  };
}

// Gabungan akun Policy + Flight + cache rute + riwayat pencairan untuk halaman polis.
// opts.flight: akun Flight yang sudah dipegang pemanggil (undefined = ambil sendiri).
export async function policyDetail(p: PolicyView, opts?: { market?: boolean; flight?: FlightView | null }) {
  const [flight, cache, logs] = await Promise.all([
    opts?.flight !== undefined ? opts.flight : ledger().getFlight(p.flightKey),
    db.flightCache.findUnique({ where: { flightKey: p.flightKey } }),
    db.payoutLog.findMany({ where: { policyId: p.id }, orderBy: { createdAt: "asc" } }),
  ]);
  return {
    policy: p,
    flight,
    route: cache
      ? { origin: cache.origin, destination: cache.destination, flightNumber: cache.flightNumber, mirrorOf: cache.mirrorOf }
      : null,
    history: logs.map((l) => ({
      kind: l.kind,
      amount: Number(l.amount),
      payoutSymbol: l.payoutSymbol,
      tokenAmount: l.tokenAmount,
      priceUsd: l.priceUsd,
      tx: l.tx,
      explorer: explorerTx(l.tx),
      at: l.createdAt.toISOString(),
    })),
    market: opts?.market === false ? null : await marketInfo(p, flight),
  };
}
