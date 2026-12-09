// Data awal: statistik delay per rute (sementara, sampai ada simulasi data historis).
// pTriggerBps = peluang telat >= 60 menit atau batal, dalam basis poin. Angka ini perkiraan, bukan data resmi.
import { db } from "../src/lib/db";

const ROUTES: [string, number, number][] = [
  ["CGK-DPS", 1400, 0],
  ["DPS-CGK", 1500, 0],
  ["CGK-SUB", 1200, 0],
  ["CGK-KNO", 1300, 0],
  ["CGK-SIN", 900, 0],
  ["SIN-CGK", 1000, 0],
  ["CGK-UPG", 1600, 0],
  ["CGK-YIA", 1100, 0],
];

async function main() {
  for (const [route, pTriggerBps, sampleSize] of ROUTES) {
    await db.routeStat.upsert({
      where: { route },
      update: {},
      create: { route, pTriggerBps, sampleSize, source: "perkiraan awal" },
    });
  }
  console.log(`RouteStat: ${ROUTES.length} rute`);
}

main().finally(() => db.$disconnect());
