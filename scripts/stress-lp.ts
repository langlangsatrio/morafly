// Uji tekanan LP (Monte Carlo). Mensimulasikan ribuan bulan penjualan polis dan menghitung
// untung/rugi kolam, dengan hal-hal yang biasanya membuat asuransi rugi:
//   - peluang telat rute yang sebenarnya beda dari perkiraan kita (kesalahan data)
//   - cuaca yang membuat banyak penerbangan di satu bandara telat bersamaan
//   - ramalan cuaca yang kadang salah
//   - guncangan operasional harian (ATC, maskapai) yang juga bersamaan per bandara
// Rumus harga diambil langsung dari src/lib/pricing.ts, jadi yang diuji adalah harga yang benar-benar dipakai.
//
//   npm run stress:lp                         # bawaan: kolam 100rb, 100 polis/hari
//   POOL=100000 PER_DAY=300 MONTHS=5000 npm run stress:lp
import { PRICING, multiplierFor, routeProbability } from "../src/lib/pricing";
import { WEATHER_FACTOR, type Severity } from "../src/lib/weather";

const POOL = Number(process.env.POOL ?? 100_000);
const PER_DAY = Number(process.env.PER_DAY ?? 100);
// Setiap "dunia" punya kesalahan data rutenya sendiri; di tiap dunia disimulasikan 12 bulan.
const WORLDS = Number(process.env.WORLDS ?? 400);
const MONTHS = 12;
const FEE = 0.1;
const MAX_PAYOUT = 100;

// Generator acak yang bisa diulang (hasil sama setiap kali dijalankan).
let seed = 42;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const normal = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

// Bandara asal dan bobot lalu lintas, peluang telat rute (perkiraan kita), cuaca musim hujan.
const AIRPORTS = [
  { code: "CGK", weight: 0.4, estimate: 0.14 },
  { code: "DPS", weight: 0.2, estimate: 0.15 },
  { code: "SUB", weight: 0.15, estimate: 0.12 },
  { code: "KNO", weight: 0.13, estimate: 0.13 },
  { code: "UPG", weight: 0.12, estimate: 0.16 },
];
const STATES: Severity[] = ["clear", "moderate", "bad", "severe"];
const STATE_P = [0.6, 0.2, 0.13, 0.07]; // musim hujan, sengaja berat
// Efek cuaca SEBENARNYA lebih besar dari faktor yang kita pakai untuk harga (uji yang keras).
const TRUE_EFFECT: Record<Severity, number> = { clear: 0.85, moderate: 1.25, bad: 1.7, severe: 2.6 };
const FORECAST_ACCURACY = 0.7;

const pick = <T,>(items: T[], probs: number[]) => {
  let r = rand();
  for (let i = 0; i < items.length; i++) if ((r -= probs[i]) <= 0) return items[i];
  return items[items.length - 1];
};
const neighbour = (s: Severity): Severity => {
  const i = STATES.indexOf(s);
  return STATES[Math.max(0, Math.min(3, i + (rand() < 0.5 ? -1 : 1)))];
};

type Result = { pnl: number[]; years: number[]; sold: number; refused: number; multSum: number; premiums: number; payouts: number };

function simulate(mode: "v1" | "v2"): Result {
  const out: Result = { pnl: [], years: [], sold: 0, refused: 0, multSum: 0, premiums: 0, payouts: 0 };
  for (let w = 0; w < WORLDS; w++) {
  // Kesalahan data per rute: peluang sebenarnya = perkiraan × e^(N(0, 0.25)), tetap sepanjang satu dunia.
  const truth = AIRPORTS.map((a) => a.estimate * Math.exp(0.25 * normal()));
  let year = 0;
  for (let m = 0; m < MONTHS; m++) {
    let pnl = 0;
    for (let d = 0; d < 30; d++) {
      for (const [ai, a] of AIRPORTS.entries()) {
        const actual = pick(STATES, STATE_P);
        const forecast = rand() < FORECAST_ACCURACY ? actual : neighbour(actual);
        const shock = Math.exp(0.3 * normal()); // guncangan harian bersama di bandara ini
        const pTrue = Math.min(0.95, truth[ai] * TRUE_EFFECT[actual] * shock);

        // Harga
        let pPrice: number;
        let capBps: number;
        if (mode === "v1") {
          pPrice = a.estimate; // v1: rata-rata, tanpa cuaca
          capBps = 3000;
        } else {
          const base = routeProbability({ pTriggerBps: Math.round(a.estimate * 10_000), sampleSize: 0, source: "estimate" });
          pPrice = Math.min(0.95, base.upper * WEATHER_FACTOR[forecast]);
          capBps = forecast === "bad" || forecast === "severe" ? 1500 : 3000;
        }
        const n = Math.round(PER_DAY * a.weight * (0.7 + 0.6 * rand()));
        let exposure = 0;
        for (let k = 0; k < n; k++) {
          if (mode === "v2" && pPrice > PRICING.maxP) {
            out.refused++;
            continue;
          }
          const multBps = mode === "v1" ? Math.min(200_000, Math.max(20_000, Math.floor((0.7 / pPrice) * 10) * 1000)) : multiplierFor(pPrice, 0).multiplierBps;
          const mult = multBps / 10_000;
          const premium = Math.min(MAX_PAYOUT / mult, 2 + rand() * 13); // rata-rata ~8, dibatasi santunan 100
          const payout = premium * mult;
          if (exposure + payout > (POOL * capBps) / 10_000) {
            out.refused++;
            continue;
          }
          exposure += payout;
          out.sold++;
          out.multSum += mult;
          out.premiums += premium;
          const paid = rand() < pTrue ? payout : 0;
          out.payouts += paid;
          pnl += premium * (1 - FEE) - paid;
        }
      }
    }
    out.pnl.push(pnl);
    year += pnl;
  }
  out.years.push(year);
  }
  return out;
}

