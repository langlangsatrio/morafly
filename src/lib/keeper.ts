import { recordActivitySafe } from "./activity";
import { rules } from "./config";
import { db } from "./db";
import { parseFlightKey } from "./flightKey";
import { backupSource, demoSource, isDemoFlightNumber, primarySource } from "./flights/providers";
import type { FlightInfo, FlightQueryOpts, FlightStatus } from "./flights/types";
import { ledger, type FlightView } from "./ledger";
import { QuotaExceeded } from "./quota";

// Satu putaran keeper. API penerbangan sangat terbatas, jadi:
// - penerbangan uji (ZZ) tidak memanggil API sama sekali
// - penerbangan asli hanya dicek dalam jendela -2 jam s/d +6 jam dari jadwal, paling sering tiap
//   KEEPER_FLIGHT_INTERVAL_MIN (bawaan 15 menit) per penerbangan; di luar jendela hanya settle (tanpa API)
// - hanya sumber utama yang dipanggil rutin; sumber cadangan dipanggil SEKALI untuk mengonfirmasi
//   kejadian yang menentukan uang (telat >= 60 menit, batal, berangkat)
// - tanpa konfirmasi cadangan, perubahan baru ditulis kalau sumber utama sama di dua cek berturut-turut
// - kalau dua sumber beda jauh: tandai untuk dicek manual, jangan cairkan
// - pembatalan yang sudah dikonfirmasi dicairkan penuh, juga kalau cek pertama keeper sudah melihatnya batal
//   (pembatalan yang diumumkan lebih dari 2 jam sebelum berangkat). Polis tidak dijual untuk penerbangan yang
//   datanya sudah batal saat dibeli (eligibility di offer.ts), jadi batal yang terlihat di sini terjadi sesudahnya.
//   Status void (premi bersih kembali) hanya dari cek manual admin.
// - penarikan LP dieksekusi di akhir putaran, dan ditahan selama ada kejadian yang belum selesai
// - sumber utama gagal atau tidak menemukan penerbangan: jeda yang sama tetap berlaku (cek gagal juga dicatat),
//   dan setelah MAX_MISSES kali berturut-turut → cek manual, bukan ditanya terus sampai kuota habis
// - selama penerbangan menunggu cek manual, keeper tidak memanggil API dan tidak menulis status (admin yang memutuskan)
// - penerbangan yang lewat jendela tanpa status final → cek manual (bukan dibiarkan kedaluwarsa jadi refund)
// - semua panggilan keeper memakai cadangan kuota keeper (lihat quota.ts)

type Obs = { delayMinutes: number; status: FlightStatus };
type SourcedObs = Obs & { source: string };
export type TickLog = { flightKey: string; action: string; detail?: string }[];

const intervalMs = () => Math.max(5, Number(process.env.KEEPER_FLIGHT_INTERVAL_MIN ?? 15)) * 60_000;
// Berapa kali berturut-turut sumber utama boleh gagal/tidak menemukan penerbangan sebelum dicek manual.
const MAX_MISSES = 3;

function inWindow(f: FlightView, now: number) {
  const dep = new Date(f.scheduledDep).getTime();
  return now >= dep - rules.keeperWindowBeforeMin * 60_000 && now <= dep + rules.keeperWindowAfterMin * 60_000;
}

// "quota" = kuota harian habis (bukan salah penerbangannya): jangan dihitung sebagai gagal.
async function observe(
  src: { name: string; getFlight: (fn: string, d: string, o?: FlightQueryOpts) => Promise<FlightInfo | null> } | null,
  fn: string,
  date: string,
): Promise<SourcedObs | null | "quota"> {
  if (!src) return null;
  try {
    const f = await src.getFlight(fn, date, { live: true, purpose: "keeper" });
    return f ? ({ source: src.name, delayMinutes: f.delayMinutes, status: f.status } as SourcedObs) : null;
  } catch (e) {
    if (e instanceof QuotaExceeded) return "quota";
    console.warn(`[keeper] ${src.name}:`, (e as Error).message);
    return null;
  }
}

