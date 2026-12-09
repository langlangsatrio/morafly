// Worker keeper terpisah. Jalankan: npm run keeper
// Di produksi, jalankan di host yang bisa proses jangka panjang (Railway, Fly, VPS), bukan Vercel.
import { config } from "../src/lib/config";
import { keeperTick } from "../src/lib/keeper";

async function loop() {
  const started = new Date().toISOString();
  try {
    const log = await keeperTick();
    if (log.length) for (const l of log) console.log(`[keeper ${started}] ${l.flightKey} ${l.action} ${l.detail ?? ""}`);
    else console.log(`[keeper ${started}] tidak ada perubahan`);
  } catch (e) {
    console.error(`[keeper ${started}] gagal:`, e);
  }
  setTimeout(loop, config.keeperIntervalSec * 1000);
}

console.log(`Keeper jalan tiap ${config.keeperIntervalSec} detik, mode ledger: ${config.ledgerMode}`);
loop();