function report(name: string, r: Result) {
  const s = [...r.pnl].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  const q = (x: number) => s[Math.floor(x * (s.length - 1))];
  const lossMonths = s.filter((x) => x < 0).length / s.length;
  const pct = (x: number) => `${x >= 0 ? "+" : ""}${((x / POOL) * 100).toFixed(2)}%`;
  console.log(`\n${name}`);
  console.log(`  rata-rata per bulan        ${pct(mean)} dari kolam (${mean.toFixed(0)})`);
  console.log(`  bulan rugi                 ${(lossMonths * 100).toFixed(1)}%`);
  console.log(`  1 dari 20 bulan terburuk   ${pct(q(0.05))}`);
  console.log(`  1 dari 100 bulan terburuk  ${pct(q(0.01))}`);
  const ys = [...r.years].sort((a, b) => a - b);
  console.log(`  tahun rugi                 ${((ys.filter((x) => x < 0).length / ys.length) * 100).toFixed(1)}% (dari ${ys.length} dunia, kesalahan data berbeda-beda)`);
  console.log(`  tahun median               ${pct(ys[Math.floor(ys.length / 2)])}`);
  console.log(`  1 dari 20 tahun terburuk   ${pct(ys[Math.floor(0.05 * (ys.length - 1))])}`);
  console.log(`  rasio santunan / premi     ${((r.payouts / r.premiums) * 100).toFixed(1)}%`);
  console.log(`  pengali rata-rata pembeli  ${(r.multSum / Math.max(1, r.sold)).toFixed(2)}x`);
  console.log(`  polis ditolak              ${((r.refused / (r.refused + r.sold)) * 100).toFixed(1)}%`);
  return { mean, lossMonths };
}

console.log(`Kolam ${POOL.toLocaleString("en-US")} · ${PER_DAY} polis/hari · ${WORLDS} dunia × 12 bulan · cuaca musim hujan`);
if (process.env.SWEEP) {
  // Cari kombinasi yang adil: LP hampir tidak pernah rugi setahun, pembeli dapat pengali setinggi mungkin.
  console.log("\n target  z     santunan/premi  pengali  tahun rugi  1/20 tahun terburuk");
  for (const target of [0.7, 0.75, 0.8]) {
    for (const z of [0, 0.4, 0.84]) {
      Object.assign(PRICING, { targetLossRatio: target, z });
      seed = 42;
      const r = simulate("v2");
      const ys = [...r.years].sort((a, b) => a - b);
      const lossYears = ys.filter((x) => x < 0).length / ys.length;
      console.log(
        `  ${target.toFixed(2)}  ${z.toFixed(2)}  ${((r.payouts / r.premiums) * 100).toFixed(1).padStart(10)}%  ${(r.multSum / r.sold).toFixed(2).padStart(6)}x  ${(lossYears * 100).toFixed(1).padStart(8)}%  ${((ys[Math.floor(0.05 * (ys.length - 1))] / POOL) * 100).toFixed(1).padStart(10)}%`,
      );
    }
  }
} else {
  report("v1 (rata-rata rute, tanpa cuaca)", simulate("v1"));
  seed = 42;
  report("v2 (batas atas rute + cuaca + batas bandara 30%/15%)", simulate("v2"));
}