// Cek terakhir ke sumber utama per penerbangan, termasuk yang gagal. Tanpa ini, penerbangan yang tidak
// ditemukan ditanya lagi tiap putaran (tiap 2 menit) dan menghabiskan kuota keeper untuk semua penerbangan lain.
const checkKey = (flightKey: string) => `keeper-check:${flightKey}`;
type Check = { misses: number; blind: boolean };
async function lastCheck(flightKey: string) {
  const row = await db.apiCache.findUnique({ where: { key: checkKey(flightKey) } });
  if (!row) return null;
  const v = row.value as Partial<Check>;
  return { at: row.fetchedAt.getTime(), misses: Number(v.misses ?? 0), blind: !!v.blind };
}
async function saveCheck(flightKey: string, value: Check) {
  const data = { value, fetchedAt: new Date() };
  await db.apiCache.upsert({ where: { key: checkKey(flightKey) }, create: { key: checkKey(flightKey), ...data }, update: data });
}

const openReview = (flightKey: string) => db.flightReview.findFirst({ where: { flightKey, resolved: false } });

const close = (a: Obs, b: Obs, tol: number) => a.status === b.status && Math.abs(a.delayMinutes - b.delayMinutes) <= tol;

async function record(flightKey: string, o: SourcedObs) {
  await db.flightObservation.create({ data: { flightKey, source: o.source, delayMinutes: o.delayMinutes, status: o.status } });
}

// Satu catatan cek manual per penerbangan selama belum diselesaikan.
async function flagReview(flightKey: string, note: string, log: TickLog) {
  if (!(await openReview(flightKey))) await db.flightReview.create({ data: { flightKey, note } });
  log.push({ flightKey, action: "review", detail: note });
}

export async function keeperTick(): Promise<TickLog> {
  const log: TickLog = [];
  const flights = await ledger().activeFlights();
  let unresolved = false;
  for (const f of flights) if (await processFlight(f, log)) unresolved = true;
  await processWithdrawals(log, unresolved, flights.map((f) => f.flightKey));
  return log;
}

// Satu penerbangan saja (dipakai tombol "simulate" di halaman polis untuk penerbangan uji).
export async function keeperTickFlight(flightKey: string): Promise<TickLog> {
  const log: TickLog = [];
  const f = await ledger().getFlight(flightKey);
  if (f && !f.isFinal) await processFlight(f, log);
  else if (f) await settleAll(flightKey, log);
  return log;
}

// Kejadian yang menentukan uang tapi belum ditulis ke ledger (menunggu bacaan kedua atau konfirmasi).
function pendingDecisive(o: Obs, f: FlightView) {
  return (
    (o.delayMinutes >= rules.thresholdMinutes && !f.triggered) ||
    (o.status === "cancelled" && f.status !== "cancelled" && f.status !== "void") ||
    (o.status === "departed" && !f.isFinal)
  );
}

