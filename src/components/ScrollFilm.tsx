"use client";

// Hero sinematik yang digerakkan scroll (cara Apple): klip Veo "maju ke jendela pesawat" dipecah jadi frame WebP
// di /public/hero/window, lalu frame yang digambar di canvas dipilih dari posisi scroll. Scroll mundur = film mundur.
// Headline dipecah ke sudut-sudut layar (pola referensi AERIVE): saat di-scroll, potongannya bergeser keluar
// sementara kamera masuk lewat jendela, lalu layar memudar ke warna kanvas dan konten biasa menyambung.

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { TokenCoin, useTokens } from "./landing";

const DIR = "/hero/window";
// Zoom ke jendela di frame-frame terakhir; titik tengah kaca jendela di frame terakhir (0..1 gambar).
const ZOOM_FRAMES = 34;
const ZOOM_MAX = 2.9; // kaca jendela memenuhi layar
const WIN_X = 0.535;
const WIN_Y = 0.5;

// Token yang berganti di headline (sama dengan hero lama). Lebar dibatasi ≤6 huruf supaya baris stabil.
const HERO_TOKENS = ["BONK", "WIF", "JUP", "POPCAT", "SOL"];
const TICK_MS = 2400;
// Seberapa cepat progres yang digambar mengejar posisi scroll (per frame layar, 0..1). Lebih kecil = lebih halus.
const SMOOTH = 0.12;

