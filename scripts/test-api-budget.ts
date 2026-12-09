// Tes hemat-kuota TANPA memanggil API asli: fetch diganti tiruan yang menghitung panggilan.
// Memeriksa keeper (jendela waktu, interval per penerbangan, cadangan hanya untuk konfirmasi),
// cache pencarian penerbangan, cache CoinGecko, dan batas harian.
//   npm run test:budget        (mode simulasi, butuh database lokal)
import { db } from "../src/lib/db";

process.env.LEDGER_MODE = "sim";
process.env.KEEPER_FLIGHT_INTERVAL_MIN = "15";

const calls = { airlabs: 0, aviationstack: 0, coingecko: 0 };
let scenario: { delay: number; status: string; backupDelay?: number } = { delay: 0, status: "scheduled" };
// AviationStack mengirim jam setempat bandara berakhiran "+00:00" (lihat avsTime di providers.ts).
const jakartaWall = (d: Date) => `${new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 19)}+00:00`;

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  const depUtc = new Date(Date.now() + 60 * 60_000).toISOString().slice(0, 16).replace("T", " ");
  if (url.includes("airlabs.co")) {
    calls.airlabs++;
    if (url.includes("flight_iata=GA998")) return new Response(JSON.stringify({ response: [] })); // tidak ditemukan
    const row = {
      flight_iata: "GA999",
      dep_iata: "CGK",
      arr_iata: "DPS",
      dep_time_utc: depUtc,
      dep_delayed: scenario.delay,
      status: scenario.status === "cancelled" ? "cancelled" : "scheduled",
    };
    return new Response(JSON.stringify({ response: [row] }));
  }
  if (url.includes("aviationstack.com")) {
    calls.aviationstack++;
    const row = {
      flight_status: scenario.status === "cancelled" ? "cancelled" : "scheduled",
      departure: {
        iata: "CGK",
        timezone: "Asia/Jakarta",
        scheduled: jakartaWall(new Date(Date.now() + 60 * 60_000)),
        delay: scenario.backupDelay ?? scenario.delay,
      },
      arrival: { iata: "DPS" },
    };
    return new Response(JSON.stringify({ data: [row] }));
  }
  if (url.includes("coingecko.com")) {
    calls.coingecko++;
    const data = [
      { attributes: { address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", name: "USDC", symbol: "USDC", decimals: 6, image_url: null, price_usd: "1", volume_usd: { h24: "1000000000" }, total_reserve_in_usd: "300000000" } },
    ];
    return new Response(JSON.stringify({ data }));
  }
  throw new Error(`Panggilan jaringan tak terduga diblokir: ${url.slice(0, 60)}`);
}) as typeof fetch;

