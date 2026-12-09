// Tes parser e-tiket Traveloka dengan email TIRUAN (nama, kode, dan jadwal karangan). Tanpa jaringan, tanpa DB.
//   npm run test:ticket
//
// Susunan HTML-nya meniru email e-tiket Traveloka asli (satu leg, satu penumpang) yang dipakai saat parser ditulis.
// Email asli tidak disimpan di repo karena berisi data pribadi; tanda tangan DKIM-nya dicek manual saat itu.
// Susunan untuk dua leg dan dua penumpang di bawah adalah PERKIRAAN (belum ada contoh aslinya): tes ini
// hanya menjamin parser tidak salah terima kalau susunannya seperti itu.
import { htmlToLines, legKey, matchLeg, parseTraveloka, airlineMatches } from "../src/lib/ticket/traveloka";
import { findBookingCode } from "../src/lib/ticket/parse";
import { verifyTraveloka } from "../src/lib/ticket/verify";

let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}

type Stop = { time: string; day: string; city: string; iata: string; airport: string };
type Leg = { airline: string; dep: Stop; arr: Stop };

const span = (s: string) => `<span style="font-size:15px;color:#444444;font-weight:bold">${s}</span>`;

function legHtml(l: Leg) {
  return `
    <table><tr><td><table><tr>
      <td><img src="https://example.test/logo.png" alt="Flight Logo" /></td>
      <td>${span(`\n   ${l.airline}\n  `)}<br /><span><img src="https://example.test/flight-number.png" alt=""></span></td>
    </tr></table></td></tr></table>
    <table><tr>
      <td><div>\n ${l.dep.time}\n </div><div>${l.dep.day}</div></td>
      <td class="lineBorder"><div>&nbsp;</div></td>
      <td>${span(`${l.dep.city} (${l.dep.iata})`)}<br /><span>\n ${l.dep.airport}\n <br> Terminal 1A\n</span></td>
    </tr><tr>
      <td>${span(`\n ${l.arr.time}\n`)}\n      <span>\n ${l.arr.day}\n</span></td>
      <td>${span(`${l.arr.city} (${l.arr.iata})`)}<br /><span>${l.arr.airport}<br> Terminal Domestic</span></td>
    </tr></table>`;
}

function email(opts: { pnr: string; header: string; summary: string; blocks: string; passengers: string[] }) {
  const pax = opts.passengers
    .map((p) => `<!-- new ancil -->\n<li> ${p}</li><div><div><div> SUB - DPS</div></div><div><div>7 KG Cabin Baggage</div><div>15 KG Baggage</div></div></div>`)
    .join("\n");
  return `<html><head><style>.x{color:red}</style></head><body>
    <h1>Your e-ticket is here!</h1>
    <span>Flight Detail</span>
    <div>
      <table><tr><td><span>Departure Flight</span></td></tr></table>
      <table><tr><td><span>Surabaya - Bali / Denpasar</span></td></tr></table>
      <table><tr><td><span>Airline Booking Code (PNR):</span></td></tr><tr><td><span>${opts.pnr}</span></td></tr></table>
      <table><tr><td><span>${opts.header}</span></td></tr><tr><td><span>
         ${opts.summary}


            (1h 5m, direct)
      </span></td></tr></table>
      ${opts.blocks}
    </div>
    <p>Passenger(s):</p><ol>${pax}</ol>
    <b>Need to change your booking details? It's quick &amp; easy!</b><br/>
    <p>4 passengers, 4 baggages</p>
  </body></html>`;
}

const SUB: Omit<Stop, "time" | "day"> = { city: "Surabaya", iata: "SUB", airport: "Juanda" };
const DPS: Omit<Stop, "time" | "day"> = { city: "Bali / Denpasar", iata: "DPS", airport: "Ngurah Rai International Airport" };
const CGK: Omit<Stop, "time" | "day"> = { city: "Jakarta", iata: "CGK", airport: "Soekarno Hatta International Airport" };
const KUL: Omit<Stop, "time" | "day"> = { city: "Kuala Lumpur", iata: "KUL", airport: "Kuala Lumpur International Airport" };
const HND: Omit<Stop, "time" | "day"> = { city: "Tokyo", iata: "HND", airport: "Haneda International Airport" };

