/* eslint-disable @next/next/no-img-element */

// Logo layanan yang benar-benar dipakai aplikasi, dari sumber resmi masing-masing (public/brand/):
// Solana (brand kit Solana Foundation, versi warna untuk latar terang), CoinGecko (Brand Kit), AirLabs (airlabs.co),
// Anchor dan aviationstack (hanya ikon resmi yang tersedia, jadi namanya ditulis di sebelahnya).
// Ukuran ditulis eksplisit (lebar = tinggi × rasio viewBox): SVG AirLabs punya atribut width/height dengan rasio lain.
// Versi *-mono: bentuk logo asli, semua warna diganti satu abu-abu (#958d90) supaya strip seragam; bagian putih tetap putih.
// Label teks di sebelah ikon adalah bagian dari logo (logotype: WCAG mengecualikannya dari syarat kontras), jadi
// disembunyikan dari pembaca layar; nama logonya dibacakan lewat alt gambar.
// Catatan: pedoman brand Solana sebenarnya tidak menganjurkan logo diwarnai ulang (versi berwarna masih ada di public/brand/).
const LOGOS: { name: string; src: string; w: number; h: number; label?: string }[] = [
  { name: "Solana", src: "/brand/solana-logotype-mono.svg", w: 160, h: 24 },
  { name: "CoinGecko", src: "/brand/coingecko-lockup-mono.svg", w: 155, h: 34 },
  { name: "Anchor", src: "/brand/anchor-icon-mono.png", w: 30, h: 30, label: "Anchor" },
  { name: "AirLabs", src: "/brand/airlabs-logo-mono.svg", w: 161, h: 25 },
  { name: "aviationstack", src: "/brand/aviationstack-icon-mono.svg", w: 29, h: 26, label: "aviationstack" },
];

export function BuiltOnLogos({ className = "" }: { className?: string }) {
  return (
    <ul className={`flex flex-wrap items-center justify-center gap-x-14 gap-y-6 ${className}`}>
      {LOGOS.map((l) => (
        <li key={l.name} className="flex items-center gap-2">
          <img src={l.src} alt={l.name} width={l.w} height={l.h} style={{ height: l.h, width: l.w }} />
          {l.label && <span aria-hidden="true" className="text-[20px] font-semibold tracking-[-0.01em]" style={{ color: "#958d90" }}>{l.label}</span>}
        </li>
      ))}
    </ul>
  );
}
