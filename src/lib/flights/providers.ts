import { config } from "../config";
import { db } from "../db";
import { makeFlightKey } from "../flightKey";
import { QuotaExceeded, spend, type Purpose } from "../quota";
import { localDateAt } from "../airports";
import { DateKind, FlightInfo, FlightSource, FlightStatus, minutesBetween } from "./types";

// Nomor penerbangan uji memakai kode maskapai ZZ (tidak dipakai maskapai sungguhan).
export const DEMO_AIRLINE = "ZZ";
// API yang menggantung tidak boleh menahan seluruh putaran keeper atau pencarian.
const FETCH_TIMEOUT_MS = 10_000;
export const isDemoFlightNumber = (fn: string) => fn.startsWith(DEMO_AIRLINE);

function utcDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

const DAY_MS = 86_400_000;
const shiftDate = (iso: string, days: number) => utcDate(new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS));

// Apakah keberangkatan `dep` jatuh pada `date` (UTC, atau waktu setempat di bandara asal).
// Bandara yang zona waktunya tidak diketahui memakai tanggal UTC.
function onDate(dep: Date, origin: string | undefined, date: string, kind: DateKind) {
  const local = kind === "local" && origin ? localDateAt(origin, dep) : null;
  return (local ?? utcDate(dep)) === date;
}

