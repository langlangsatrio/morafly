// Cek kedua sumber penerbangan dengan respons ASLI, lewat kode yang sama dengan keeper.
// Kuota sangat terbatas: sekali jalan = paling banyak 2 panggilan AirLabs + 1 panggilan AviationStack.
// Jangan dijalankan berulang atau terjadwal.
//
//   AIRPORT=LAX npm run check:sources   → ambil keberangkatan bandara itu, pilih satu, cek di kedua sumber
//   AIRPORT=LAX LIST_ONLY=1 RAW_OUT=/path/di/luar/repo.json npm run check:sources   → hanya simpan daftar (1 AirLabs)
//   FLIGHT=GA402 DATE=2026-12-20 npm run check:sources   → langsung satu penerbangan (1 AirLabs + 1 AviationStack)
//
//   ONLY=aviationstack FLIGHT=… DATE=… npm run check:sources   → hanya AviationStack (1 panggilan)
// AviationStack dihitung dari cadangan keeper (jatah publiknya 0); batas hariannya tetap berlaku.
// Yang dicetak hanya field penerbangan, tidak pernah URL atau kunci API.
import { writeFileSync } from "node:fs";
import { airlabsSource, aviationstackSource } from "../src/lib/flights/providers";
import { config } from "../src/lib/config";
import { db } from "../src/lib/db";
import { localDateAt } from "../src/lib/airports";
import { spend } from "../src/lib/quota";
import type { FlightInfo } from "../src/lib/flights/types";

type Row = Record<string, unknown>;
const raw: { host: string; status: number; body: unknown }[] = [];
const realFetch = globalThis.fetch;
// Simpan salinan jawaban asli supaya bisa dibandingkan dengan hasil parser. URL tidak disimpan (berisi kunci).
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const res = await realFetch(input, init);
  const host = new URL(String(input instanceof Request ? input.url : input)).host;
  raw.push({ host, status: res.status, body: await res.clone().json().catch(() => null) });
  return res;
}) as typeof fetch;

const pick = (o: Row | undefined, keys: string[]) => Object.fromEntries(keys.filter((k) => o && o[k] !== undefined).map((k) => [k, o![k]]));
const show = (f: FlightInfo | null) =>
  f && { flightKey: f.flightKey, origin: f.origin, destination: f.destination, scheduledDep: f.scheduledDep.toISOString(), delayMinutes: f.delayMinutes, status: f.status };
const AIRLABS_FIELDS = ["flight_iata", "cs_flight_iata", "cs_airline_iata", "dep_iata", "arr_iata", "dep_time", "dep_time_utc", "dep_estimated_utc", "dep_actual_utc", "dep_delayed", "delayed", "status"];

