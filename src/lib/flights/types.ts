// void: batal, tapi waktu pengumumannya tidak diketahui (cek pertama keeper sudah batal) → premi bersih dikembalikan.
export type FlightStatus = "scheduled" | "delayed" | "departed" | "cancelled" | "void";

export type FlightInfo = {
  flightKey: string;
  flightNumber: string;
  date: string; // YYYY-MM-DD UTC dari jadwal berangkat
  origin: string;
  destination: string;
  scheduledDep: Date;
  delayMinutes: number;
  status: FlightStatus;
  cancelledAt: Date | null;
  source: string;
  isDemo: boolean;
  // Penerbangan demo yang meniru penerbangan asli: nomor aslinya. Rute dan jadwal asli, hasilnya disimulasikan.
  mirrorOf?: string | null;
};

// dateKind: "utc" = tanggal dari flight_key (UTC); "local" = tanggal yang diketik pengguna,
// yaitu tanggal berangkat waktu setempat di bandara asal (seperti di e-tiket).
export type DateKind = "utc" | "local";
export type FlightQueryOpts = { live?: boolean; purpose?: "keeper" | "public"; dateKind?: DateKind };

export interface FlightSource {
  name: string;
  // live: hanya status live (keeper). Tanpa live, sumber boleh memakai jadwal rutin untuk tanggal jauh.
  // purpose: "keeper" boleh memakai cadangan kuota; "public" (pencarian, quote) tidak.
  getFlight(flightNumber: string, date: string, opts?: FlightQueryOpts): Promise<FlightInfo | null>;
}

export function minutesBetween(later: Date, earlier: Date) {
  return Math.round((later.getTime() - earlier.getTime()) / 60_000);
}