// "2026-12-20 03:10" (UTC) atau ISO -> Date
function parseUtc(s: string | null | undefined): Date | null {
  if (!s) return null;
  const iso = s.includes("T") ? s : `${s.replace(" ", "T")}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

function classify(opts: {
  cancelled: boolean;
  departed: boolean;
  delayMinutes: number;
}): FlightStatus {
  if (opts.cancelled) return "cancelled";
  if (opts.departed) return "departed";
  if (opts.delayMinutes > 0) return "delayed";
  return "scheduled";
}

// ---- Sumber demo: tabel TestFlight, diatur manual dari /admin ----
export const demoSource: FlightSource = {
  name: "demo",
  async getFlight(flightNumber, date, opts) {
    const kind = opts?.dateKind ?? "utc";
    // Tanggal setempat bisa jatuh di tanggal UTC sebelum/sesudahnya.
    const keys = (kind === "local" ? [date, shiftDate(date, -1), shiftDate(date, 1)] : [date]).map((d) => makeFlightKey(flightNumber, d));
    const rows = await db.testFlight.findMany({ where: { flightKey: { in: keys } } });
    // Tautan demo (dari /admin dan /api/demo/flight) memakai tanggal UTC; ketikan pengguna memakai tanggal setempat.
    const f = rows.find((r) => r.flightKey === makeFlightKey(flightNumber, date)) ?? rows.find((r) => onDate(r.scheduledDep, r.origin, date, kind));
    if (!f) return null;
    return {
      flightKey: f.flightKey,
      flightNumber: f.flightNumber,
      date: f.date,
      origin: f.origin,
      destination: f.destination,
      scheduledDep: f.scheduledDep,
      delayMinutes: f.delayMinutes,
      status: f.status as FlightStatus,
      cancelledAt: f.cancelledAt,
      source: "demo",
      isDemo: true,
      mirrorOf: f.mirrorOf,
    };
  },
};

// ---- AirLabs ----
// /schedules: status live, hanya untuk penerbangan dalam beberapa jam ke depan.
// /routes: jadwal rutin (jam UTC + hari operasi), dipakai untuk tanggal yang lebih jauh.
// Setiap panggilan lewat spend() (batas harian) karena paket gratis hanya 1.000 panggilan.
type AirLabsRow = {
  flight_iata?: string;
  dep_iata?: string;
  arr_iata?: string;
  dep_time_utc?: string;
  dep_estimated_utc?: string;
  dep_actual_utc?: string;
  dep_delayed?: number;
  delayed?: number;
  status?: string;
  days?: string[];
};

async function airlabs(method: "schedules" | "routes", flightNumber: string, purpose: Purpose): Promise<AirLabsRow[]> {
  await spend("airlabs", purpose);
  const url = `https://airlabs.co/api/v9/${method}?flight_iata=${encodeURIComponent(flightNumber)}&api_key=${config.airlabsKey}`;
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`AirLabs ${res.status}`);
  const json = (await res.json()) as { response?: AirLabsRow[]; error?: { message?: string; code?: string } };
  if (json.error) throw new Error(`AirLabs ${json.error.code ?? ""} ${json.error.message ?? ""}`.trim());
  return json.response ?? [];
}

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export const airlabsSource: FlightSource = {
  name: "airlabs",
  async getFlight(flightNumber, date, opts) {
    if (!config.airlabsKey) return null;
    const purpose = opts?.purpose ?? "public";
    const kind = opts?.dateKind ?? "utc";
    const hoursAway = (Date.parse(`${date}T12:00:00Z`) - Date.now()) / 3600_000;

    // Hari ini (atau keeper): status live dari /schedules.
    if (opts?.live || hoursAway < 12) {
      const row = (await airlabs("schedules", flightNumber, purpose)).find((r) => {
        const d = parseUtc(r.dep_time_utc);
        return d && onDate(d, r.dep_iata, date, kind);
      });
      if (row) {
        const scheduled = parseUtc(row.dep_time_utc)!;
        const utc = utcDate(scheduled);
        const actual = parseUtc(row.dep_actual_utc);
        const estimated = parseUtc(row.dep_estimated_utc);
        const ref = actual ?? estimated;
        const delay = Math.max(0, row.dep_delayed ?? row.delayed ?? (ref ? minutesBetween(ref, scheduled) : 0));
        const cancelled = row.status === "cancelled";
        return {
          flightKey: makeFlightKey(flightNumber, utc),
          flightNumber,
          date: utc,
          origin: row.dep_iata ?? "",
          destination: row.arr_iata ?? "",
          scheduledDep: scheduled,
          delayMinutes: delay,
          status: classify({ cancelled, departed: !!actual || row.status === "active" || row.status === "landed", delayMinutes: delay }),
          cancelledAt: cancelled ? new Date() : null,
          source: "airlabs",
          isDemo: false,
        };
      }
      if (opts?.live || hoursAway < 0) return null; // keeper tidak memakai jadwal rutin; tanggal lewat tidak punya data
    }

    // Tanggal lebih jauh: susun jadwal dari rute rutin. Status = sesuai jadwal.
    // Hari operasi dicocokkan dengan tanggal yang diminta (waktu setempat kalau dateKind = local).
    const weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
    const route = (await airlabs("routes", flightNumber, purpose)).find((r) => r.dep_time_utc && (!r.days?.length || r.days.includes(weekday)));
    if (!route?.dep_time_utc) return null;
    let scheduled = new Date(`${date}T${route.dep_time_utc.slice(0, 5)}:00Z`);
    if (Number.isNaN(scheduled.getTime())) return null;
    if (kind === "local" && route.dep_iata) {
      // Jam UTC di tanggal yang diketik bisa jatuh di hari setempat lain; geser sehari supaya cocok.
      const local = localDateAt(route.dep_iata, scheduled);
      if (local && local > date) scheduled = new Date(scheduled.getTime() - DAY_MS);
      if (local && local < date) scheduled = new Date(scheduled.getTime() + DAY_MS);
    }
    const utc = utcDate(scheduled);
    return {
      flightKey: makeFlightKey(flightNumber, utc),
      flightNumber,
      date: utc,
      origin: route.dep_iata ?? "",
      destination: route.arr_iata ?? "",
      scheduledDep: scheduled,
      delayMinutes: 0,
      status: "scheduled",
      cancelledAt: null,
      source: "airlabs-routes",
      isDemo: false,
    };
  },
};

// ---- AviationStack: /flights?flight_iata (paket gratis tidak boleh memakai flight_date) ----
// Hanya punya data real-time hari ini, jadi dipakai sebagai sumber cadangan untuk konfirmasi saat cair.
type AvsRow = {
  flight_date?: string;
  flight_status?: string;
  departure?: { iata?: string; timezone?: string; scheduled?: string; estimated?: string; actual?: string; delay?: number | null };
  arrival?: { iata?: string };
};

