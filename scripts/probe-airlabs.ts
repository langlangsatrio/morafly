// Satu panggilan AirLabs untuk memeriksa pencarian penerbangan asli (jadwal rutin /routes).
// Pakai seperlunya: setiap jalan = 1 panggilan dari kuota AirLabs.
//   FLIGHT=GA402 DATE=2026-12-06 npm run probe:airlabs
import { airlabsSource, writeCache } from "../src/lib/flights/providers";
import { db } from "../src/lib/db";

async function main() {
  const fn = process.env.FLIGHT ?? "GA402";
  const date = process.env.DATE!;
  try {
    const f = await airlabsSource.getFlight(fn, date);
    if (!f) console.log(`AirLabs: ${fn} ${date} tidak ditemukan`);
    else {
      await writeCache(f); // supaya pencarian di UI berikutnya tidak memanggil API lagi
      console.log(JSON.stringify({ ...f, scheduledDep: f.scheduledDep.toISOString() }));
    }
  } catch (e) {
    console.log("AirLabs error:", (e as Error).message);
  }
  const u = await db.apiUsage.findMany({ where: { day: new Date().toISOString().slice(0, 10) } });
  console.log("pemakaian hari ini:", u.map((x) => `${x.provider}=${x.count}`).join(", "));
  process.exit(0);
}
main();
