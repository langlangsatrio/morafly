import { airportTimeZone } from "../airports";

// Parser e-tiket Traveloka (email "Your <airline> E-ticket").
//
// Email Traveloka tidak mencetak nomor penerbangan sebagai teks: di badan email dan di PDF lampiran, nomor itu
// berupa gambar. Yang ada sebagai teks (dan tercakup tanda tangan DKIM) adalah maskapai, bandara asal dan tujuan
// (kode IATA), tanggal, jam berangkat setempat, kode booking maskapai, dan daftar penumpang. Jadi tiket dicocokkan
// dengan penerbangan yang dipilih lewat rute + tanggal + jam berangkat setempat, bukan lewat nomor penerbangan.
//
// Kalau susunan email tidak dikenali, hasilnya null dan tiket ditolak. Tidak ada tebakan.

export type TravelokaLeg = {
  bookingCode: string;
  origin: string; // IATA
  destination: string; // IATA
  date: string; // YYYY-MM-DD, waktu setempat di bandara asal
  depTime: string; // HH:MM, waktu setempat di bandara asal
  context: string; // teks di sekitar leg ini (nama maskapai ada di sini), huruf kecil
};

export type TravelokaTicket = { legs: TravelokaLeg[]; passengers: string[] };

const BLOCK = /<(?:\/?(?:td|tr|th|table|tbody|thead|div|p|li|ol|ul|h[1-6])\b[^>]*|br\s*\/?)>/gi;

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

// Tag blok jadi ganti baris; baris baru di sumber HTML hanya spasi. Jadi satu sel tabel = satu baris,
// apa pun cara HTML-nya diformat.
export function htmlToLines(html: string): string[] {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/\s+/g, " ")
    .replace(BLOCK, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m)
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const PNR_LABEL = /^Airline Booking Code(?:\s*\(PNR\))?\s*:?\s*([A-Z0-9]{5,8})?$/;
const PNR = /^[A-Z0-9]{5,8}$/;
const DATE_LINE = /^(sun|mon|tue|wed|thu|fri|sat)[a-z]*,\s+(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})$/i;
const TIME_LINE = /^(\d{2}):(\d{2})(?:\s+(sun|mon|tue|wed|thu|fri|sat)[a-z]*)?$/i;
const DAY_LINE = /^(sun|mon|tue|wed|thu|fri|sat)[a-z]*$/i;
const AIRPORT_LINE = /\(([A-Z]{3})\)$/;
const PASSENGER_LABEL = /^Passenger(?:\(s\)|s)?\s*:?$/i;
const PASSENGER =
  /^(?:\d+\s*\.\s*)?(?:(?:Mr|Mrs|Ms|Miss|Mstr)\.?\s+)?([A-Za-z][A-Za-z .'\/-]{1,60}?)\s*\((?:Adult|Child|Infant)\)/i;

const iso = (d: Date) => d.toISOString().slice(0, 10);

export function parseTraveloka(html: string): TravelokaTicket | null {
  const lines = htmlToLines(html);
  const legs: TravelokaLeg[] = [];
  const passengers: string[] = [];

  let pnr: string | null = null;
  let headerDate: Date | null = null; // tanggal di kepala blok penerbangan (UTC tengah malam, hanya untuk hitung hari)
  let time: { hhmm: string; day: string | null; age: number } | null = null;
  let dep: { iata: string; date: string; depTime: string } | null = null;
  let context: string[] = [];
  let inPassengers = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const label = PNR_LABEL.exec(line);
    if (label) {
      const next = lines[i + 1] ?? "";
      pnr = label[1] ?? (PNR.test(next) ? next : null);
      dep = null;
      time = null;
      inPassengers = false;
      continue;
    }

    const d = DATE_LINE.exec(line);
    if (d) {
      const month = MONTHS.indexOf(d[3].toLowerCase());
      const date = month < 0 ? null : new Date(Date.UTC(Number(d[4]), month, Number(d[2])));
      // Nama hari harus cocok dengan tanggalnya; kalau tidak, susunannya bukan yang kita kenal.
      headerDate = date && DAYS[date.getUTCDay()] === d[1].slice(0, 3).toLowerCase() ? date : null;
      dep = null;
      time = null;
      inPassengers = false;
      continue;
    }

    if (PASSENGER_LABEL.test(line)) {
      inPassengers = true;
      continue;
    }
    if (inPassengers) {
      const p = PASSENGER.exec(line);
      if (p) {
        const name = p[1].trim();
        if (!passengers.includes(name)) passengers.push(name);
      }
      continue;
    }

    const t = TIME_LINE.exec(line);
    if (t) {
      time = { hhmm: `${t[1]}:${t[2]}`, day: t[3]?.toLowerCase() ?? null, age: 0 };
      continue;
    }
    if (time && !time.day && DAY_LINE.test(line)) {
      time.day = line.slice(0, 3).toLowerCase();
      continue;
    }

    const airport = AIRPORT_LINE.exec(line);
    if (airport && time && time.age <= 1 && headerDate && pnr) {
      // Leg sambungan bisa berangkat di hari lain dari kepala blok: geser maju ke nama hari yang tercetak di samping jam.
      const shift = time.day ? (DAYS.indexOf(time.day) - headerDate.getUTCDay() + 7) % 7 : 0;
      const date = iso(new Date(headerDate.getTime() + shift * 86_400_000));
      if (!dep) {
        dep = { iata: airport[1], date, depTime: time.hhmm };
      } else {
        legs.push({
          bookingCode: pnr,
          origin: dep.iata,
          destination: airport[1],
          date: dep.date,
          depTime: dep.depTime,
          context: context.join(" ").toLowerCase(),
        });
        dep = null;
        context = [];
      }
      time = null;
      continue;
    }

    if (time) time.age++;
    if (!dep) context.push(line);
    if (context.length > 12) context.shift();
  }

  return legs.length && passengers.length ? { legs, passengers } : null;
}

// Menit sejak epoch untuk "jam dinding" setempat, supaya selisih dua waktu setempat bisa dihitung
// tanpa peduli pergantian tanggal.
function wallClockMinutes(date: string, hhmm: string) {
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  return Date.UTC(y, m - 1, d, h, mi) / 60_000;
}

export function localWallClock(iata: string, when: Date): { date: string; hhmm: string } | null {
  const tz = airportTimeZone(iata);
  if (!tz) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(when);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hhmm: `${get("hour")}:${get("minute")}` };
}