async function main() {
  let flight = process.env.FLIGHT;
  let date = process.env.DATE;

  if (!flight) {
    const airport = process.env.AIRPORT ?? "CGK";
    await spend("airlabs", "public");
    const res = await fetch(`https://airlabs.co/api/v9/schedules?dep_iata=${airport}&api_key=${config.airlabsKey}`, { signal: AbortSignal.timeout(15_000) });
    const json = (await res.json()) as { response?: Row[]; error?: { code?: string; message?: string } };
    if (json.error) throw new Error(`AirLabs ${json.error.code ?? ""} ${json.error.message ?? ""}`);
    const rows = json.response ?? [];
    // Simpan jawaban mentah (RAW_OUT=berkas di luar repo) supaya bisa diperiksa tanpa memanggil lagi.
    if (process.env.RAW_OUT) writeFileSync(process.env.RAW_OUT, JSON.stringify(json));
    console.log("field baris pertama:", Object.keys(rows[0] ?? {}).join(","));
    if (process.env.LIST_ONLY) return;
    const now = Date.now();
    const depMs = (r: Row) => Date.parse(`${String(r.dep_time_utc).replace(" ", "T")}Z`);
    const soon = rows.filter((r) => r.flight_iata && r.dep_time_utc && depMs(r) > now + 20 * 60_000 && depMs(r) < now + 5 * 3600_000);
    const shared = soon.filter((r) => r.cs_flight_iata);
    // Utamakan penerbangan yang tanggal setempatnya beda dari tanggal UTC: itu kasus yang rawan salah cocok.
    const own = soon.filter((r) => !r.cs_flight_iata && r.status !== "cancelled");
    const crossing = own.filter((r) => localDateAt(airport, new Date(depMs(r))) !== String(r.dep_time_utc).slice(0, 10));
    const chosen = (crossing.length ? crossing : own).sort((a, b) => depMs(a) - depMs(b))[0];
    console.log(`AirLabs /schedules dep_iata=${airport}: ${rows.length} baris, ${soon.length} berangkat dalam 5 jam, ${shared.length} di antaranya codeshare`);
    console.log("contoh codeshare:", JSON.stringify(shared.slice(0, 3).map((r) => pick(r, AIRLABS_FIELDS))));
    if (!chosen) throw new Error("Tidak ada keberangkatan yang cocok untuk dicek.");
    console.log("dipilih:", JSON.stringify(pick(chosen, AIRLABS_FIELDS)), crossing.length ? "(tanggal setempat ≠ tanggal UTC)" : "");
    flight = String(chosen.flight_iata);
    date = String(chosen.dep_time_utc).slice(0, 10);
  }
  if (!date) throw new Error("Isi DATE (tanggal UTC keberangkatan) kalau memakai FLIGHT.");

  console.log(`\n== ${flight} ${date} (tanggal UTC) ==`);
  let a: FlightInfo | null = null;
  let b: FlightInfo | null = null;
  try {
    if (process.env.ONLY === "aviationstack") throw new Error("dilewati (ONLY=aviationstack)");
    a = await airlabsSource.getFlight(flight, date, { live: true, purpose: "public" });
    const body = raw.at(-1)?.body as { response?: Row[] } | null;
    console.log("AirLabs mentah :", JSON.stringify((body?.response ?? []).map((r) => pick(r, AIRLABS_FIELDS))));
    console.log("AirLabs parser :", JSON.stringify(show(a)));
  } catch (e) {
    console.log("AirLabs GAGAL  :", (e as Error).message);
  }
  try {
    b = await aviationstackSource.getFlight(flight, date, { live: true, purpose: "keeper" });
    const last = raw.at(-1);
    const body = last?.body as { data?: Row[]; error?: Row } | null;
    console.log(`AviationStack HTTP ${last?.status}, ${body?.data?.length ?? 0} baris`);
    console.log(
      "AviationStack mentah:",
      JSON.stringify(
        (body?.data ?? []).map((r) => ({
          ...pick(r, ["flight_date", "flight_status"]),
          departure: pick(r.departure as Row, ["iata", "timezone", "scheduled", "estimated", "actual", "delay"]),
          arrival: pick(r.arrival as Row, ["iata"]),
          flight: pick(r.flight as Row, ["iata", "codeshared"]),
        })),
      ),
    );
    console.log("AviationStack parser:", JSON.stringify(show(b)));
  } catch (e) {
    const body = raw.at(-1)?.body as { error?: Row } | null;
    console.log("AviationStack GAGAL:", (e as Error).message, JSON.stringify(body?.error ?? null));
  }

  if (a && b) {
    const gap = Math.round((b.scheduledDep.getTime() - a.scheduledDep.getTime()) / 60_000);
    console.log(`\nJadwal: selisih ${gap} menit antara dua sumber. Delay ${a.delayMinutes} vs ${b.delayMinutes} menit, status ${a.status} vs ${b.status}.`);
  } else {
    console.log(`\nTidak bisa dibandingkan: AirLabs ${a ? "ada" : "kosong"}, AviationStack ${b ? "ada" : "kosong"}.`);
  }
  const u = await db.apiUsage.findMany({ where: { day: new Date().toISOString().slice(0, 10), provider: { in: ["airlabs", "aviationstack"] } } });
  console.log("pemakaian hari ini:", u.map((x) => `${x.provider}=${x.count}`).join(", "));
}

main()
  .catch((e) => console.log("Berhenti:", (e as Error).message))
  .finally(() => process.exit(0));
