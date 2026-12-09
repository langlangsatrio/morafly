import { randomBytes } from "node:crypto";
import { db } from "./db";
import { makeFlightKey } from "./flightKey";
import { DEMO_AIRLINE } from "./flights/providers";
import { makeDemoTicket } from "./ticket/demo";

// Penerbangan uji (kode ZZ) dan e-tiket demo bertanda tangan DKIM. Dipakai /admin dan jalur demo publik.

export type DemoWeather = "clear" | "moderate" | "bad" | "severe";

// `scheduledDep` + `mirrorOf`: penerbangan demo yang meniru penerbangan asli (rute dan jadwal asli, hasil disimulasikan).
// Nomor internalnya tetap ZZ: keeper tidak memanggil API, e-tiket demo tetap hanya berlaku untuk ZZ, dan
// flight_key tidak pernah sama dengan penerbangan asli (cover asli di nomor itu tidak ikut tersimulasi).
export async function createDemoFlight(o: {
  origin: string;
  destination: string;
  departInMinutes?: number;
  scheduledDep?: Date;
  weather?: DemoWeather | null;
  mirrorOf?: string | null;
}) {
  const dep = o.scheduledDep ? new Date(o.scheduledDep) : new Date(Date.now() + (o.departInMinutes ?? 180) * 60_000);
  dep.setUTCSeconds(0, 0);
  const date = dep.toISOString().slice(0, 10);
  let flightNumber = "";
  for (let i = 0; i < 20; i++) {
    flightNumber = `${DEMO_AIRLINE}${100 + Math.floor(Math.random() * 900)}`;
    if (!(await db.testFlight.findUnique({ where: { flightKey: makeFlightKey(flightNumber, date) } }))) break;
  }
  return db.testFlight.create({
    data: {
      flightKey: makeFlightKey(flightNumber, date),
      flightNumber,
      date,
      origin: o.origin.toUpperCase(),
      destination: o.destination.toUpperCase(),
      scheduledDep: dep,
      weather: o.weather ?? null,
      mirrorOf: o.mirrorOf ?? null,
    },
  });
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// E-tiket .eml untuk penerbangan uji. Verifikasinya lewat jalur DKIM yang sama dengan email maskapai asli.
export async function demoTicketFor(flightKey: string, passenger: string) {
  const f = await db.testFlight.findUnique({ where: { flightKey } });
  if (!f) return null;
  const bookingCode = [...randomBytes(6)].map((x) => ALPHABET[x % ALPHABET.length]).join("");
  const eml = await makeDemoTicket({
    flightNumber: f.flightNumber,
    date: f.date,
    origin: f.origin,
    destination: f.destination,
    bookingCode,
    passenger: passenger.toUpperCase(),
  });
  return { eml, filename: `eticket-${f.flightNumber}-${bookingCode}.eml` };
}
