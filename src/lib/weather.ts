import { db } from "./db";
import { spend } from "./quota";

// Ramalan cuaca bandara dari Open-Meteo (gratis, tanpa kunci). Satu panggilan mengambil ramalan
// per jam 16 hari ke depan untuk satu bandara, lalu disimpan di ApiCache selama 1 jam.
// Cuaca dipakai untuk dua hal: harga (faktor peluang telat) dan batas paparan bandara per hari.

// Koordinat bandara yang sering dipakai (lat, lon). Bandara di luar daftar: tanpa faktor cuaca.
const AIRPORTS: Record<string, [number, number]> = {
  CGK: [-6.1256, 106.6559], HLP: [-6.2666, 106.891], DPS: [-8.7482, 115.1672], SUB: [-7.3798, 112.7868],
  KNO: [3.6422, 98.8853], UPG: [-5.0617, 119.554], YIA: [-7.9007, 110.0574], JOG: [-7.7882, 110.4318],
  SRG: [-6.9727, 110.3754], BPN: [-1.2683, 116.8945], BDO: [-6.9006, 107.5763], PLM: [-2.8983, 104.6999],
  PKU: [0.4608, 101.4445], BTH: [1.121, 104.119], LOP: [-8.7573, 116.2767], MDC: [1.5493, 124.9258],
  DJJ: [-2.577, 140.5163], BTJ: [5.5229, 95.4206], PDG: [-0.7869, 100.2806], PNK: [-0.1507, 109.4039],
  BDJ: [-3.4424, 114.7625], KOE: [-10.1716, 123.671], AMQ: [-3.7103, 128.0891], LBJ: [-8.4867, 119.889],
  SOC: [-7.5161, 110.7569], TKG: [-5.2406, 105.1756],
  SIN: [1.3644, 103.9915], KUL: [2.7456, 101.7099], BKK: [13.69, 100.7501], DMK: [13.9126, 100.6068],
  HKG: [22.308, 113.9185], NRT: [35.772, 140.3929], HND: [35.5494, 139.7798], ICN: [37.4602, 126.4407],
  MNL: [14.5086, 121.0194], SGN: [10.8188, 106.6519], HAN: [21.2212, 105.8072], TPE: [25.0797, 121.2342],
  PEK: [40.0799, 116.6031], PVG: [31.1443, 121.8083], DEL: [28.5562, 77.1], BOM: [19.0896, 72.8656],
  SYD: [-33.9399, 151.1753], MEL: [-37.669, 144.841], PER: [-31.9403, 115.967], DXB: [25.2532, 55.3657],
  DOH: [25.2731, 51.6081], JED: [21.6796, 39.1565], MED: [24.5534, 39.7051], IST: [41.2753, 28.7519],
  LHR: [51.47, -0.4543], AMS: [52.3105, 4.7683], CDG: [49.0097, 2.5479], JFK: [40.6413, -73.7781],
  LAX: [33.9416, -118.4085], SFO: [37.6213, -122.379],
};

export type Severity = "clear" | "moderate" | "bad" | "severe";
export type AirportWeather = {
  airport: string;
  severity: Severity | null; // null = tidak ada ramalan (bandara tak dikenal, terlalu jauh, atau API gagal)
  label: string;
  factor: number; // pengali peluang telat
};

type Series = { time: string[]; weather_code: number[]; wind_gusts_10m: (number | null)[]; visibility: (number | null)[] };

const CACHE_MS = 60 * 60_000;
// Faktor awal (asumsi, dikalibrasi ulang dari data polis sungguhan). Badai petir sering singkat di daerah tropis.
export const WEATHER_FACTOR: Record<Severity, number> = { clear: 1, moderate: 1.15, bad: 1.35, severe: 1.7 };
const RANK: Record<Severity, number> = { clear: 0, moderate: 1, bad: 2, severe: 3 };

async function series(airport: string): Promise<Series | null> {
  const coords = AIRPORTS[airport];
  if (!coords) return null;
  const key = `wx:${airport}`;
  const cached = await db.apiCache.findUnique({ where: { key } });
  if (cached && Date.now() - cached.fetchedAt.getTime() < CACHE_MS) return cached.value as unknown as Series;
  try {
    await spend("openmeteo");
    const u = new URL("https://api.open-meteo.com/v1/forecast");
    u.searchParams.set("latitude", String(coords[0]));
    u.searchParams.set("longitude", String(coords[1]));
    u.searchParams.set("hourly", "weather_code,wind_gusts_10m,visibility");
    u.searchParams.set("timezone", "GMT");
    u.searchParams.set("forecast_days", "16");
    const res = await fetch(u, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    const s = ((await res.json()) as { hourly: Series }).hourly;
    await db.apiCache.upsert({ where: { key }, update: { value: s as object, fetchedAt: new Date() }, create: { key, value: s as object } });
    return s;
  } catch (e) {
    console.warn(`[weather] ${airport}:`, (e as Error).message);
    // Cache lama lebih baik daripada tidak ada (cuaca, bukan uang).
    return cached ? (cached.value as unknown as Series) : null;
  }
}

// Kode cuaca WMO + hembusan angin (km/jam) + jarak pandang (m) → tingkat keparahan untuk penerbangan.
export function classify(code: number, gust: number | null, vis: number | null): Severity {
  if ([95, 96, 99].includes(code) || (gust ?? 0) >= 80) return "severe";
  if ([65, 67, 75, 82, 86, 57].includes(code) || (gust ?? 0) >= 60 || (vis ?? 10_000) < 1000) return "bad";
  if ([45, 48, 63, 81, 73, 85, 66, 55].includes(code) || (gust ?? 0) >= 45) return "moderate";
  return "clear";
}

const LABEL: Record<Severity, string> = {
  clear: "Clear or light rain",
  moderate: "Rain or fog",
  bad: "Heavy rain or strong wind",
  severe: "Thunderstorms",
};

// Cuaca terburuk dalam jendela [from, to] (jam UTC). Dipakai untuk asal (sekitar jam berangkat)
// dan tujuan (perkiraan jam tiba).
export async function weatherAt(airport: string, from: Date, to: Date, override?: Severity | null): Promise<AirportWeather> {
  if (override) return { airport, severity: override, label: `${LABEL[override]} (demo)`, factor: WEATHER_FACTOR[override] };
  const s = await series(airport);
  if (!s) return { airport, severity: null, label: "No forecast", factor: 1 };
  let worst: Severity | null = null;
  for (let i = 0; i < s.time.length; i++) {
    const t = new Date(`${s.time[i]}:00Z`).getTime();
    if (t < from.getTime() - 3600_000 || t > to.getTime()) continue;
    const sev = classify(s.weather_code[i], s.wind_gusts_10m[i], s.visibility[i]);
    if (!worst || RANK[sev] > RANK[worst]) worst = sev;
  }
  if (!worst) return { airport, severity: null, label: "Forecast not out yet", factor: 1 };
  return { airport, severity: worst, label: LABEL[worst], factor: WEATHER_FACTOR[worst] };
}

export const isBadWeather = (w: AirportWeather) => w.severity === "bad" || w.severity === "severe";
