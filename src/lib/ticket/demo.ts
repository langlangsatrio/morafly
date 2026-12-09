import { dkimSign } from "mailauth";
import { config } from "../config";
import { DEMO_DKIM_DOMAIN, DEMO_DKIM_SELECTOR } from "./issuers";

// Nama penumpang: huruf, spasi, dan / . ' - saja. Tanpa angka atau baris baru, supaya teks yang disisipkan
// ke isi email bertanda tangan tidak bisa memuat nomor penerbangan atau tanggal lain.
export const PASSENGER_RE = /^[A-Za-z][A-Za-z .'/-]{2,59}$/;

// Membuat e-tiket .eml untuk penerbangan uji, ditandatangani DKIM dengan kunci demo.
// Verifikasinya lewat jalur DKIM yang sama dengan email maskapai sungguhan.
export async function makeDemoTicket(opts: {
  flightNumber: string;
  date: string;
  origin: string;
  destination: string;
  bookingCode: string;
  passenger: string;
}) {
  if (!config.demoDkimPrivateKey) throw new Error("DEMO_DKIM_PRIVATE_KEY is not set (npm run keys)");
  if (!PASSENGER_RE.test(opts.passenger)) throw new Error("Passenger name may only contain letters, spaces, and / . ' -");
  const body = [
    "Thank you for flying with Demo Air.",
    "",
    `Booking code: ${opts.bookingCode}`,
    `Passenger name: ${opts.passenger}`,
    `Flight: ${opts.flightNumber}`,
    `Date: ${opts.date}`,
    `Route: ${opts.origin} - ${opts.destination}`,
    "",
    "This is a test e-ticket for demo mode.",
  ].join("\r\n");
  const message = [
    `From: Demo Air <tiket@${DEMO_DKIM_DOMAIN}>`,
    "To: penumpang@example.com",
    `Subject: E-ticket ${opts.flightNumber} ${opts.date}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${Date.now()}.${opts.bookingCode}@${DEMO_DKIM_DOMAIN}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 7bit",
    "",
    body,
    "",
  ].join("\r\n");

  const privateKey = Buffer.from(config.demoDkimPrivateKey, "base64").toString("utf8");
  const signed = await dkimSign(message, {
    canonicalization: "relaxed/relaxed",
    signatureData: [{ signingDomain: DEMO_DKIM_DOMAIN, selector: DEMO_DKIM_SELECTOR, privateKey }],
  });
  if (!signed.signatures) throw new Error("Could not sign the demo e-ticket");
  return signed.signatures + message;
}