// Jadwal di tiket bisa bergeser sedikit dari jadwal sumber data penerbangan (maskapai mengubah jadwal
// setelah tiket terbit). Lebih dari ini dianggap penerbangan lain.
export const DEP_TOLERANCE_MIN = 20;

export function matchLeg(
  ticket: TravelokaTicket,
  flight: { origin: string; destination: string; scheduledDep: Date },
): TravelokaLeg | null {
  const local = localWallClock(flight.origin, flight.scheduledDep);
  if (!local) return null;
  const want = wallClockMinutes(local.date, local.hhmm);
  return (
    ticket.legs.find(
      (l) =>
        l.origin === flight.origin &&
        l.destination === flight.destination &&
        Math.abs(wallClockMinutes(l.date, l.depTime) - want) <= DEP_TOLERANCE_MIN,
    ) ?? null
  );
}

// Nama maskapai seperti tercetak di e-tiket, per kode IATA. Dipakai sebagai pengaman tambahan: kalau kodenya
// dikenal, nama itu harus muncul di blok leg yang cocok. Kode yang tidak ada di sini tidak dicek.
const AIRLINES: Record<string, string[]> = {
  QG: ["citilink"],
  GA: ["garuda"],
  JT: ["lion"],
  ID: ["batik"],
  OD: ["batik"],
  IU: ["super air jet"],
  IW: ["wings"],
  IP: ["pelita"],
  SJ: ["sriwijaya"],
  IN: ["nam air"],
  "8B": ["transnusa"],
  QZ: ["airasia"],
  AK: ["airasia"],
  D7: ["airasia"],
  FD: ["airasia"],
  Z2: ["airasia"],
  XJ: ["airasia"],
  SQ: ["singapore airlines"],
  TR: ["scoot"],
  MH: ["malaysia airlines"],
  CA: ["air china"],
  CX: ["cathay"],
  JL: ["japan airlines"],
  NH: ["ana", "all nippon"],
  TG: ["thai"],
  VN: ["vietnam airlines"],
  VJ: ["vietjet"],
  PR: ["philippine"],
  "5J": ["cebu"],
  KE: ["korean air"],
  OZ: ["asiana"],
  CZ: ["china southern"],
  MU: ["china eastern"],
  EK: ["emirates"],
  QR: ["qatar"],
  EY: ["etihad"],
  TK: ["turkish"],
  SV: ["saudia"],
  QF: ["qantas"],
  JQ: ["jetstar"],
  BA: ["british airways"],
  KL: ["klm"],
};

// true = cocok atau tidak bisa dicek; false = kode dikenal dan nama maskapainya tidak ada di blok leg.
export function airlineMatches(leg: TravelokaLeg, flightNumber: string) {
  const names = AIRLINES[flightNumber.slice(0, 2).toUpperCase()];
  return !names || names.some((n) => leg.context.includes(n));
}

// Bagian ticket_hash yang menggantikan flight_key: leg-nya sendiri, bukan nomor penerbangan yang dipilih pembeli.
// Dengan begitu satu penumpang di satu leg hanya bisa punya satu polis, walaupun ada dua penerbangan
// berjadwal mirip di rute yang sama.
export const legKey = (l: TravelokaLeg) => `traveloka:${l.origin}-${l.destination}:${l.date}T${l.depTime}`;
