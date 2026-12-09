import { db } from "./db";
import { rules } from "./config";
import type { FlightInfo } from "./flights/types";
import { weatherAt, type AirportWeather, type Severity } from "./weather";

// Mesin harga v2. Tujuannya: kalau polis dijual banyak, LP tetap untung, dan pembeli tetap dapat pengali wajar.
//
//   p_rute   = batas atas (persentil ~65, z = 0.4) peluang telat rute, dari model Beta: data rute + prior umum.
//              Makin sedikit data, makin hati-hati.
//   p        = p_rute × faktor cuaca (ramalan di bandara asal saat berangkat dan tujuan saat tiba)
//   pengali  = 0.75 / p (dari p batas atas; hasil nyata ≈ 70% premi), dikurangi kalau kolam ramai, dibatasi 2x..8x
//   tidak dijual kalau p > 35% (risiko terlalu tinggi untuk dihargai adil)
//
// Untung LP rata-rata per premi = (1 − biaya 10%) − 70% = 20%, selama p tidak diremehkan.
// Persentil atas + cuaca + koreksi dari data sungguhan menjaga p tidak diremehkan.

// Parameter harga. Dikalibrasi dengan `npm run stress:lp` (uji tekanan Monte Carlo).
export const PRICING = {
  priorP: 0.15, // rata-rata umum penerbangan telat >= 60 menit atau batal
  priorStrength: 20, // prior dihitung seperti 20 penerbangan
  estimateStrength: 40, // angka perkiraan awal per rute dihitung seperti 40 penerbangan
  z: 0.4, // batas atas ~persentil 65: makin sedikit data, makin hati-hati (dipilih dari stress:lp)
  targetLossRatio: 0.75, // dihitung dari p batas atas; hasil nyata di uji tekanan musim hujan ≈ 70%
  maxP: 0.35, // di atas ini tidak dijual (pengali minimum 2x tidak cukup menutup risiko)
  minMult: 2,
  maxMult: 8,
};

export type PricingDetail = {
  route: string;
  multiplierBps: number;
  pTriggerBps: number; // peluang yang dipakai untuk harga (setelah cuaca)
  sampleSize: number;
  base: { meanBps: number; upperBps: number; flights: number; source: string };
  weather: { origin: AirportWeather; destination: AirportWeather; factor: number };
  utilization: { pct: number; adjustment: number };
  forSale: boolean;
  reason?: string;
};

// Model Beta: rata-rata dan batas atas (mean + z·sd, z = 0.4 ≈ persentil 65; pendekatan normal).
export function routeProbability(stat: { pTriggerBps: number; sampleSize: number; source: string } | null) {
  let a = PRICING.priorP * PRICING.priorStrength;
  let b = (1 - PRICING.priorP) * PRICING.priorStrength;
  let flights = 0;
  if (stat) {
    const p = stat.pTriggerBps / 10_000;
    const n = stat.sampleSize > 0 ? stat.sampleSize : PRICING.estimateStrength;
    a += p * n;
    b += (1 - p) * n;
    flights = stat.sampleSize;
  }
  const mean = a / (a + b);
  const sd = Math.sqrt((mean * (1 - mean)) / (a + b + 1));
  return { mean, upper: Math.min(0.95, mean + PRICING.z * sd), flights };
}

export function multiplierFor(p: number, utilization: number) {
  const adjustment = utilization > 0.5 ? 1 - 0.4 * (utilization - 0.5) : 1; // -20% saat kolam penuh
  const raw = (PRICING.targetLossRatio / p) * adjustment;
  const clamped = Math.min(PRICING.maxMult, Math.max(PRICING.minMult, raw));
  return { multiplierBps: Math.floor(clamped * 10) * 1000, adjustment };
}

export async function pricingFor(info: FlightInfo, utilization: number): Promise<PricingDetail> {
  const route = `${info.origin}-${info.destination}`;
  const [stat, demo] = await Promise.all([
    db.routeStat.findUnique({ where: { route } }),
    info.isDemo ? db.testFlight.findUnique({ where: { flightKey: info.flightKey }, select: { weather: true } }) : null,
  ]);
  const base = routeProbability(stat);

  // Asal: sekitar jam berangkat. Tujuan: perkiraan jam tiba (1–4 jam setelah berangkat).
  const dep = info.scheduledDep.getTime();
  const override = (demo?.weather ?? null) as Severity | null;
  const [origin, destination] = await Promise.all([
    weatherAt(info.origin, new Date(dep - 3600_000), new Date(dep + 3600_000), override),
    weatherAt(info.destination, new Date(dep + 3600_000), new Date(dep + 4 * 3600_000), override ? "clear" : null),
  ]);
  const factor = Math.max(origin.factor, 1 + (destination.factor - 1) * 0.6);
  const p = Math.min(0.95, base.upper * factor);
  const { multiplierBps, adjustment } = multiplierFor(p, utilization);

  const forSale = p <= PRICING.maxP;
  return {
    route,
    multiplierBps,
    pTriggerBps: Math.round(p * 10_000),
    sampleSize: base.flights,
    base: {
      meanBps: Math.round(base.mean * 10_000),
      upperBps: Math.round(base.upper * 10_000),
      flights: base.flights,
      source: stat ? (stat.sampleSize > 0 ? "flight history" : "initial estimate") : "regional average",
    },
    weather: { origin, destination, factor: Math.round(factor * 100) / 100 },
    utilization: { pct: Math.round(utilization * 1000) / 10, adjustment: Math.round(adjustment * 100) / 100 },
    forSale,
    reason: forSale ? undefined : `Delay risk is too high to price fairly right now (${Math.round(p * 100)}% chance). Try again closer to a calmer forecast.`,
  };
}

export function payoutFor(premiumMicro: number, multiplierBps: number) {
  return Math.floor((premiumMicro * multiplierBps) / 10_000);
}

// Rentang slider premi: min 1 USDC, maks sampai santunan menyentuh batas per polis.
export function premiumRange(multiplierBps: number, maxPayoutMicro: number) {
  const min = rules.minPremium;
  const max = Math.max(min, Math.floor((maxPayoutMicro * 10_000) / multiplierBps / 100_000) * 100_000);
  return { min, max, step: 100_000 }; // langkah 0,1 USDC
}