const frameUrl = (i: number) => `${DIR}/${String(i + 1).padStart(3, "0")}.webp`;
// 0..1 di dalam rentang [a, b], dijepit.
const seg = (p: number, a: number, b: number) => Math.min(1, Math.max(0, (p - a) / (b - a)));
const ease = (t: number) => t * t * (3 - 2 * t);

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const prefersReducedMotion = () => window.matchMedia(REDUCED_MOTION).matches;
function subscribeReducedMotion(onChange: () => void) {
  const mq = window.matchMedia(REDUCED_MOTION);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function ScrollFilm({ frames }: { frames: number }) {
  const wrap = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const images = useRef<HTMLImageElement[]>([]);
  const lastP = useRef(0);
  const [p, setP] = useState(0);
  const reduced = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);

  const { tokens } = useTokens();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), TICK_MS);
    return () => clearInterval(t);
  }, []);
  const symbol = HERO_TOKENS[tick % HERO_TOKENS.length];
  const imageUrl = tokens.find((t) => t.symbol === symbol)?.imageUrl ?? null;

  // Frame yang belum termuat diganti frame terdekat yang sudah ada.
  function pick(i: number): HTMLImageElement | null {
    const list = images.current;
    for (let d = 0; d < list.length; d++) {
      const a = list[i - d];
      if (a?.complete && a.naturalWidth) return a;
      const b = list[i + d];
      if (b?.complete && b.naturalWidth) return b;
    }
    return null;
  }

  function draw(progress: number) {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    // Film memakai 0–90% scroll; 10% terakhir menahan frame akhir sebelum section lepas dan ikut ter-scroll.
    const f = seg(progress, 0, 0.9) * (frames - 1);
    const img = pick(Math.round(f));
    if (!img) return;
    const zt = Math.pow(seg(f, frames - ZOOM_FRAMES, frames - 1), 2); // 0 → 1 selama zoom
    const zoom = 1 + (ZOOM_MAX - 1) * zt;
    // Titik pusat bergeser dari tengah gambar ke tengah kaca jendela seiring zoom.
    const cx = 0.5 + (WIN_X - 0.5) * zt;
    const cy = 0.5 + (WIN_Y - 0.5) * zt;
    // "object-fit: cover". Posisi dijepit supaya gambar selalu menutup seluruh canvas:
    // tanpa ini, tepi yang tidak tertutup menampilkan sisa frame sebelumnya (pita rusak di kanan).
    const w = cv.width;
    const h = cv.height;
    const sc = Math.max(w / img.naturalWidth, h / img.naturalHeight) * zoom;
    const dw = img.naturalWidth * sc;
    const dh = img.naturalHeight * sc;
    const dx = Math.min(0, Math.max(w - dw, w / 2 - dw * cx));
    const dy = Math.min(0, Math.max(h - dh, h / 2 - dh * cy));
    ctx.drawImage(img, dx, dy, dw, dh);
  }

  // Muat semua frame berurutan; tiap frame yang selesai menggambar ulang posisi sekarang.
  useEffect(() => {
    images.current = Array.from({ length: frames }, (_, i) => {
      const img = new Image();
      img.decoding = "async";
      img.src = frameUrl(i);
      img.onload = () => draw(lastP.current);
      return img;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames]);

  // Ukuran canvas mengikuti layar × devicePixelRatio (dibatasi 2).
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = Math.round(cv.clientWidth * dpr);
      cv.height = Math.round(cv.clientHeight * dpr);
      draw(lastP.current);
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  // Posisi scroll → progres target 0..1 di dalam section. Progres yang digambar mengejar target dengan easing
  // per frame layar, jadi satu putaran roda mouse (lompatan ~100px) tetap terlihat sebagai gerak halus.
  useEffect(() => {
    if (reduced) return;
    let raf = 0;
    let target = 0;
    const read = () => {
      const el = wrap.current;
      if (!el) return 0;
      const span = el.offsetHeight - window.innerHeight;
      return span > 0 ? Math.min(1, Math.max(0, -el.getBoundingClientRect().top / span)) : 0;
    };
    const step = () => {
      const cur = lastP.current;
      const d = target - cur;
      const next = Math.abs(d) < 0.0005 ? target : cur + d * SMOOTH;
      lastP.current = next;
      draw(next);
      setP(next);
      heroFlag(next);
      raf = next === target ? 0 : requestAnimationFrame(step);
    };
    const on = () => {
      target = read();
      heroFlag(target);
      if (!raf) raf = requestAnimationFrame(step);
    };
    // Navbar disembunyikan selama film masih menempel di layar (lihat html[data-hero-film] di globals.css).
    const heroFlag = (v: number) => {
      const el = wrap.current;
      const pinned = v < 1 || (el ? el.getBoundingClientRect().bottom > window.innerHeight * 0.5 : false);
      if (pinned) document.documentElement.dataset.heroFilm = "";
      else delete document.documentElement.dataset.heroFilm;
    };
    // Posisi awal (misalnya setelah reload di tengah halaman) langsung dipakai, tanpa animasi.
    target = read();
    lastP.current = target;
    draw(target);
    setP(target);
    heroFlag(target);
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      cancelAnimationFrame(raf);
      delete document.documentElement.dataset.heroFilm;
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  // Potongan headline bergeser keluar (kiri ke kiri, kanan ke kanan) dan memudar saat kamera maju.
  const out = ease(seg(p, 0.03, 0.42));
  const small = 1 - seg(p, 0.02, 0.1); // kalimat kecil dan tombol hilang lebih dulu
  // Memudar ke kanvas di 78–88%. Konten berikutnya masuk layar di ~88% (margin negatif "Built on" di page.tsx).
  // Tepi bawah melembut ke warna kanvas menjelang akhir, supaya sambungan ke konten di bawahnya tidak memotong.
  const seam = seg(p, 0.7, 1);
  const piece = (dir: -1 | 1) => ({
    opacity: 1 - out,
    transform: `translateX(${dir * out * 18}vw)`,
    filter: out > 0.01 ? `blur(${out * 6}px)` : undefined,
  });

  return (
    <section
      ref={wrap}
      // Full-bleed: keluar dari kolom max-w-6xl milik <main>.
      className={`relative left-1/2 w-screen -translate-x-1/2 ${reduced ? "h-[100svh]" : "h-[380svh]"}`}
    >
      <h1 className="sr-only">Onchain flight delay protection, settled in the token you pick.</h1>
      <div className="sticky top-0 h-[100svh] overflow-hidden bg-[#1a1410]">
        {reduced ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={frameUrl(0)} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden />
        )}
        {/* Lapisan gelap tipis selama teks putih tampil. */}
        <div className="pointer-events-none absolute inset-0 bg-black" style={{ opacity: 0.22 * (1 - out) }} aria-hidden />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[40svh] bg-linear-to-b from-transparent to-canvas" style={{ opacity: seam }} aria-hidden />

        <div className="absolute inset-0 mx-auto flex max-w-[1400px] flex-col justify-between px-5 pb-8 pt-[96px] text-white sm:px-10 sm:pb-12 sm:pt-[120px]">
          {/* Kiri atas */}
          <p aria-hidden className="display text-[length:clamp(40px,10.5vw,64px)] leading-[1.02] sm:text-[length:clamp(44px,4.9vw,96px)]" style={piece(-1)}>
            Onchain flight
            <br />
            delay protection—
          </p>

          <div className="flex flex-col gap-8 sm:flex-row-reverse sm:items-end sm:justify-between">
            {/* Kanan bawah */}
            <p aria-hidden className="display self-end text-right text-[length:clamp(40px,10.5vw,64px)] leading-[1.02] sm:text-[length:clamp(44px,4.9vw,96px)]" style={piece(1)}>
              settled in
              <br />
              <span key={symbol} className="cycler-in inline-flex items-baseline whitespace-nowrap">
                <TokenCoin symbol={symbol} imageUrl={imageUrl} />
                {symbol}.
              </span>
            </p>

            {/* Kiri bawah: kalimat kecil dan tombol */}
            <div className="max-w-sm" style={{ opacity: small, pointerEvents: small > 0.5 ? "auto" : "none" }}>
              <p className="text-[15px] leading-relaxed text-white/80">
                Cover your flight onchain. Delayed 60+ minutes or cancelled? Get paid automatically in your favorite token.
              </p>
              <div className="mt-5 flex flex-wrap gap-3">
                <Link href="/buy" className="btn-ink inline-flex h-11 items-center gap-2 rounded-full px-5 text-[15px] font-medium transition-all duration-300">
                  Cover my flight <span aria-hidden>→</span>
                </Link>
                <Link
                  href="/pool"
                  className="inline-flex h-11 items-center rounded-full border border-white/35 px-5 text-[15px] font-medium text-white transition-colors duration-300 hover:bg-white/10"
                >
                  Provide liquidity
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
