import { config, rules } from "./config";
import { isIsoDate, makeFlightKey, normalizeFlightNumber, parseFlightKey } from "./flightKey";
import { findFlight } from "./flights/providers";
import { QuotaExceeded } from "./quota";
import type { DateKind, FlightInfo } from "./flights/types";
import { HttpError } from "./api";
import { db } from "./db";
import { ledger } from "./ledger";
import { premiumRange, pricingFor } from "./pricing";
import { isBadWeather } from "./weather";

// Logika bersama untuk cari penerbangan dan quote: kelayakan beli dan batas santunan saat ini.

// dateKind "local": tanggal yang diketik pengguna (tanggal berangkat setempat, seperti di e-tiket).
// dateKind "utc": tanggal dari flight_key.
export async function lookupFlight(rawNumber: string, date: string, dateKind: DateKind = "local"): Promise<FlightInfo> {
  const fn = normalizeFlightNumber(rawNumber);
  if (!fn) throw new HttpError(400, "Invalid flight number (e.g. GA402).");
  if (!isIsoDate(date)) throw new HttpError(400, "Invalid date.");
  let info: FlightInfo | null;
  try {
    info = await findFlight(fn, date, dateKind);
  } catch (e) {
    if (e instanceof QuotaExceeded)
      throw new HttpError(503, "Live flight data is at its daily limit. Try again tomorrow, or try a demo flight (ZZ).");
    throw e;
  }
  if (!info) throw new HttpError(404, `Flight ${fn} on ${date} not found.`);
  return info;
}

export async function lookupFlightKey(flightKey: string) {
  const p = parseFlightKey(flightKey);
  if (!p) throw new HttpError(400, "Invalid flight_key.");
  return lookupFlight(p.flightNumber, p.date, "utc");
}

export async function eligibility(info: FlightInfo): Promise<{ eligible: boolean; reason?: string }> {
  if (info.status !== "scheduled") return { eligible: false, reason: "This flight is already delayed, cancelled, or departed." };
  const onchain = await ledger().getFlight(info.flightKey);
  if (onchain && (onchain.triggered || onchain.isFinal)) return { eligible: false, reason: "This flight is already delayed or final." };
  if (info.isDemo) {
    if (!config.demoMode) return { eligible: false, reason: "Demo mode is off." };
    return { eligible: true };
  }
  const hoursLeft = (info.scheduledDep.getTime() - Date.now()) / 3600_000;
  if (hoursLeft < rules.buyCutoffHours) return { eligible: false, reason: "Cover must be bought at least 24 hours before departure." };
  return { eligible: true };
}

const utcDay = (d: Date | string) => new Date(d).toISOString().slice(0, 10);

// Santunan yang sedang terkunci untuk penerbangan aktif dari satu bandara asal pada satu hari (UTC).
export async function lockedAtAirportDay(origin: string, day: string) {
  const flights = (await ledger().activeFlights()).filter((f) => utcDay(f.scheduledDep) === day && f.totalLocked > 0);
  if (!flights.length) return 0;
  const keys = flights.map((f) => f.flightKey);
  const [cached, tests] = await Promise.all([
    db.flightCache.findMany({ where: { flightKey: { in: keys } }, select: { flightKey: true, origin: true } }),
    db.testFlight.findMany({ where: { flightKey: { in: keys } }, select: { flightKey: true, origin: true } }),
  ]);
  const originOf = new Map([...cached, ...tests].map((r) => [r.flightKey, r.origin]));
  return flights.filter((f) => originOf.get(f.flightKey) === origin).reduce((a, f) => a + f.totalLocked, 0);
}

// Santunan maks efektif = batas terkecil dari: per polis, 5% dana bebas, sisa kuota penerbangan,
// dan sisa kuota bandara asal per hari (30%, atau 15% kalau ramalan di bandara asal buruk).
export async function offerFor(info: FlightInfo) {
  const pool = await ledger().getPool();
  const utilization = pool.totalAssets ? pool.locked / pool.totalAssets : 0;
  const pricing = await pricingFor(info, utilization);
  const badWeather = isBadWeather(pricing.weather.origin);
  const airportDayBps = badWeather ? rules.badWeatherAirportDayBpsOfPool : rules.maxAirportDayBpsOfPool;
  const flight = await ledger().getFlight(info.flightKey);
  const byFree = Math.floor((pool.free * rules.maxPolicyBpsOfFree) / 10_000);
  const byFlight = Math.floor((pool.totalAssets * rules.maxFlightBpsOfPool) / 10_000) - (flight?.totalLocked ?? 0);
  const byAirportDay =
    Math.floor((pool.totalAssets * airportDayBps) / 10_000) -
    (await lockedAtAirportDay(info.origin, utcDay(info.scheduledDep)));
  const maxPayout = Math.max(0, Math.min(rules.maxPayoutPerPolicy, byFree, byFlight, byAirportDay, pool.free));
  const range = premiumRange(pricing.multiplierBps, maxPayout);
  const capacityOk = pricing.forSale && maxPayout >= Math.floor((rules.minPremium * pricing.multiplierBps) / 10_000);
  const limitedBy = maxPayout === byAirportDay ? "airport-day" : maxPayout === byFlight ? "flight" : null;
  return { ...pricing, maxPayout, range, capacityOk, limitedBy, airportDayCapPct: airportDayBps / 100 };
}

export { makeFlightKey };
