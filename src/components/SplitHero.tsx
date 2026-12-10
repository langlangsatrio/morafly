"use client";

// Hero homepage: split layar (pola referensi "Baked"). Kiri: headline, kalimat, dua tombol di latar terang.
// Kanan: foto langit dengan ilustrasi alur: badge "penerbangan telat" → garis → kartu payout.
// Kotak-kotaknya tetap; yang berganti hanya tulisannya. Satu putaran: tulisan badge menggulung ke skenario
// berikutnya → titik turun sekali di garis → begitu titik sampai, payout, token, dan token di headline ikut berganti.

import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { fmtToken, fmtUsdPrice } from "@/lib/client";
import { TokenCoin, useTokens } from "./landing";
import { useInView } from "./Spotlight";
import { TokenBadge } from "./ui";

// Contoh skenario (bukan data penerbangan asli), rute internasional. Payout ≤ 100 USDC sesuai batas per polis.
const SCENARIOS = [
  { flight: "BA117", from: ["LHR", "🇬🇧"], to: ["JFK", "🇺🇸"], late: 72, payout: 50, token: "BONK" },
  { flight: "SQ322", from: ["SIN", "🇸🇬"], to: ["CDG", "🇫🇷"], late: 95, payout: 40, token: "WIF" },
  { flight: "LH400", from: ["FRA", "🇩🇪"], to: ["JFK", "🇺🇸"], late: 84, payout: 80, token: "JUP" },
  { flight: "AF276", from: ["CDG", "🇫🇷"], to: ["HND", "🇯🇵"], late: 61, payout: 30, token: "POPCAT" },
  { flight: "EK202", from: ["DXB", "🇦🇪"], to: ["SYD", "🇦🇺"], late: null, payout: 100, token: "SOL" },
  { flight: "UA837", from: ["SFO", "🇺🇸"], to: ["NRT", "🇯🇵"], late: 118, payout: 60, token: "WIF" },
  { flight: "CX888", from: ["HKG", "🇭🇰"], to: ["YVR", "🇨🇦"], late: 66, payout: 45, token: "BONK" },
  { flight: "SQ938", from: ["DPS", "🇮🇩"], to: ["SIN", "🇸🇬"], late: 90, payout: 70, token: "JUP" },
] as const;

// Token terpanjang di skenario. Headline memesan ruang selebar token ini, jadi baris tidak berubah saat token berganti.
const LONGEST_TOKEN = SCENARIOS.reduce((a, s) => (s.token.length > a.length ? s.token : a), "");

// Waktu dalam satu putaran (ms sejak tulisan badge berganti).
const DROP_AT = 400; // titik mulai turun setelah tulisan badge selesai menggulung (.roll-in 0.42s)
const CARD_AT = 1100; // titik sampai di kartu (durasi .drop-once 0.7s)
const CYCLE = 3400; // skenario berikutnya: payout baru terbaca ±2 detik lalu langsung ganti
const FIRST_LEAD = 500; // putaran pertama menunggu animasi masuk (.animate-rise) selesai

// Margin kiri/kanan hero, sama dengan margin navbar homepage di ui.tsx (≈ huruf "i" pada "Flight" di layar 1800px).
const GUTTER = "clamp(24px,7.8vw,144px)";