// Selisih zona waktu terhadap UTC (menit) pada saat `at`.
function zoneOffsetMinutes(tz: string, at: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Math.round((Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - at.getTime()) / 60_000);
}

// AviationStack mengirim jam SETEMPAT bandara dengan akhiran "+00:00" (dicek pada respons asli 9 Des 2026:
// AF25 dari LAX terjadwal 18:55 PST ditulis "2026-12-08T18:55:00+00:00", zona di field `timezone`).
// Ubah ke waktu UTC sebenarnya; tanpa ini tanggalnya bisa bergeser sehari dan penerbangan tidak ditemukan.
function avsTime(s: string | null | undefined, tz: string | undefined): Date | null {
  if (!s) return null;
  const wall = new Date(`${s.slice(0, 19)}Z`); // jam dinding, dibaca seolah UTC
  if (Number.isNaN(wall.getTime())) return null;
  if (!tz) return new Date(s);
  try {
    let utc = new Date(wall.getTime() - zoneOffsetMinutes(tz, wall) * 60_000);
    // Hitung sekali lagi dengan selisih pada waktu hasil, supaya benar di sekitar pergantian jam musim panas.
    utc = new Date(wall.getTime() - zoneOffsetMinutes(tz, utc) * 60_000);
    return utc;
  } catch {
    return new Date(s); // zona tidak dikenal
  }
}

export const aviationstackSource: FlightSource = {
  name: "aviationstack",
  async getFlight(flightNumber, date, opts) {
    if (!config.aviationstackKey) return null;
    await spend("aviationstack", opts?.purpose ?? "public");
    const base = process.env.AVIATIONSTACK_BASE || "https://api.aviationstack.com/v1";
    const url = `${base}/flights?access_key=${config.aviationstackKey}&flight_iata=${encodeURIComponent(flightNumber)}`;
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    const json = (await res.json().catch(() => ({}))) as { data?: AvsRow[]; error?: { code?: string; message?: string } };
    if (json.error) throw new Error(`AviationStack ${json.error.code ?? res.status}`);
    if (!res.ok) throw new Error(`AviationStack ${res.status}`);
    const depOf = (r: AvsRow) => avsTime(r.departure?.scheduled, r.departure?.timezone);
    const row = json.data?.find((r) => {
      const d = depOf(r);
      return d && utcDate(d) === date;
    });
    const scheduled = row && depOf(row);
    if (!row?.departure || !scheduled) return null;
    const actual = avsTime(row.departure.actual, row.departure.timezone);
    const estimated = avsTime(row.departure.estimated, row.departure.timezone);
    const ref = actual ?? estimated;
    const delay = Math.max(0, row.departure.delay ?? (ref ? minutesBetween(ref, scheduled) : 0));
    const cancelled = row.flight_status === "cancelled";
    return {
      flightKey: makeFlightKey(flightNumber, date),
      flightNumber,
      date,
      origin: row.departure.iata ?? "",
      destination: row.arrival?.iata ?? "",
      scheduledDep: scheduled,
      delayMinutes: delay,
      status: classify({
        cancelled,
        departed: !!actual || row.flight_status === "active" || row.flight_status === "landed",
        delayMinutes: delay,
      }),
      cancelledAt: cancelled ? new Date() : null,
      source: "aviationstack",
      isDemo: false,
    };
  },
};

const byName: Record<string, FlightSource> = {
  airlabs: airlabsSource,
  aviationstack: aviationstackSource,
};

export function primarySource(): FlightSource | null {
  return byName[config.flightPrimary] ?? null;
}
export function backupSource(): FlightSource | null {
  return byName[config.flightBackup] ?? null;
}

export function flightApiConfigured() {
  return !!(config.airlabsKey || config.aviationstackKey);
}

