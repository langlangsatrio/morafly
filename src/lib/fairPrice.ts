// "Fair price" sebuah cover = santunan × peluang telat menurut harga kita (pricedOdds). Listing di bawahnya
// ditampilkan sebagai "Good deal". Dipakai halaman polis, Market (termasuk saringan "Good deals"), dan landing,
// supaya label dan saringannya selalu sepakat. Satuannya bebas (mikro-USDC atau USDC), asal sama.

export const fairPrice = (payout: number, odds: number) => payout * odds;

export function vsFair(price: number, fair: number) {
  const n = fair > 0 ? Math.round(Math.abs(price / fair - 1) * 100) : 0;
  // Selisih di bawah 1% dibulatkan jadi "at fair price", dan itu bukan "Good deal".
  const cheap = price < fair && n >= 1;
  return { cheap, text: n === 0 ? "at fair price" : price < fair ? `${n}% under fair price` : `${n}% over fair price` };
}