let failures = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? "✓" : "✗"} ${name}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ""}`);
  if (!ok) failures++;
};
const snap = () => ({ ...calls });
const diff = (a: typeof calls) => ({ airlabs: calls.airlabs - a.airlabs, aviationstack: calls.aviationstack - a.aviationstack, coingecko: calls.coingecko - a.coingecko });

async function main() {
  const { keeperTick } = await import("../src/lib/keeper");
  const { findFlight } = await import("../src/lib/flights/providers");
  const { listTokens, freshToken } = await import("../src/lib/coingecko");

  const today = new Date().toISOString().slice(0, 10);
  const key = `GA999-${today}`;
  const cancelKey = `GA995-${today}`;
  const cancelPolicy = "test-budget-cancel".padEnd(64, "0");
  const usageBefore = await db.apiUsage.findMany();
  const poolBefore = await db.simPool.findUnique({ where: { id: 1 } });
  const cacheBefore = await db.apiCache.findUnique({ where: { key: "cg:solana-candidates" } });
  const keys = [key, cancelKey, `GA998-${today}`, `GA997-${today}`, `GA996-${today}`, `GA994-${today}`, `GA993-${today}`, `GA992-${today}`];
  const testPolicyIds = ["s1", "s2", "s3", "win"].map((x) => `test-budget-${x}`.padEnd(64, "0"));
  const cleanup = async () => {
    await db.payoutLog.deleteMany({ where: { flightKey: { in: keys } } });
    await db.simPolicy.deleteMany({ where: { flightKey: { in: keys } } });
    await db.simFlight.deleteMany({ where: { flightKey: { in: keys } } });
    await db.flightObservation.deleteMany({ where: { flightKey: { in: keys } } });
    await db.flightReview.deleteMany({ where: { flightKey: { in: keys } } });
    await db.flightCache.deleteMany({ where: { flightKey: { in: keys } } });
    await db.apiCache.deleteMany({ where: { key: { startsWith: "flight-miss:GA99" } } });
    await db.apiCache.deleteMany({ where: { key: { in: keys.map((k) => `keeper-check:${k}`) } } });
    await db.simTx.deleteMany({ where: { ref: { in: [...keys, "test-budget-policy".padEnd(64, "0"), cancelPolicy, ...testPolicyIds] } } });
    await db.simTx.deleteMany({ where: { wallet: "test-budget-lp" } });
    await db.simLp.deleteMany({ where: { owner: "test-budget-lp" } });
  };
  await cleanup();
  let othersPending: { owner: string; unlockAt: Date | null }[] = [];
  let tick: Awaited<ReturnType<typeof keeperTick>> = [];

  try {
    // Polis aktif pada penerbangan asli yang berangkat 60 menit lagi (dalam jendela keeper).
    const payout = 10_000_000;
    await db.simFlight.create({ data: { flightKey: key, scheduledDep: new Date(Date.now() + 60 * 60_000), totalLocked: BigInt(payout) } });
    await db.simPolicy.create({
      data: { id: "test-budget-policy".padEnd(64, "0"), owner: "test", flightKey: key, premium: BigInt(2_000_000), payout: BigInt(payout), payoutMint: process.env.USDC_MINT ?? "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" },
    });
    await db.simPool.update({ where: { id: 1 }, data: { locked: { increment: BigInt(payout) } } });
    // Mundurkan waktu cek terakhir (observasi + catatan cek keeper) seolah `min` menit sudah lewat.
    const age = async (flightKey: string, min: number) => {
      await db.$executeRaw`UPDATE "FlightObservation" SET "createdAt" = "createdAt" - (${min} * interval '1 minute') WHERE "flightKey" = ${flightKey}`;
      await db.$executeRaw`UPDATE "ApiCache" SET "fetchedAt" = "fetchedAt" - (${min} * interval '1 minute') WHERE key = ${`keeper-check:${flightKey}`}`;
    };
    const ageObservations = (min: number) => age(key, min);

    let s = snap();
    scenario = { delay: 20, status: "scheduled" };
    await keeperTick();
    check("putaran 1: satu panggilan sumber utama saja", JSON.stringify(diff(s)) === JSON.stringify({ airlabs: 1, aviationstack: 0, coingecko: 0 }), diff(s));

    s = snap();
    for (let i = 0; i < 5; i++) await keeperTick();
    check("5 putaran berikutnya dalam 15 menit: nol panggilan", diff(s).airlabs + diff(s).aviationstack === 0, diff(s));

    await ageObservations(16);
    s = snap();
    await keeperTick();
    const f1 = await db.simFlight.findUnique({ where: { flightKey: key } });
    check("setelah 15 menit: satu panggilan, delay 20 ditulis (dua bacaan sama)", diff(s).airlabs === 1 && diff(s).aviationstack === 0 && f1?.delayMinutes === 20, { calls: diff(s), delay: f1?.delayMinutes });

    await ageObservations(16);
    // Cadangan melaporkan 95 menit (selisih 25, di atas toleransi 20): keduanya lewat ambang, jadi tetap cair.
    scenario = { delay: 70, status: "scheduled", backupDelay: 95 };
    s = snap();
    await keeperTick();
    const pol = await db.simPolicy.findFirst({ where: { flightKey: key } });
    check("telat 70 (cadangan bilang 95): utama + SATU konfirmasi cadangan, lalu cair", diff(s).airlabs === 1 && diff(s).aviationstack === 1 && pol?.status === "paid", { calls: diff(s), status: pol?.status });

    s = snap();
    for (let i = 0; i < 5; i++) await keeperTick();
    check("setelah semua polis selesai: nol panggilan", diff(s).airlabs + diff(s).aviationstack === 0, diff(s));

    // Di luar jendela keeper: tidak ada panggilan
    await cleanup();
    await db.simFlight.create({ data: { flightKey: key, scheduledDep: new Date(Date.now() + 5 * 3600_000), totalLocked: BigInt(payout) } });
    await db.simPolicy.create({
      data: { id: "test-budget-policy".padEnd(64, "0"), owner: "test", flightKey: key, premium: BigInt(2_000_000), payout: BigInt(payout), payoutMint: process.env.USDC_MINT ?? "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" },
    });
    s = snap();
    for (let i = 0; i < 5; i++) await keeperTick();
    check("berangkat 5 jam lagi (di luar jendela): nol panggilan", diff(s).airlabs + diff(s).aviationstack === 0, diff(s));
    await db.simPolicy.deleteMany({ where: { flightKey: key } });

    // Pencarian: cari → verifikasi → quote memakai satu hasil
    await db.flightCache.deleteMany({ where: { flightKey: key } });
    s = snap();
    await findFlight("GA999", today);
    await findFlight("GA999", today);
    await findFlight("GA999", today);
    check("3x cari penerbangan yang sama: 1 panggilan", diff(s).airlabs === 1 && diff(s).aviationstack === 0, diff(s));

    // Nomor yang tidak ada: satu panggilan sumber utama untuk 3 pencarian, sumber cadangan tidak dipakai
    s = snap();
    await findFlight("GA998", today); // hari ini: /schedules lalu /routes
    // Setelah 12:00 UTC tanggal "hari ini" dianggap sudah lewat, dan tanggal lewat tidak punya jadwal rutin:
    // /routes tidak dipanggil. Sebelum itu dua panggilan.
    const expectedCalls = Date.parse(`${today}T12:00:00Z`) < Date.now() ? 1 : 2;
    const first = diff(s);
    await findFlight("GA998", today);
    await findFlight("GA998", today);
    check(
      "3x cari nomor yang tidak ada: hanya pencarian pertama memanggil API, cadangan tidak dipakai",
      first.airlabs === expectedCalls && diff(s).airlabs === expectedCalls && diff(s).aviationstack === 0,
      { first, total: diff(s) },
    );

    // Penerbangan uji tidak pernah memanggil API
    s = snap();
    await findFlight("ZZ123", today);
    check("penerbangan uji ZZ: nol panggilan", diff(s).airlabs + diff(s).aviationstack === 0, diff(s));

    // CoinGecko: daftar token + harga quote dalam 60 detik = 1 panggilan
    await db.apiCache.deleteMany({ where: { key: "cg:solana-candidates" } });
    s = snap();
    await Promise.all([listTokens(), listTokens(), listTokens()]);
    await freshToken("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
    await listTokens();
    check("CoinGecko: 3 permintaan bersamaan + quote + daftar ulang = 1 panggilan", diff(s).coingecko === 1, diff(s));

    // Pembatalan yang sudah terjadi saat pertama dicek (diumumkan sebelum jendela keeper): santunan penuh
    await db.simFlight.create({ data: { flightKey: cancelKey, scheduledDep: new Date(Date.now() + 60 * 60_000), totalLocked: BigInt(payout) } });
    await db.simPolicy.create({
      data: { id: cancelPolicy, owner: "test", flightKey: cancelKey, premium: BigInt(2_000_000), payout: BigInt(payout), payoutMint: process.env.USDC_MINT ?? "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" },
    });
    await db.simPool.update({ where: { id: 1 }, data: { locked: { increment: BigInt(payout) } } });
    scenario = { delay: 0, status: "cancelled" };
    await keeperTick();
    const cf = await db.simFlight.findUnique({ where: { flightKey: cancelKey } });
    const cp = await db.simPolicy.findUnique({ where: { id: cancelPolicy } });
    check("batal sejak cek pertama: status cancelled, santunan penuh dibayar", cf?.status === "cancelled" && cp?.status === "paid", { status: cf?.status, policy: cp?.status });
    scenario = { delay: 0, status: "scheduled" };

    // Polis uji pada penerbangan asli dengan keadaan tertentu (santunan dikunci di kolam seperti aslinya).
    const usdcMint = process.env.USDC_MINT ?? "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
    const covered = async (flightKey: string, policyId: string, flight: { scheduledDep: Date; isFinal?: boolean; triggered?: boolean; status?: string; delayMinutes?: number }) => {
      await db.simFlight.create({ data: { flightKey, totalLocked: BigInt(payout), ...flight } });
      await db.simPolicy.create({ data: { id: policyId, owner: "test", flightKey, premium: BigInt(2_000_000), payout: BigInt(payout), payoutMint: usdcMint } });
      await db.simPool.update({ where: { id: 1 }, data: { locked: { increment: BigInt(payout) } } });
    };
    const [s1Policy, s2Policy, s3Policy, winPolicy] = testPolicyIds;

    // S1: sumber utama tidak menemukan penerbangan → jeda tetap berlaku, setelah 3 kali → cek manual, lalu berhenti bertanya
    const missKey = `GA998-${today}`;
    await covered(missKey, s1Policy, { scheduledDep: new Date(Date.now() + 60 * 60_000) });
    s = snap();
    tick = await keeperTick();
    check("tidak ditemukan: satu panggilan, dicatat sebagai gagal", diff(s).airlabs === 1 && tick.some((l) => l.flightKey === missKey && l.action === "no_data"), { calls: diff(s), actions: tick.filter((l) => l.flightKey === missKey).map((l) => l.action) });
    s = snap();
    for (let i = 0; i < 5; i++) await keeperTick();
    check("tidak ditemukan: 5 putaran berikutnya dalam 15 menit tidak memanggil lagi", diff(s).airlabs === 0, diff(s));
    s = snap();
    for (let i = 0; i < 2; i++) {
      await age(missKey, 16);
      await keeperTick();
    }
    const missReview = await db.flightReview.findFirst({ where: { flightKey: missKey, resolved: false } });
    check("3 kali tidak ditemukan: penerbangan masuk cek manual", diff(s).airlabs === 2 && !!missReview, { calls: diff(s), review: missReview?.note });
    s = snap();
    for (let i = 0; i < 3; i++) {
      await age(missKey, 16);
      await keeperTick();
    }
    check("selama cek manual: tidak ada panggilan lagi (total 3 untuk penerbangan ini)", diff(s).airlabs + diff(s).aviationstack === 0, diff(s));

    // S2: cek manual terbuka → keeper tidak menulis status walaupun sumber utama menunjukkan telat
    const reviewKey = `GA992-${today}`;
    await covered(reviewKey, s2Policy, { scheduledDep: new Date(Date.now() + 60 * 60_000) });
    await db.flightReview.create({ data: { flightKey: reviewKey, note: "test: sources disagree" } });
    scenario = { delay: 90, status: "scheduled" };
    s = snap();
    for (let i = 0; i < 3; i++) {
      await age(reviewKey, 16);
      await keeperTick();
    }
    const rf = await db.simFlight.findUnique({ where: { flightKey: reviewKey } });
    const rp = await db.simPolicy.findUnique({ where: { id: s2Policy } });
    check("cek manual terbuka: nol panggilan, status tidak ditulis, polis tidak cair", diff(s).airlabs + diff(s).aviationstack === 0 && rf?.delayMinutes === 0 && rp?.status === "active", { calls: diff(s), delay: rf?.delayMinutes, policy: rp?.status });
    scenario = { delay: 0, status: "scheduled" };

    // S3: penerbangan sudah final tapi polisnya belum selesai (settle gagal sebelumnya) → keeper menyelesaikannya tanpa API
    const finalKey = `GA994-${today}`;
    await covered(finalKey, s3Policy, { scheduledDep: new Date(Date.now() - 30 * 60_000), isFinal: true, triggered: true, status: "departed", delayMinutes: 75 });
    s = snap();
    await keeperTick();
    const fp = await db.simPolicy.findUnique({ where: { id: s3Policy } });
    check("penerbangan final dengan polis aktif: polis diselesaikan (cair), nol panggilan", fp?.status === "paid" && diff(s).airlabs + diff(s).aviationstack === 0, { policy: fp?.status, calls: diff(s) });

    // Jendela keeper lewat tanpa status final walaupun ada data → cek manual (bukan dibiarkan jadi refund diam-diam)
    const lateKey = `GA993-${today}`;
    await covered(lateKey, winPolicy, { scheduledDep: new Date(Date.now() - 7 * 3600_000), status: "delayed", delayMinutes: 30 });
    await db.flightObservation.create({ data: { flightKey: lateKey, source: "airlabs", delayMinutes: 30, status: "delayed" } });
    s = snap();
    await keeperTick();
    const lateReview = await db.flightReview.findFirst({ where: { flightKey: lateKey, resolved: false } });
    check("jendela lewat tanpa status final: masuk cek manual, nol panggilan", !!lateReview && diff(s).airlabs === 0, { review: lateReview?.note, calls: diff(s) });

    // Bersihkan supaya tes penarikan LP di bawah tidak tertahan oleh cek manual dari skenario ini.
    for (const k of [missKey, reviewKey, finalKey, lateKey]) {
      await db.simPolicy.deleteMany({ where: { flightKey: k } });
      await db.simFlight.deleteMany({ where: { flightKey: k } });
      await db.flightReview.deleteMany({ where: { flightKey: k } });
    }

    // S4: e-tiket demo hanya berlaku untuk penerbangan uji (ZZ); nama penumpang tidak boleh menyelipkan nomor/tanggal
    const { makeDemoTicket } = await import("../src/lib/ticket/demo");
    const { verifyTicket } = await import("../src/lib/ticket/verify");
    const t = { date: today, origin: "CGK", destination: "DPS", bookingCode: "TST123", passenger: "SANTOSO/BUDI MR" };
    const real = await verifyTicket(Buffer.from(await makeDemoTicket({ ...t, flightNumber: "GA402" })), { flightKey: `GA402-${today}`, flightNumber: "GA402", date: today });
    check("e-tiket demo untuk penerbangan asli ditolak", !real.ok && /demo flights/.test(real.error), real.ok ? "diterima" : real.error);
    const demoOk = await verifyTicket(Buffer.from(await makeDemoTicket({ ...t, flightNumber: "ZZ402" })), { flightKey: `ZZ402-${today}`, flightNumber: "ZZ402", date: today });
    check("e-tiket demo untuk penerbangan ZZ tetap diterima", demoOk.ok, demoOk.ok ? demoOk.issuer : demoOk.error);
    let injected = false;
    try {
      await makeDemoTicket({ ...t, flightNumber: "ZZ402", passenger: `A GA402 ${today}` });
    } catch {
      injected = true;
    }
    check("nama penumpang berisi nomor penerbangan/tanggal ditolak", injected);

    // Penarikan LP: dieksekusi keeper, ditahan selama ada penerbangan aktif yang masih dicek manual
    const { simLedger } = await import("../src/lib/ledger");
    // LP lain di DB lokal yang sedang menunggu tidak ikut dibayar selama tes (dikembalikan di finally).
    othersPending = await db.simLp.findMany({ where: { pendingShares: { gt: 0 }, owner: { not: "test-budget-lp" } } });
    await db.simLp.updateMany({
      where: { owner: { in: othersPending.map((o) => o.owner) } },
      data: { unlockAt: new Date(Date.now() + 365 * 86_400_000) },
    });
    await db.simPolicy.deleteMany({ where: { flightKey: key } });
    await db.simFlight.deleteMany({ where: { flightKey: key } });
    await db.simFlight.create({ data: { flightKey: key, scheduledDep: new Date(Date.now() + 5 * 3600_000), totalLocked: BigInt(payout) } });
    await db.simPolicy.create({
      data: { id: "test-budget-policy".padEnd(64, "0"), owner: "test", flightKey: key, premium: BigInt(2_000_000), payout: BigInt(payout), payoutMint: process.env.USDC_MINT ?? "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" },
    });
    const dep = await simLedger.deposit("test-budget-lp", 10_000_000);
    await simLedger.requestWithdraw("test-budget-lp", dep.shares);
    await db.simLp.update({ where: { owner: "test-budget-lp" }, data: { unlockAt: new Date(Date.now() - 60_000) } });
    let ownerBlocked = false;
    try {
      await simLedger.withdraw("test-budget-lp");
    } catch {
      ownerBlocked = true;
    }
    await db.flightReview.create({ data: { flightKey: key, note: "test: sedang dicek manual" } });
    tick = await keeperTick();
    const held = (await db.simLp.findUnique({ where: { owner: "test-budget-lp" } }))?.pendingShares;
    check(
      "penarikan LP: pemilik belum boleh menarik sendiri, keeper menahan selama ada cek manual",
      ownerBlocked && tick.some((l) => l.action === "withdrawals_held") && Number(held) === dep.shares,
      { ownerBlocked, actions: tick.map((l) => l.action), pending: Number(held) },
    );
    await db.flightReview.updateMany({ where: { flightKey: key }, data: { resolved: true } });
    tick = await keeperTick();
    const after = await db.simLp.findUnique({ where: { owner: "test-budget-lp" } });
    check("setelah cek manual selesai: keeper membayar penarikan", tick.some((l) => l.action === "withdraw_lp") && Number(after?.pendingShares) === 0, {
      actions: tick.map((l) => l.action),
      pending: Number(after?.pendingShares),
    });
    // Tarik sendiri (pemilik, bukan keeper): harga kasus terburuk selama ada santunan terkunci, sama dengan program.
    const { withdrawCooldownSec } = await import("../src/lib/config");
    const dep2 = await simLedger.deposit("test-budget-lp", 10_000_000);
    await simLedger.requestWithdraw("test-budget-lp", dep2.shares);
    await db.simLp.update({ where: { owner: "test-budget-lp" }, data: { unlockAt: new Date(Date.now() - 2 * withdrawCooldownSec() * 1000 - 60_000) } });
    await db.simPool.update({ where: { id: 1 }, data: { locked: { increment: BigInt(payout) } } });
    const ps = (await db.simPool.findUnique({ where: { id: 1 } }))!;
    const worst = Math.floor((dep2.shares * Number(ps.totalAssets - ps.locked)) / Number(ps.totalShares));
    const navValue = Math.floor((dep2.shares * Number(ps.totalAssets - ps.unearned)) / Number(ps.totalShares));
    const self = await simLedger.withdraw("test-budget-lp");
    check("tarik sendiri tanpa keeper: dihargai kasus terburuk (dana bebas), bukan nilai share", self.amount === worst && worst < navValue, { got: self.amount, worst, nav: navValue });

    await db.simPolicy.deleteMany({ where: { flightKey: key } });
    await db.simFlight.deleteMany({ where: { flightKey: key } });

    // Cadangan kuota keeper: pencarian publik berhenti lebih awal, keeper tetap bisa memanggil
    const { airlabsSource } = await import("../src/lib/flights/providers");
    const { QuotaExceeded } = await import("../src/lib/quota");
    process.env.AIRLABS_MAX_PER_DAY = "3";
    process.env.AIRLABS_KEEPER_RESERVE = "2";
    await db.apiUsage.deleteMany({ where: { provider: "airlabs", day: today } });
    s = snap();
    await findFlight("GA997", today); // publik: 1 dari plafon publik 1
    let publicBlocked = false;
    try {
      await findFlight("GA996", today);
    } catch (e) {
      publicBlocked = e instanceof QuotaExceeded;
    }
    const kept = await airlabsSource.getFlight("GA999", today, { live: true, purpose: "keeper" });
    check("kuota publik habis, keeper tetap dapat data dari cadangan", publicBlocked && !!kept && diff(s).airlabs === 2, { publicBlocked, keeper: !!kept, calls: diff(s) });

    // Batas harian 0: tidak ada panggilan; pencarian melaporkan kuota habis (bukan "tidak ditemukan")
    process.env.AIRLABS_MAX_PER_DAY = "0";
    process.env.AVIATIONSTACK_MAX_PER_DAY = "0";
    await db.flightCache.deleteMany({ where: { flightKey: key } });
    s = snap();
    let quotaErr = false;
    try {
      await findFlight("GA999", today);
    } catch (e) {
      quotaErr = e instanceof QuotaExceeded;
    }
    check("batas harian 0: tidak ada panggilan, pencarian tahu kuota habis", diff(s).airlabs + diff(s).aviationstack === 0 && quotaErr, diff(s));
  } finally {
    await cleanup();
    for (const o of othersPending) await db.simLp.update({ where: { owner: o.owner }, data: { unlockAt: o.unlockAt } });
    if (poolBefore) {
      const { locked, totalAssets, totalShares, unearned, premiumsTotal, payoutsTotal } = poolBefore;
      await db.simPool.update({ where: { id: 1 }, data: { locked, totalAssets, totalShares, unearned, premiumsTotal, payoutsTotal } });
    }
    // Kembalikan hitungan kuota dan cache harga asli: panggilan tiruan tidak memakai kuota sungguhan.
    await db.apiUsage.deleteMany();
    if (usageBefore.length) await db.apiUsage.createMany({ data: usageBefore });
    await db.apiCache.deleteMany({ where: { key: "cg:solana-candidates" } });
    if (cacheBefore) await db.apiCache.create({ data: { key: cacheBefore.key, value: cacheBefore.value as object, fetchedAt: cacheBefore.fetchedAt } });
    globalThis.fetch = realFetch;
  }
  console.log(failures ? `\n${failures} cek gagal` : "\nSemua cek lolos");
  process.exit(failures ? 1 : 0);
}

main();
