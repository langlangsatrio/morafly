// Isi tabel Activity dari riwayat chain: semua transaksi yang menyentuh akun Policy dan LpPosition program ini
// (beli, jual, santunan, refund, setor dan tarik pool). Transaksi yang sudah tercatat dilewati, jadi aman diulang.
// Kiriman faucet sebelum fitur ini tidak terisi (tidak menyentuh program).
//   npm run activity:backfill:devnet
import bs58 from "bs58";
import idlJson from "../src/idl/mora.json";
import { recordActivityTx } from "../src/lib/activity";
import { config } from "../src/lib/config";
import { db } from "../src/lib/db";
import { connection, programId } from "../src/lib/solana";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const disc = (name: string) => {
  const a = (idlJson as { accounts: { name: string; discriminator: number[] }[] }).accounts.find((x) => x.name === name);
  if (!a) throw new Error(`Akun ${name} tidak ada di IDL`);
  return bs58.encode(Buffer.from(a.discriminator));
};

async function main() {
  if (config.ledgerMode !== "chain") throw new Error("LEDGER_MODE harus chain");
  const conn = connection();
  const addrs = [];
  for (const name of ["Policy", "LpPosition"]) {
    const accs = await conn.getProgramAccounts(programId(), {
      dataSlice: { offset: 0, length: 0 },
      filters: [{ memcmp: { offset: 0, bytes: disc(name) } }],
    });
    console.log(`${name}: ${accs.length} akun`);
    addrs.push(...accs.map((a) => a.pubkey));
  }

  const sigs = new Set<string>();
  for (const [i, a] of addrs.entries()) {
    for (const s of await conn.getSignaturesForAddress(a, { limit: 100 })) if (!s.err) sigs.add(s.signature);
    if (i % 25 === 24) console.log(`  tanda tangan: ${i + 1}/${addrs.length} akun, ${sigs.size} transaksi`);
    await sleep(150);
  }
  const done = new Set((await db.activity.findMany({ select: { tx: true }, distinct: ["tx"] })).map((r) => r.tx));
  const todo = [...sigs].filter((s) => !done.has(s));
  console.log(`${sigs.size} transaksi, ${todo.length} belum tercatat`);

  let rows = 0;
  for (const [i, s] of todo.entries()) {
    rows += await recordActivityTx(s).catch((e) => {
      console.warn(`  ${s.slice(0, 8)}…: ${(e as Error).message}`);
      return 0;
    });
    if (i % 25 === 24) console.log(`  ${i + 1}/${todo.length} transaksi, ${rows} baris`);
    await sleep(250);
  }
  console.log(`Selesai: ${rows} baris aktivitas baru`);
  process.exit(0);
}

main().catch((e) => {
  console.error("Gagal:", e.message);
  process.exit(1);
});