// 25 Mei 2026 = Senin. SUB = WIB (UTC+7).
const single = email({
  pnr: "ZX9Q4T",
  header: "Monday, 25 May 2026",
  summary: "16:45 - 18:50",
  blocks: legHtml({ airline: "Citilink", dep: { ...SUB, time: "16:45", day: "Mon" }, arr: { ...DPS, time: "18:50", day: "Mon" } }),
  passengers: ["BUDI SANTOSO PRATAMA (Adult) (Male)"],
});
const flight = { flightKey: "QG698-2026-05-25", flightNumber: "QG698", date: "2026-05-25", origin: "SUB", destination: "DPS", scheduledDep: new Date("2026-05-25T09:45:00Z") };
const mail = (html: string, subject = "[Traveloka] Your Citilink E-ticket - Booking ID 1000000000") => ({ subject, html, text: undefined });
const from = { issuer: "Traveloka", domain: "traveloka.com" };

// --- susunan asli: satu leg, satu penumpang
{
  const lines = htmlToLines(single);
  check("htmlToLines: satu sel = satu baris, style dan komentar dibuang", lines.includes("16:45 - 18:50 (1h 5m, direct)") && lines.includes("Citilink") && !lines.some((l) => /color:red|new ancil/.test(l)), lines.slice(0, 12));
  const t = parseTraveloka(single);
  check("satu leg terbaca", t?.legs.length === 1 && t.legs[0].origin === "SUB" && t.legs[0].destination === "DPS" && t.legs[0].date === "2026-05-25" && t.legs[0].depTime === "16:45", t?.legs);
  check("kode booking dari baris setelah label", t?.legs[0].bookingCode === "ZX9Q4T", t?.legs[0]?.bookingCode);
  check("satu penumpang, teks promo tidak ikut", t?.passengers.length === 1 && t.passengers[0] === "BUDI SANTOSO PRATAMA", t?.passengers);

  const ok = verifyTraveloka(mail(single), flight, from);
  check("penerbangan yang benar diterima", ok.ok, ok);
  const retimed = verifyTraveloka(mail(single), { ...flight, scheduledDep: new Date("2026-05-25T10:00:00Z") }, from);
  check("jadwal bergeser 15 menit tetap diterima", retimed.ok, retimed);
  check("bergeser 40 menit ditolak", !verifyTraveloka(mail(single), { ...flight, scheduledDep: new Date("2026-05-25T10:25:00Z") }, from).ok);
  check("hari berikutnya ditolak", !verifyTraveloka(mail(single), { ...flight, scheduledDep: new Date("2026-05-26T09:45:00Z") }, from).ok);
  check("rute terbalik ditolak", !verifyTraveloka(mail(single), { ...flight, origin: "DPS", destination: "SUB" }, from).ok);
  check("maskapai lain di jadwal yang sama ditolak", !verifyTraveloka(mail(single), { ...flight, flightNumber: "JT920", flightKey: "JT920-2026-05-25" }, from).ok);
  check("bandara tanpa zona waktu ditolak, bukan ditebak", !verifyTraveloka(mail(single), { ...flight, origin: "XXX" }, from).ok);
  check("email Traveloka yang bukan e-tiket ditolak", !verifyTraveloka(mail(single, "[Traveloka] Payment receipt"), flight, from).ok);

  const other = verifyTraveloka(mail(single), { ...flight, flightNumber: "QG690", flightKey: "QG690-2026-05-25" }, from);
  check("hash tidak bergantung pada nomor penerbangan pilihan: satu leg = satu polis", ok.ok && other.ok && ok.ticketHash === other.ticketHash);
  const demoMirror = verifyTraveloka(mail(single), { ...flight, flightNumber: "ZZ123", flightKey: "ZZ123-2026-05-25", mirrorOf: "JT920" }, from);
  check("demo tiruan: maskapai dicek dari nomor aslinya", !demoMirror.ok, demoMirror);
}

// --- susunan yang ditolak
{
  check("tanpa kode booking → tidak terbaca", parseTraveloka(single.replace("ZX9Q4T", "")) === null);
  check("nama hari tidak cocok dengan tanggal → tidak terbaca", parseTraveloka(single.replace("Monday, 25 May 2026", "Friday, 25 May 2026")) === null);
  check("tanpa daftar penumpang → tidak terbaca", parseTraveloka(single.replace("Passenger(s):", "Travellers")) === null);
  check("bukan email e-tiket → tidak terbaca", parseTraveloka("<html><body><p>Hello</p></body></html>") === null);
}