export function SplitHero() {
  const { tokens } = useTokens();
  const [b, setB] = useState(0); // skenario di badge
  const [c, setC] = useState(0); // skenario di kartu payout dan headline
  const [drop, setDrop] = useState(0); // tiap angka baru = satu titik turun
  const first = useRef(true);
  const box = useRef<HTMLElement>(null);
  const inView = useInView(box);

  useEffect(() => {
    if (!inView) return;
    const lead = first.current ? FIRST_LEAD : 0;
    first.current = false;
    const t = [
      setTimeout(() => setDrop((d) => d + 1), lead + DROP_AT),
      setTimeout(() => setC(b), lead + CARD_AT),
      setTimeout(() => setB((x) => (x + 1) % SCENARIOS.length), lead + CYCLE),
    ];
    return () => t.forEach(clearTimeout);
  }, [b, inView]);

  const sb = SCENARIOS[b];
  const sc = SCENARIOS[c];
  const symbol = sc.token;
  const token = tokens.find((t) => t.symbol === symbol);
  const imageUrl = token?.imageUrl ?? null;

  return (
    // Full-bleed: keluar dari kolom max-w-6xl milik <main>, dan mulai dari tepi atas layar di belakang bar navbar (66px),
    // jadi isinya diberi jarak atas 66px. Di desktop hero + strip logo (120px) pas satu layar.
    // data-hero: navbar (ui.tsx) tetap berupa bar putih penuh selama section ini masih terlihat.
    <section
      ref={box}
      data-hero
      className="relative left-1/2 grid w-screen -translate-x-1/2 xl:h-[min(calc(100svh-120px),946px)] xl:min-h-[666px] xl:grid-cols-[46fr_54fr]"
      style={{ ["--g" as string]: GUTTER }}
    >
      {/* Kiri */}
      <div className="relative flex items-center bg-[#faf6f0] px-6 pb-16 pt-[130px] sm:px-12 xl:pb-0 xl:pl-[var(--g)] xl:pr-12 xl:pt-[66px]">
        <div className="animate-rise max-w-[600px]">
          {/* HP (< sm): tiga baris tetap ("Onchain flight / delay protection— / settled in TOKEN."), dan ukuran huruf
              mengikuti lebar layar supaya baris ketiga dengan token terpanjang (±9.1em) muat: (lebar layar − padding 48px) / 9.6 (cadangan ±2%),
              paling besar 38px. Tanpa ini POPCAT turun ke baris keempat dan halaman melompat tiap token berganti. */}
          <h1 className="display text-[length:min(38px,calc((100vw_-_48px)/9.6))] leading-[1.04] tracking-[-0.02em] sm:text-[length:clamp(38px,3.5vw,64px)]">
            <span className="sr-only">Onchain flight delay protection, settled in the token you pick.</span>
            <span aria-hidden>
              Onchain flight
              <br className="sm:hidden" /> delay protection—
              <br className="sm:hidden" />
              settled in{" "}
              {/* Satu sel grid: pengganjal tak terlihat selebar token terpanjang + token yang sedang tampil. */}
              <span className="inline-grid whitespace-nowrap">
                <span className="invisible inline-flex items-baseline [grid-area:1/1]">
                  <TokenCoin symbol={LONGEST_TOKEN} imageUrl={null} />
                  {LONGEST_TOKEN}.
                </span>
                <span key={symbol} className="cycler-in inline-flex items-baseline [grid-area:1/1]">
                  <TokenCoin symbol={symbol} imageUrl={imageUrl} />
                  {symbol}.
                </span>
              </span>
            </span>
          </h1>
          <p className="mt-6 max-w-[500px] text-[17px] leading-relaxed text-ink/80 sm:text-[18px]">
            Cover your flight onchain. Delayed 60+ minutes or cancelled? Get paid automatically in your favorite token.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/buy" className="inline-flex h-11 items-center rounded-full bg-ink px-6 text-[15px] font-medium text-white transition-opacity duration-300 hover:opacity-90">
              Cover my flight
            </Link>
            <Link
              href="/pool"
              className="inline-flex h-11 items-center rounded-full border border-ink px-6 text-[15px] font-medium text-ink transition-colors duration-300 hover:bg-ink/[0.04]"
            >
              Provide liquidity
            </Link>
          </div>
        </div>
      </div>

      {/* Kanan: foto sebagai latar, ilustrasi di tengah panel. */}
      <div className="relative flex items-center justify-center overflow-hidden px-6 py-16 sm:px-10 xl:pb-8 xl:pt-[98px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/lp2/sky.webp" alt="" className="absolute inset-0 h-full w-full object-cover object-[50%_30%]" />

        <div
          role="img"
          aria-label={`Example: flight ${sc.flight} ${sc.late ? `${sc.late} minutes late` : "cancelled"}, ${sc.payout} USDC paid out in ${symbol}`}
          className="relative flex w-full max-w-[400px] flex-col items-center"
        >
          {/* 1. Penerbangan telat. Lebar kapsul ikut tulisan dengan halus. */}
          <div className="animate-rise flex items-center gap-x-2 whitespace-nowrap rounded-full bg-white py-2 pl-2 pr-3.5 text-[13.5px] text-ink sm:gap-x-2.5 sm:pr-4 sm:text-[15px]">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-flap/15">
              <span className="h-2 w-2 rounded-full bg-flap" />
            </span>
            <span className="flex items-center font-medium">
              <span className="max-sm:hidden">Flight&nbsp;</span>
              <Roll k={b} fit>
                {sb.flight}
              </Roll>
            </span>
            {/* Kode bandara abu-abu tua pekat (mist, bukan ink transparan) supaya emoji bendera tetap penuh warna. */}
            <Roll k={b} fit delay={60} className="text-mist">
              {sb.from[0]} {sb.from[1]} → {sb.to[0]} {sb.to[1]}
            </Roll>
            <Roll k={b} fit delay={120} className="font-medium text-flap">
              {sb.late ? `${sb.late} min late` : "cancelled"}
            </Roll>
          </div>

          {/* 2. Garis; titik turun sekali tiap skenario, membawa kabar telat ke kartu payout. */}
          <div className="animate-rise relative h-20 w-px bg-white/70 [animation-delay:150ms] sm:h-24">
            {drop > 0 && <span key={drop} className="drop-once absolute h-2.5 w-2.5 rounded-full bg-white" />}
          </div>

          {/* 3. Payout: angka berhitung ke nilai baru, baris token menggulung. */}
          <div className="animate-rise w-full rounded-[28px] bg-white p-6 text-ink [animation-delay:300ms]">
            <div className="flex items-center justify-between">
              <p className="micro">Payout sent</p>
              <span className="text-xs text-fog">automatically</span>
            </div>
            <p className="display mt-3 text-[52px] leading-none tabular-nums text-cash">
              <TweenDollars value={sc.payout} />
            </p>
            <div className="mt-5 rounded-2xl bg-canvas p-3">
              <Roll k={c} delay={80} itemClassName="flex w-full items-center gap-3">
                <TokenBadge symbol={symbol} imageUrl={imageUrl} size={28} />
                <span className="min-w-0 flex-1 truncate font-medium tabular-nums">
                  {token ? fmtToken(sc.payout / token.priceUsd) : "···"} {symbol}
                </span>
                {token && <span className="shrink-0 text-xs text-fog">at {fmtUsdPrice(token.priceUsd)}</span>}
              </Roll>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// Teks yang berganti di tempat: isi lama menggulung ke atas, isi baru naik dari bawah, di dalam satu sel yang terpotong.
// `fit`: lebar sel ikut isi baru dengan transisi (dipakai di kapsul badge supaya kapsulnya melebar/menyempit halus).
function Roll({
  k,
  children,
  fit,
  delay = 0,
  className = "",
  itemClassName = "",
}: {
  k: number | string;
  children: ReactNode;
  fit?: boolean;
  delay?: number;
  className?: string;
  itemClassName?: string;
}) {
  const [s, setS] = useState<{ k: number | string; node: ReactNode; prev: { k: number | string; node: ReactNode } | null }>({
    k,
    node: children,
    prev: null,
  });
  if (s.k !== k) setS({ k, node: children, prev: { k: s.k, node: s.node } });

  const cur = useRef<HTMLSpanElement>(null);
  const [w, setW] = useState<number | null>(null);
  useEffect(() => {
    const el = cur.current;
    if (!fit || !el) return;
    const ro = new ResizeObserver(() => setW(el.offsetWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit, k]);

  const item = `[grid-area:1/1] ${fit ? "w-max justify-self-start" : ""} ${itemClassName}`;
  return (
    <span
      className={`${fit ? "inline-grid" : "grid"} -my-1 overflow-hidden py-1 ${className}`}
      style={fit && w !== null ? { width: w, transition: "width 450ms var(--ease-out-soft)" } : undefined}
    >
      {s.prev && (
        <span
          key={`p${s.prev.k}`}
          aria-hidden
          className={`roll-out ${item}`}
          style={{ animationDelay: `${delay}ms` }}
          onAnimationEnd={() => setS((x) => ({ ...x, prev: null }))}
        >
          {s.prev.node}
        </span>
      )}
      <span key={`c${k}`} ref={cur} className={`${s.prev ? "roll-in" : ""} ${item}`} style={s.prev ? { animationDelay: `${delay}ms` } : undefined}>
        {children}
      </span>
    </span>
  );
}

// Angka yang berhitung halus ke nilai baru (ease-out ~0.7 s); langsung lompat bila pengguna minta gerak dikurangi.
// Angka payout yang berhitung ke nilai baru; komponen sendiri supaya render ulang per frame tidak menyentuh hero.
function TweenDollars({ value }: { value: number }) {
  const v = useTween(value, 450);
  return <>+${Math.round(v)}.00</>;
}

function useTween(target: number, ms = 700) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = from.current;
    if (start === target) return;
    const dur = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = dur ? Math.min(1, (t - t0) / dur) : 1;
      const x = start + (target - start) * (1 - Math.pow(1 - p, 3));
      from.current = x;
      setV(x);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}