// Mengembalikan true kalau penerbangan ini masih punya risiko yang belum selesai (menunggu konfirmasi,
// sumber beda, atau gagal menulis/settle). Selama ada, penarikan LP ditahan.
async function processFlight(f: FlightView, log: TickLog): Promise<boolean> {
  const L = ledger();
  const parsed = parseFlightKey(f.flightKey);
  if (!parsed) return false;
  const demo = f.isDemo || isDemoFlightNumber(parsed.flightNumber);

  // Sudah final (mis. settle gagal di putaran sebelumnya karena RPC): cukup selesaikan polisnya, tanpa API.
  if (f.isFinal) return (await settleAll(f.flightKey, log)) > 0;

  let target: Obs | "wait" = "wait";
  let unresolved = false;
  if (demo) {
    // Penerbangan uji: satu sumber (diatur dari /admin), diperlakukan seperti data yang sudah disepakati.
    const d = await observe(demoSource, parsed.flightNumber, parsed.date);
    target = d && d !== "quota" ? d : "wait";
  } else {
    const now = Date.now();
    // Menunggu cek manual: admin yang memutuskan. Tanpa panggilan API dan tanpa update_flight, supaya keputusan
    // "jangan cairkan" bertahan walaupun sumber utama kemudian terlihat konsisten (mis. cadangan kehabisan kuota).
    // Settle tetap jalan: polis yang kedaluwarsa (7 hari) tetap di-refund.
    if (await openReview(f.flightKey)) {
      await settleAll(f.flightKey, log);
      return true;
    }
    // Di luar jendela: tidak ada panggilan API.
    if (!inWindow(f, now)) {
      const dep = new Date(f.scheduledDep).getTime();
      if (now > dep + rules.keeperWindowAfterMin * 60_000) {
        // Jendela lewat tanpa status final: bisa saja telat lama atau batal yang tidak terbaca. Jangan dibiarkan
        // kedaluwarsa jadi refund diam-diam; admin yang menetapkan hasilnya.
        const seen = await db.flightObservation.count({ where: { flightKey: f.flightKey } });
        const note = seen
          ? "The check window ended without a final status (departed or cancelled). Set its outcome manually."
          : "No flight data was collected for this flight. Set its outcome manually.";
        await flagReview(f.flightKey, note, log);
        await settleAll(f.flightKey, log);
        return true;
      }
      return (await settleAll(f.flightKey, log)) > 0;
    }
    const primary = primarySource();
    const last = primary
      ? await db.flightObservation.findFirst({ where: { flightKey: f.flightKey, source: primary.name }, orderBy: { createdAt: "desc" } })
      : null;
    const check = await lastCheck(f.flightKey);
    const lastAt = Math.max(last?.createdAt.getTime() ?? 0, check?.at ?? 0);
    if (now - lastAt < intervalMs()) {
      const failed = await settleAll(f.flightKey, log);
      // Cek terakhir gagal: keadaan penerbangan tidak diketahui, jadi penarikan LP ditahan.
      const pending = !!last && pendingDecisive({ delayMinutes: last.delayMinutes, status: last.status as FlightStatus }, f);
      return failed > 0 || !!check?.blind || pending;
    }
    const p = await observe(primary, parsed.flightNumber, parsed.date);
    if (p === null || p === "quota") {
      // Kuota habis bukan salah penerbangannya: tidak dihitung gagal, tapi jeda tetap berlaku.
      const misses = (check?.misses ?? 0) + (p === null ? 1 : 0);
      await saveCheck(f.flightKey, { misses, blind: true });
      if (misses >= MAX_MISSES) {
        await flagReview(f.flightKey, `${primary?.name ?? "The primary source"} returned no data for this flight ${misses} times in a row. Set its outcome manually.`, log);
      } else {
        const detail = p === "quota" ? "daily keeper budget used up" : `no data (${misses}/${MAX_MISSES})`;
        log.push({ flightKey: f.flightKey, action: "no_data", detail: `${primary?.name ?? "primary"}: ${detail}` });
      }
      await settleAll(f.flightKey, log);
      return true;
    }
    await saveCheck(f.flightKey, { misses: 0, blind: false });
    await record(f.flightKey, p);
    const prevSame = !!last && close(p, { delayMinutes: last.delayMinutes, status: last.status as FlightStatus }, 5);
    const decisive = (p.delayMinutes >= rules.thresholdMinutes && !f.triggered) || p.status === "cancelled" || p.status === "departed";

    if (decisive) {
      // Satu panggilan ke sumber cadangan untuk konfirmasi sebelum uang bergerak.
      const b = await observe(backupSource(), parsed.flightNumber, parsed.date);
      if (b && b !== "quota") {
        await record(f.flightKey, b);
        // Dua sumber mengukur keberangkatan sedikit berbeda (lepas gerbang vs lepas landas; pada respons asli
        // selisihnya 17 menit untuk penerbangan yang sama). Kalau keduanya sudah lewat ambang, hasilnya sama.
        const bothLate = p.delayMinutes >= rules.thresholdMinutes && b.delayMinutes >= rules.thresholdMinutes;
        if (bothLate || close(p, b, rules.disagreeMinutes)) {
          target = { delayMinutes: Math.min(p.delayMinutes, b.delayMinutes), status: p.status };
        } else {
          const note = `Sources disagree: ${p.source} ${p.status}/${p.delayMinutes}m vs ${b.source} ${b.status}/${b.delayMinutes}m`;
          await flagReview(f.flightKey, note, log);
          return true; // jangan cairkan
        }
      } else {
        target = prevSame ? p : "wait";
      }
    } else {
      target = prevSame ? p : "wait";
    }
    if (target === "wait" && pendingDecisive(p, f)) unresolved = true;

  }

  if (target !== "wait" && (target.status !== f.status || target.delayMinutes !== f.delayMinutes) && !f.isFinal) {
    try {
      const tx = await L.updateFlight({ flightKey: f.flightKey, delayMinutes: target.delayMinutes, status: target.status });
      log.push({ flightKey: f.flightKey, action: "update_flight", detail: `${target.status}, ${target.delayMinutes} min (${tx})` });
    } catch (e) {
      log.push({ flightKey: f.flightKey, action: "update_failed", detail: (e as Error).message });
      unresolved = true;
    }
  }
  const failed = await settleAll(f.flightKey, log);
  return unresolved || failed > 0;
}