// --- PERKIRAAN: dua penumpang
{
  const two = email({
    pnr: "ZX9Q4T",
    header: "Monday, 25 May 2026",
    summary: "16:45 - 18:50",
    blocks: legHtml({ airline: "Citilink", dep: { ...SUB, time: "16:45", day: "Mon" }, arr: { ...DPS, time: "18:50", day: "Mon" } }),
    passengers: ["BUDI SANTOSO PRATAMA (Adult) (Male)", "SITI RAHAYU (Adult) (Female)"],
  });
  const ask = verifyTraveloka(mail(two), flight, from);
  check("dua penumpang: minta pilih dulu, nama tersamar", !ask.ok && ask.choosePassenger?.length === 2 && !ask.choosePassenger.join(" ").includes("BUDI"), ask);
  const a = verifyTraveloka(mail(two), flight, from, 0);
  const b = verifyTraveloka(mail(two), flight, from, 1);
  check("tiap penumpang punya hash sendiri", a.ok && b.ok && a.ticketHash !== b.ticketHash);
  check("indeks penumpang di luar daftar ditolak", !verifyTraveloka(mail(two), flight, from, 5).ok);
}

// --- PERKIRAAN: dua leg (transit), berangkat di hari berbeda
{
  const l1: Leg = { airline: "AirAsia Berhad (Malaysia)", dep: { ...CGK, time: "20:50", day: "Mon" }, arr: { ...KUL, time: "23:55", day: "Mon" } };
  const l2: Leg = { airline: "AirAsia X", dep: { ...KUL, time: "14:10", day: "Tue" }, arr: { ...HND, time: "22:35", day: "Tue" } };
  const oneHeader = email({ pnr: "ZX9Q4T", header: "Monday, 13 April 2026", summary: "20:50 - 22:35", blocks: legHtml(l1) + "<div>Stop in Kuala Lumpur 14h 15m</div>" + legHtml(l2), passengers: ["BUDI SANTOSO (Adult) (Male)"] });
  const t1 = parseTraveloka(oneHeader);
  check("dua leg, satu kepala tanggal: leg kedua memakai nama hari di samping jam", t1?.legs.length === 2 && t1.legs[1].date === "2026-04-14" && t1.legs[1].origin === "KUL" && t1.legs[1].destination === "HND", t1?.legs);

  const perLeg = email({
    pnr: "ZX9Q4T",
    header: "Monday, 13 April 2026",
    summary: "20:50 - 23:55",
    blocks: legHtml(l1) + "<table><tr><td><span>Tuesday, 14 April 2026</span></td></tr></table>" + legHtml(l2),
    passengers: ["BUDI SANTOSO (Adult) (Male)"],
  });
  const t2 = parseTraveloka(perLeg);
  check("dua leg, kepala tanggal per leg", t2?.legs.length === 2 && t2.legs[0].date === "2026-04-13" && t2.legs[1].date === "2026-04-14", t2?.legs);

  // KUL = UTC+8: 14:10 setempat = 06:10 UTC.
  const d7 = { origin: "KUL", destination: "HND", scheduledDep: new Date("2026-04-14T06:10:00Z") };
  const leg = t1 && matchLeg(t1, d7);
  check("leg kedua cocok dengan D7522, leg pertama tidak", !!leg && leg.origin === "KUL" && legKey(leg) === "traveloka:KUL-HND:2026-04-14T14:10", leg);
  check("nama maskapai leg kedua tidak tertukar dengan leg pertama", !!leg && airlineMatches(leg, "D7522") && !airlineMatches(leg, "QG522"));
  check("CGK→HND (bukan leg mana pun) tidak cocok", !!t1 && matchLeg(t1, { origin: "CGK", destination: "HND", scheduledDep: new Date("2026-04-13T13:50:00Z") }) === null);
}

// Parser umum (penerbit selain Traveloka): kode booking.
{
  check("kode setelah label biasa", findBookingCode("Booking Code: AB12CD") === "AB12CD");
  check("label 'Airline Booking Code (PNR)' dengan kode di baris berikutnya", findBookingCode("Airline Booking Code (PNR)\nZX9KQ2\n") === "ZX9KQ2");
  check("kata biasa setelah PNR bukan kode", findBookingCode("Your PNR number is shown below. Kode Booking: QW3RT7") === "QW3RT7");
  check("tanpa kode huruf besar: tidak ada hasil", findBookingCode("please keep your booking reference secret") === null);
}

console.log(failed ? `\n${failed} cek gagal` : "\nsemua cek lolos");
process.exit(failed ? 1 : 0);
