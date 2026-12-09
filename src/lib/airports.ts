// Zona waktu bandara (IANA). E-tiket maskapai mencetak tanggal berangkat waktu setempat, sedangkan
// flight_key memakai tanggal UTC. Penerbangan pagi WIB (sebelum 07:00) jatuh di tanggal UTC sebelumnya.
// Bandara di luar daftar: hanya tanggal UTC yang dicocokkan.
const TZ: Record<string, string> = {
  // WIB
  CGK: "Asia/Jakarta", HLP: "Asia/Jakarta", SUB: "Asia/Jakarta", KNO: "Asia/Jakarta", YIA: "Asia/Jakarta",
  JOG: "Asia/Jakarta", SRG: "Asia/Jakarta", BDO: "Asia/Jakarta", PLM: "Asia/Jakarta", PKU: "Asia/Jakarta",
  BTH: "Asia/Jakarta", BTJ: "Asia/Jakarta", PDG: "Asia/Jakarta", PNK: "Asia/Pontianak", SOC: "Asia/Jakarta",
  TKG: "Asia/Jakarta",
  // WITA
  DPS: "Asia/Makassar", UPG: "Asia/Makassar", BPN: "Asia/Makassar", LOP: "Asia/Makassar", MDC: "Asia/Makassar",
  BDJ: "Asia/Makassar", KOE: "Asia/Makassar", LBJ: "Asia/Makassar",
  // WIT
  DJJ: "Asia/Jayapura", AMQ: "Asia/Jayapura",
  // Regional dan internasional
  SIN: "Asia/Singapore", KUL: "Asia/Kuala_Lumpur", BKK: "Asia/Bangkok", DMK: "Asia/Bangkok",
  HKG: "Asia/Hong_Kong", NRT: "Asia/Tokyo", HND: "Asia/Tokyo", ICN: "Asia/Seoul", MNL: "Asia/Manila",
  SGN: "Asia/Ho_Chi_Minh", HAN: "Asia/Ho_Chi_Minh", TPE: "Asia/Taipei", PEK: "Asia/Shanghai", PVG: "Asia/Shanghai",
  DEL: "Asia/Kolkata", BOM: "Asia/Kolkata", SYD: "Australia/Sydney", MEL: "Australia/Melbourne", PER: "Australia/Perth",
  DXB: "Asia/Dubai", DOH: "Asia/Qatar", JED: "Asia/Riyadh", MED: "Asia/Riyadh", IST: "Europe/Istanbul",
  LHR: "Europe/London", AMS: "Europe/Amsterdam", CDG: "Europe/Paris", JFK: "America/New_York",
  LAX: "America/Los_Angeles", SFO: "America/Los_Angeles",
};

export function airportTimeZone(iata: string): string | null {
  return TZ[iata.toUpperCase()] ?? null;
}

// Tanggal (YYYY-MM-DD) waktu setempat di bandara, atau null kalau zona waktunya tidak diketahui.
export function localDateAt(iata: string, when: Date): string | null {
  const tz = airportTimeZone(iata);
  if (!tz) return null;
  // en-CA memformat tanggal sebagai YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(when);
}
