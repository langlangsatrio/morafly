import { NextRequest } from "next/server";
import { z } from "zod";
import { config } from "@/lib/config";
import { HttpError, dailyLimitPerIp, handle, json, rateLimit } from "@/lib/api";
import { createDemoFlight } from "@/lib/demoFlights";
import { isDemoFlightNumber } from "@/lib/flights/providers";
import { lookupFlight } from "@/lib/offer";
import { QuotaExceeded, spend } from "@/lib/quota";

const ROUTES: [string, string][] = [
  ["CGK", "DPS"],
  ["CGK", "SIN"],
  ["SUB", "CGK"],
  ["DPS", "KUL"],
  ["CGK", "KNO"],
];
const Body = z.object({
  route: z.number().int().min(0).max(ROUTES.length - 1).optional(),
  // Data asli, hasil simulasi: tiru penerbangan asli yang baru saja dicari (nomor + tanggal setempat).
  mirror: z.object({ flightNumber: z.string().max(10), date: z.string().max(10) }).optional(),
});

// POST /api/demo/flight: penerbangan uji (ZZ) untuk siapa saja selama DEMO_MODE, tanpa token admin.
// Tanpa `mirror`: rute acak, berangkat 3 jam lagi, cuaca cerah.
// Dengan `mirror`: rute dan jadwal penerbangan asli, cuaca dari ramalan sungguhan; hasilnya tetap disimulasikan.
// Data penerbangan asli diambil dari cache pencarian (tidak memanggil API lagi kalau baru saja dicari).
// Dibatasi per IP dan per hari (kuota "demoflight").
export const POST = handle(async (req: NextRequest) => {
  if (!config.demoMode) throw new HttpError(404, "Demo mode is off.");
  rateLimit(req, "demo-flight", 5, 60_000);
  const body = Body.safeParse(await req.json().catch(() => ({})));
  if (!body.success) throw new HttpError(400, "Invalid request.");

  let real: Awaited<ReturnType<typeof lookupFlight>> | null = null;
  if (body.data.mirror) {
    if (isDemoFlightNumber(body.data.mirror.flightNumber.toUpperCase())) throw new HttpError(400, "That is already a demo flight.");
    real = await lookupFlight(body.data.mirror.flightNumber, body.data.mirror.date);
    if (real.isDemo) throw new HttpError(400, "That is already a demo flight.");
    if (real.scheduledDep.getTime() <= Date.now()) {
      throw new HttpError(400, "This flight has already left. Pick a later date to demo it.");
    }
  }

  dailyLimitPerIp(req, "demo-flight", 500);
  try {
    await spend("demoflight");
  } catch (e) {
    if (e instanceof QuotaExceeded) throw new HttpError(429, "Enough demo flights for today. Try one that already exists.");
    throw e;
  }

  const f = real
    ? await createDemoFlight({
        origin: real.origin,
        destination: real.destination,
        scheduledDep: real.scheduledDep,
        weather: null, // ramalan cuaca sungguhan untuk rute dan jam ini
        mirrorOf: real.flightNumber,
      })
    : await (() => {
        const [origin, destination] = ROUTES[body.data.route ?? Math.floor(Math.random() * ROUTES.length)];
        return createDemoFlight({ origin, destination, departInMinutes: 180, weather: "clear" });
      })();
  return json({ flightKey: f.flightKey, flightNumber: f.flightNumber, date: f.date, mirrorOf: f.mirrorOf });
});
