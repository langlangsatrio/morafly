import { createHash } from "node:crypto";

// flight_key = nomor penerbangan + tanggal UTC, misalnya GA402-2026-12-20.

export function normalizeFlightNumber(raw: string) {
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = s.match(/^([A-Z0-9]{2})(\d{1,4}[A-Z]?)$/);
  if (!m) return null;
  return `${m[1]}${m[2].replace(/^0+(?=\d)/, "")}`;
}

export function isIsoDate(d: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
}

export function makeFlightKey(flightNumber: string, dateUtc: string) {
  return `${flightNumber}-${dateUtc}`;
}

export function parseFlightKey(key: string) {
  const m = key.match(/^([A-Z0-9]+)-(\d{4}-\d{2}-\d{2})$/);
  return m ? { flightNumber: m[1], date: m[2] } : null;
}

// Seed PDA maks 32 byte, jadi akun Flight memakai sha256(flight_key).
export function flightKeyHash(key: string): Buffer {
  return createHash("sha256").update(key).digest();
}

export function routeOf(origin: string, destination: string) {
  return `${origin.toUpperCase()}-${destination.toUpperCase()}`;
}
