import { createPublicKey } from "node:crypto";
import { promises as dns } from "node:dns";
import { dkimVerify } from "mailauth";
import { simpleParser, type ParsedMail } from "mailparser";
import { config } from "../config";
import { localDateAt } from "../airports";
import { isDemoFlightNumber } from "../flights/providers";
import { DEMO_DKIM_DOMAIN, DEMO_DKIM_SELECTOR, issuerForDomain } from "./issuers";
import {
  findBookingCode,
  findPassengerName,
  mentionsFlight,
  mentionsFlightOnDate,
  normalizeName,
  ticketHash,
} from "./parse";
import { airlineMatches, legKey, localWallClock, matchLeg, parseTraveloka } from "./traveloka";

export type TicketResult =
  | {
      ok: true;
      issuer: string;
      signingDomain: string;
      ticketHash: string;
      flightKey: string;
      bookingCodeMasked: string;
      passengerMasked: string;
    }
  // choosePassenger: tiketnya sah, tapi berisi lebih dari satu penumpang. Daftar nama tersamar, urutannya = indeks
  // yang dikirim balik lewat opts.passenger.
  | { ok: false; error: string; choosePassenger?: string[] };

export type TicketFlight = {
  flightKey: string;
  flightNumber: string;
  date: string;
  origin?: string;
  destination?: string;
  scheduledDep?: Date;
  // Penerbangan demo yang meniru penerbangan asli: nomor aslinya (untuk cek nama maskapai).
  mirrorOf?: string | null;
};

function demoPublicKeyB64() {
  const pem = Buffer.from(config.demoDkimPrivateKey, "base64").toString("utf8");
  return createPublicKey(pem).export({ type: "spki", format: "der" }).toString("base64");
}

// DNS biasa, kecuali kunci DKIM untuk domain demo yang kita terbitkan sendiri.
async function resolver(name: string, rr: string) {
  if (config.demoMode && config.demoDkimPrivateKey && rr === "TXT" && name === `${DEMO_DKIM_SELECTOR}._domainkey.${DEMO_DKIM_DOMAIN}`) {
    return [[`v=DKIM1; k=rsa; p=${demoPublicKeyB64()}`]];
  }
  return dns.resolve(name, rr as "TXT");
}

const mask = (s: string, keep = 2) => (s.length <= keep ? s : s.slice(0, keep) + "•".repeat(s.length - keep));

type DkimResult = {
  signingDomain?: string;
  canonBodyLengthLimited?: boolean;
  status: { result: string; comment?: string; aligned?: string | false };
};

const maskName = (normalized: string) =>
  normalized
    .split(" ")
    .map((w) => mask(w, 1))
    .join(" ");

export async function verifyTicket(raw: Buffer, flight: TicketFlight, opts: { passenger?: number } = {}): Promise<TicketResult> {
  if (raw.length > 2_000_000) return { ok: false, error: "File too large (max 2 MB)." };
  // PDF tidak membawa tanda tangan penerbitnya dan mudah diedit; yang bisa dibuktikan hanya email aslinya.
  if (raw.subarray(0, 5).toString("latin1") === "%PDF-") {
    return { ok: false, error: "A PDF e-ticket can't be verified. Upload the email it came in as an .eml file." };
  }

  const verified = (await dkimVerify(raw, { resolver })) as unknown as { results: DkimResult[] };
  const results = verified.results ?? [];

  // Cari tanda tangan yang lolos, dari domain resmi, selaras dengan From, dan menutup seluruh isi.
  let accepted: { domain: string; issuer: string; issuerId: string; demoOnly: boolean } | null = null;
  let reason = "This email has no DKIM signature. Download the original email again (not a forward).";
  for (const r of results) {
    if (!r.signingDomain) continue;
    const issuer = issuerForDomain(r.signingDomain, config.demoMode);
    if (r.status.result !== "pass") {
      reason =
        r.status.comment === "no key" || r.status.comment === "invalid public key"
          ? "The airline has rotated its DKIM key, so this older email can no longer be verified. Use your latest confirmation email."
          : "Invalid DKIM signature. Forwarded or edited emails cannot be used; download the original.";
      continue;
    }
    if (!issuer) {
      reason = `Sender ${r.signingDomain} is not a supported airline or travel agent.`;
      continue;
    }
    if (!r.status.aligned) {
      reason = "Signing domain does not match the sender address.";
      continue;
    }
    if (r.canonBodyLengthLimited) {
      reason = "The signature only covers part of the email (l= tag), so it is rejected.";
      continue;
    }
    accepted = { domain: r.signingDomain, issuer: issuer.name, issuerId: issuer.id, demoOnly: !!issuer.demoOnly };
    break;
  }
  if (!accepted) return { ok: false, error: reason };
  // Kunci demo dipegang server dan e-tiketnya bisa diminta siapa saja: hanya berlaku untuk penerbangan uji (ZZ),
  // jangan sampai jadi tiket palsu untuk penerbangan sungguhan.
  if (accepted.demoOnly && !isDemoFlightNumber(flight.flightNumber)) {
    return { ok: false, error: "Demo e-tickets only work for demo flights (ZZ). Use your airline's confirmation email." };
  }

  // Isi body tercakup penuh oleh tanda tangan (l= ditolak di atas), jadi aman dibaca.
  const parsed = await simpleParser(raw);
  if (accepted.issuerId === "traveloka") {
    return verifyTraveloka(parsed, flight, { issuer: accepted.issuer, domain: accepted.domain }, opts.passenger);
  }
  const text = [parsed.text ?? "", typeof parsed.html === "string" ? parsed.html.replace(/<[^>]+>/g, " ") : ""].join("\n");

  if (!mentionsFlight(text, flight.flightNumber)) {
    return { ok: false, error: `This e-ticket is not for flight ${flight.flightNumber}.` };
  }
  // E-tiket mencetak tanggal setempat di bandara asal; flight_key memakai tanggal UTC. Keduanya diterima.
  const local = flight.origin && flight.scheduledDep ? localDateAt(flight.origin, flight.scheduledDep) : null;
  const dates = [...new Set([flight.date, ...(local ? [local] : [])])];
  if (!mentionsFlightOnDate(text, flight.flightNumber, dates)) {
    return { ok: false, error: `The e-ticket does not show ${flight.flightNumber} on ${dates.join(" / ")}.` };
  }
  const booking = findBookingCode(text);
  const name = findPassengerName(text);
  if (!booking || !name) {
    return { ok: false, error: "Booking code or passenger name not found in this e-ticket." };
  }
  const normName = normalizeName(name);
  return {
    ok: true,
    issuer: accepted.issuer,
    signingDomain: accepted.domain,
    ticketHash: ticketHash(booking, normName, flight.flightKey),
    flightKey: flight.flightKey,
    bookingCodeMasked: mask(booking),
    passengerMasked: maskName(normName),
  };
}

