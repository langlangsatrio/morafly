import { createHash } from "node:crypto";

// Parser umum e-tiket. Hanya membaca isi email (body) yang seluruhnya tercakup tanda tangan DKIM.

const MONTHS: Record<string, string[]> = {
  "01": ["jan", "january", "januari"],
  "02": ["feb", "february", "februari"],
  "03": ["mar", "march", "maret"],
  "04": ["apr", "april"],
  "05": ["may", "mei"],
  "06": ["jun", "june", "juni"],
  "07": ["jul", "july", "juli"],
  "08": ["aug", "august", "agu", "agt", "agustus"],
  "09": ["sep", "sept", "september"],
  "10": ["oct", "october", "okt", "oktober"],
  "11": ["nov", "november", "nopember"],
  "12": ["dec", "december", "des", "desember"],
};

function dateVariants(iso: string): RegExp[] {
  const [y, m, d] = iso.split("-");
  const dn = String(Number(d));
  const names = MONTHS[m].join("|");
  return [
    new RegExp(`\\b${y}-${m}-${d}\\b`),
    new RegExp(`\\b0?${dn}[/.-]${m}[/.-]${y}\\b`),
    new RegExp(`\\b0?${dn}\\s+(?:${names})\\.?\\s+${y}\\b`, "i"),
    new RegExp(`\\b(?:${names})\\.?\\s+0?${dn},?\\s+${y}\\b`, "i"),
  ];
}

function flightPattern(flightNumber: string, flags = "i") {
  const airline = flightNumber.slice(0, 2);
  const num = flightNumber.slice(2);
  return new RegExp(`\\b${airline}\\s?-?0*${num}\\b`, flags);
}

export function mentionsFlight(text: string, flightNumber: string) {
  return flightPattern(flightNumber).test(text);
}

export function mentionsDate(text: string, iso: string) {
  return dateVariants(iso).some((re) => re.test(text));
}

// Tanggal harus muncul di dekat nomor penerbangan (satu blok rencana perjalanan), bukan di mana saja.
// Tanpa ini, tanggal pemesanan atau tanggal terbit email ikut cocok, sehingga satu e-tiket bisa dipakai
// untuk nomor penerbangan yang sama di hari lain.
export const FLIGHT_DATE_WINDOW = 400;
export function mentionsFlightOnDate(text: string, flightNumber: string, isoDates: string[], window = FLIGHT_DATE_WINDOW) {
  const re = flightPattern(flightNumber, "gi");
  for (const m of text.matchAll(re)) {
    const start = Math.max(0, (m.index ?? 0) - window);
    const near = text.slice(start, (m.index ?? 0) + m[0].length + window);
    if (isoDates.some((d) => mentionsDate(near, d))) return true;
  }
  return false;
}

// Label dicari tanpa membedakan huruf besar/kecil, tapi kodenya harus huruf besar/angka seperti yang dicetak penerbit:
// kalau tidak, kata biasa 6 huruf setelah "PNR" ikut tertangkap sebagai kode. Bentuk "Booking Code (PNR)" dengan
// kode di baris berikutnya juga dikenali.
const BOOKING_LABEL = /(?:kode\s*booking|kode\s*pemesanan|booking\s*(?:code|reference|ref\.?)|PNR|record\s*locator)\)?\s*[:#]?\s*/gi;

export function findBookingCode(text: string): string | null {
  for (const m of text.matchAll(BOOKING_LABEL)) {
    const code = text.slice(m.index + m[0].length).match(/^([A-Z0-9]{6})\b/);
    if (code) return code[1];
  }
  return null;
}

export function findPassengerName(text: string): string | null {
  const m = text.match(
    /(?:nama\s*penumpang|passenger(?:\s*name)?|penumpang)\s*[:]\s*([A-Za-z][A-Za-z ,.'\/-]{2,60})/i,
  );
  return m ? m[1].split(/\r?\n/)[0].trim() : null;
}

const TITLES = new Set(["MR", "MRS", "MS", "MSTR", "MISS", "DR", "TUAN", "NYONYA", "NONA", "TN", "NY", "NN"]);

// "SANTOSO/BUDI MR" dan "Budi Santoso" menjadi bentuk yang sama.
export function normalizeName(raw: string) {
  return raw
    .toUpperCase()
    .replace(/[^A-Z]+/g, " ")
    .split(" ")
    .filter((w) => w && !TITLES.has(w))
    .sort()
    .join(" ");
}

// ticket_hash = sha256(kode booking + nama dinormalisasi + flight_key). Jadi seed akun Policy.
export function ticketHash(bookingCode: string, normalizedName: string, flightKey: string) {
  return createHash("sha256").update(`${bookingCode}|${normalizedName}|${flightKey}`).digest("hex");
}
