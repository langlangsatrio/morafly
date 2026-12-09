import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { HttpError, handle, json, rateLimit } from "@/lib/api";
import { ledger } from "@/lib/ledger";
import { lookupFlightKey } from "@/lib/offer";
import { verifyTicket } from "@/lib/ticket/verify";

// POST /api/tickets/verify (multipart: file=.eml, flightKey, passenger?)
// Cek DKIM, cocokkan dengan penerbangan yang dipilih, kembalikan ticket_hash. Email tidak disimpan.
// passenger: indeks penumpang, hanya untuk e-tiket yang berisi lebih dari satu penumpang. Tanpa itu, e-tiket
// seperti itu dijawab { choosePassenger: [nama tersamar] } supaya pembeli memilih dulu.
export const POST = handle(async (req: NextRequest) => {
  rateLimit(req, "verify", 10, 60_000);
  const form = await req.formData();
  const file = form.get("file");
  const flightKey = String(form.get("flightKey") ?? "");
  if (!(file instanceof File)) throw new HttpError(400, "Upload your e-ticket .eml file.");
  const rawPassenger = form.get("passenger");
  const passenger = typeof rawPassenger === "string" && /^\d{1,2}$/.test(rawPassenger) ? Number(rawPassenger) : undefined;
  const flight = await lookupFlightKey(flightKey);

  const result = await verifyTicket(Buffer.from(await file.arrayBuffer()), flight, { passenger });
  if (!result.ok) {
    if (result.choosePassenger) return json({ choosePassenger: result.choosePassenger });
    throw new HttpError(422, result.error);
  }

  if (await ledger().getPolicy(result.ticketHash)) {
    throw new HttpError(409, "This e-ticket is already covered. One ticket, one policy.");
  }
  // flightKey diperbarui: hash e-tiket Traveloka tidak memuat nomor penerbangan, jadi pembeli yang salah pilih
  // penerbangan bisa memverifikasi ulang untuk penerbangan yang benar (belum ada polis, sudah dicek di atas).
  await db.ticket.upsert({
    where: { ticketHash: result.ticketHash },
    update: { flightKey: result.flightKey, issuer: result.issuer },
    create: { ticketHash: result.ticketHash, flightKey: result.flightKey, issuer: result.issuer },
  });
  return json(result);
});