// Email e-tiket Traveloka: nomor penerbangan hanya ada sebagai gambar, jadi leg dicocokkan lewat rute,
// tanggal, dan jam berangkat setempat (lihat traveloka.ts).
export function verifyTraveloka(
  parsed: Pick<ParsedMail, "subject" | "html" | "text">,
  flight: TicketFlight,
  from: { issuer: string; domain: string },
  passengerIndex?: number,
): TicketResult {
  const shown = flight.mirrorOf ?? flight.flightNumber;
  // Traveloka juga mengirim email lain (tagihan, promo, pengingat) dari domain yang sama.
  if (!/e-?ti(?:c)?ket/i.test(parsed.subject ?? "")) {
    return { ok: false, error: "This Traveloka email is not an e-ticket. Upload the one titled \"Your … E-ticket\"." };
  }
  const ticket = parseTraveloka(typeof parsed.html === "string" ? parsed.html : (parsed.text ?? ""));
  if (!ticket) return { ok: false, error: "We couldn't read the flight details in this Traveloka e-ticket." };
  if (!flight.origin || !flight.destination || !flight.scheduledDep || !localWallClock(flight.origin, flight.scheduledDep)) {
    return { ok: false, error: `We can't match Traveloka e-tickets for flights from ${flight.origin ?? "this airport"} yet.` };
  }
  const leg = matchLeg(ticket, { origin: flight.origin, destination: flight.destination, scheduledDep: flight.scheduledDep });
  if (!leg || !airlineMatches(leg, shown)) {
    const local = localWallClock(flight.origin, flight.scheduledDep)!;
    return {
      ok: false,
      error: `This e-ticket has no flight matching ${shown}: ${flight.origin} → ${flight.destination}, ${local.date} at ${local.hhmm} local time.`,
    };
  }

  const names = ticket.passengers.map(normalizeName).filter(Boolean);
  if (!names.length) return { ok: false, error: "Booking code or passenger name not found in this e-ticket." };
  if (names.length > 1 && passengerIndex === undefined) {
    return {
      ok: false,
      error: `This booking has ${names.length} passengers. Choose who this cover is for.`,
      choosePassenger: names.map(maskName),
    };
  }
  const normName = names[passengerIndex ?? 0];
  if (!normName) return { ok: false, error: "That passenger is not on this e-ticket." };
  return {
    ok: true,
    issuer: from.issuer,
    signingDomain: from.domain,
    // Leg dari tiket, bukan nomor penerbangan pilihan pembeli: satu penumpang di satu leg = satu polis.
    ticketHash: ticketHash(leg.bookingCode, normName, legKey(leg)),
    flightKey: flight.flightKey,
    bookingCodeMasked: mask(leg.bookingCode),
    passengerMasked: maskName(normName),
  };
}
