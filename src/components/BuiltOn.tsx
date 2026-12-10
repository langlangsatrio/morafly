/* eslint-disable @next/next/no-img-element */

// Logo layanan yang benar-benar dipakai aplikasi, dari sumber resmi masing-masing (public/brand/):
// Solana (brand kit Solana Foundation, versi warna untuk latar terang), CoinGecko (Brand Kit), AirLabs (airlabs.co),
// aviationstack (hanya ikon resmi yang tersedia, jadi namanya ditulis di sebelahnya). Anchor tidak ditampilkan (permintaan user).
// Ukuran ditulis eksplisit (lebar = tinggi × rasio viewBox): SVG AirLabs punya atribut width/height dengan rasio lain.
//
// Diam: semua abu-abu supaya strip seragam. Disorot (hover): warna asli logonya muncul.
// - `mono`: bentuk logo asli dengan semua warna diganti satu abu-abu (#958d90); saat hover dipudarkan ke versi berwarna.
// - Tanpa `mono` (CoinGecko): logo berwarna diabu-abukan dengan filter CSS, karena versi mono-nya kehilangan detail
//   wajah gecko. Saat hover filternya dilepas.
// HP (< md): hanya Solana dan CoinGecko, satu baris, diperkecil 75% (lewat --s) supaya muat berdua di layar 320px.
// Label teks di sebelah ikon adalah bagian dari logo (logotype: WCAG mengecualikannya dari syarat kontras), jadi
// disembunyikan dari pembaca layar; nama logonya dibacakan lewat alt gambar.
// Catatan: pedoman brand Solana sebenarnya tidak menganjurkan logo diwarnai ulang (abu-abu hanya saat diam).
const LOGOS: { name: string; color: string; mono?: string; w: number; h: number; label?: string; labelHover?: string; desktopOnly?: boolean }[] = [
  { name: "Solana", color: "/brand/solana-logotype.svg", mono: "/brand/solana-logotype-mono.svg", w: 160, h: 24 },
  { name: "CoinGecko", color: "/brand/coingecko-lockup.svg", w: 155, h: 34 },
  { name: "AirLabs", color: "/brand/airlabs-logo.svg", mono: "/brand/airlabs-logo-mono.svg", w: 161, h: 25, desktopOnly: true },
  {
    name: "aviationstack",
    color: "/brand/aviationstack-icon.svg",
    mono: "/brand/aviationstack-icon-mono.svg",
    w: 29,
    h: 26,
    label: "aviationstack",
    labelHover: "group-hover:text-[#27344a]", // warna ikon aslinya
    desktopOnly: true,
  },
];

const FADE = "absolute inset-0 h-full w-full transition duration-300";

export function BuiltOnLogos({ className = "" }: { className?: string }) {
  return (
    <ul className={`flex items-center justify-center gap-x-8 [--s:0.75] md:flex-wrap md:gap-x-14 md:gap-y-6 md:[--s:1] ${className}`}>
      {LOGOS.map((l) => (
        <li key={l.name} className={`group items-center gap-2 ${l.desktopOnly ? "hidden md:flex" : "flex"}`}>
          <span className="relative block shrink-0" style={{ width: `calc(${l.w}px * var(--s))`, height: `calc(${l.h}px * var(--s))` }}>
            {l.mono ? (
              <>
                <img src={l.mono} alt={l.name} width={l.w} height={l.h} className={`${FADE} group-hover:opacity-0`} />
                <img src={l.color} alt="" aria-hidden="true" width={l.w} height={l.h} className={`${FADE} opacity-0 group-hover:opacity-100`} />
              </>
            ) : (
              <img
                src={l.color}
                alt={l.name}
                width={l.w}
                height={l.h}
                className={`${FADE} opacity-[0.48] brightness-75 grayscale group-hover:opacity-100 group-hover:brightness-100 group-hover:grayscale-0`}
              />
            )}
          </span>
          {l.label && (
            <span aria-hidden="true" className={`text-[20px] font-semibold tracking-[-0.01em] text-[#958d90] transition-colors duration-300 ${l.labelHover ?? ""}`}>
              {l.label}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