async function readCache(flightKey: string, maxAgeMs: number): Promise<FlightInfo | null> {
  const c = await db.flightCache.findUnique({ where: { flightKey } });
  if (!c || Date.now() - c.fetchedAt.getTime() > maxAgeMs) return null;
  return {
    flightKey: c.flightKey,
    flightNumber: c.flightNumber,
    date: c.date,
    origin: c.origin,
    destination: c.destination,
    scheduledDep: c.scheduledDep,
    delayMinutes: c.delayMinutes,
    status: c.status as FlightStatus,
    cancelledAt: null,
    source: `${c.source} (cache)`,
    isDemo: c.isDemo,
    mirrorOf: c.mirrorOf,
  };
}

export async function writeCache(f: FlightInfo) {
  const data = {
    flightNumber: f.flightNumber,
    date: f.date,
    origin: f.origin,
    destination: f.destination,
    scheduledDep: f.scheduledDep,
    status: f.status,
    delayMinutes: f.delayMinutes,
    source: f.source,
    isDemo: f.isDemo,
    mirrorOf: f.mirrorOf ?? null,
    fetchedAt: new Date(),
  };
  await db.flightCache.upsert({ where: { flightKey: f.flightKey }, update: data, create: { flightKey: f.flightKey, ...data } });
}

export const SEARCH_CACHE_MS = 30 * 60_000;
const MISS_CACHE_MS = 30 * 60_000;
const missKey = (flightKey: string) => `flight-miss:${flightKey}`;

// "Tidak ditemukan" juga di-cache, supaya nomor yang salah ketik tidak memanggil API berulang kali.
async function recentlyMissed(flightKey: string) {
  const row = await db.apiCache.findUnique({ where: { key: missKey(flightKey) } });
  return !!row && Date.now() - row.fetchedAt.getTime() < MISS_CACHE_MS;
}
async function rememberMiss(flightKey: string) {
  await db.apiCache.upsert({
    where: { key: missKey(flightKey) },
    update: { value: true, fetchedAt: new Date() },
    create: { key: missKey(flightKey), value: true, fetchedAt: new Date() },
  });
}

// Cari penerbangan untuk pengguna. Urutan: penerbangan uji (tanpa API) → cache DB → sumber utama saja.
// Sumber cadangan (kuotanya sangat kecil) hanya dipakai keeper untuk mengonfirmasi kejadian yang menentukan uang.
// Satu pembelian (cari, verifikasi tiket, quote) memakai satu hasil yang sama dari cache.
// QuotaExceeded diteruskan ke pemanggil supaya pengguna tahu sebabnya (bukan "tidak ditemukan").
export async function findFlight(
  flightNumber: string,
  date: string,
  dateKind: DateKind = "utc",
  maxAgeMs = SEARCH_CACHE_MS,
): Promise<FlightInfo | null> {
  if (config.demoMode && isDemoFlightNumber(flightNumber)) {
    const demo = await demoSource.getFlight(flightNumber, date, { dateKind });
    if (demo) await writeCache(demo); // dipakai halaman polis untuk rute; tidak ada panggilan API
    return demo;
  }
  // Cache disimpan per flight_key (tanggal UTC). Tanggal setempat bisa jatuh di UTC sehari sebelum/sesudah.
  for (const d of dateKind === "local" ? [date, shiftDate(date, -1), shiftDate(date, 1)] : [date]) {
    const cached = await readCache(makeFlightKey(flightNumber, d), maxAgeMs);
    if (cached && onDate(cached.scheduledDep, cached.origin, date, dateKind)) return cached;
  }
  const missId = `${makeFlightKey(flightNumber, date)}:${dateKind}`;
  if (await recentlyMissed(missId)) return null;
  const src = primarySource();
  if (!src) return null;
  try {
    const f = await src.getFlight(flightNumber, date, { purpose: "public", dateKind });
    if (f) {
      await writeCache(f);
      return f;
    }
    await rememberMiss(missId);
  } catch (e) {
    if (e instanceof QuotaExceeded) throw e;
    console.warn(`[flights] ${src.name} gagal:`, (e as Error).message);
  }
  return null;
}