// Mengembalikan jumlah polis yang gagal diselesaikan.
export async function settleAll(flightKey: string, log: TickLog) {
  const L = ledger();
  let failed = 0;
  for (const id of await L.activePolicyIds(flightKey)) {
    try {
      const r = await L.settlePolicy(id);
      if (r.tx && r.outcome !== "noop") await recordActivitySafe(r.tx);
      if (r.outcome !== "noop") log.push({ flightKey, action: `settle_${r.outcome}`, detail: `${id.slice(0, 8)}… ${r.amount / 1e6} USDC` });
    } catch (e) {
      failed++;
      log.push({ flightKey, action: "settle_failed", detail: (e as Error).message });
    }
  }
  return failed;
}

// Penarikan LP dieksekusi di sini, di akhir putaran keeper setelah semua penerbangan aktif diperbarui,
// bukan pada saat yang dipilih LP. Ditahan selama ada penerbangan dengan kejadian yang belum selesai
// (menunggu konfirmasi atau cek manual), supaya LP tidak keluar tepat sebelum kerugian yang sudah terlihat.
async function processWithdrawals(log: TickLog, unresolved: boolean, activeKeys: string[]) {
  const L = ledger();
  const now = Date.now();
  const due = (await L.pendingWithdrawals()).filter((w) => new Date(w.unlockAt).getTime() <= now);
  if (!due.length) return;
  const openReviews = activeKeys.length
    ? await db.flightReview.count({ where: { resolved: false, flightKey: { in: activeKeys } } })
    : 0;
  if (unresolved || openReviews > 0) {
    log.push({ flightKey: "lp", action: "withdrawals_held", detail: `${due.length} waiting: a covered flight is still being confirmed` });
    return;
  }
  for (const w of due) {
    try {
      const r = await L.keeperWithdraw(w.owner);
      await recordActivitySafe(r.tx);
      log.push({ flightKey: "lp", action: "withdraw_lp", detail: `${w.owner.slice(0, 6)}… ${r.amount / 1e6} USDC (${r.tx})` });
    } catch (e) {
      log.push({ flightKey: "lp", action: "withdraw_failed", detail: `${w.owner.slice(0, 6)}… ${(e as Error).message}` });
    }
  }
}
