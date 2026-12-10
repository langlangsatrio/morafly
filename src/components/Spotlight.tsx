"use client";

// Carousel "spotlight" (pola referensi): kartu aktif di tengah ukuran penuh, tetangganya mengecil dan memudar
// di kiri-kanan. Bisa digeser (drag/swipe), kartu samping bisa diklik, panah keyboard kiri/kanan juga jalan.
// Index dipegang induk; useAutoplay memajukan index sendiri dan berhenti selama kursor/fokus ada di carousel.

import { type RefObject, useEffect, useRef, useState, type ReactNode } from "react";

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

// true selama elemen (kurang lebih) terlihat di layar. Dipakai untuk menghentikan animasi otomatis yang tidak sedang
// dilihat: tanpa ini, hero dan carousel terus berganti (render, layout, repaint) walau pengunjung sudah scroll jauh,
// dan kerja itu ikut membebani scroll di HP. Sebelum IntersectionObserver melapor, dianggap terlihat.
export function useInView(ref: RefObject<Element | null>, rootMargin = "100px 0px") {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { rootMargin });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, rootMargin]);
  return inView;
}

// Index berikutnya tiap `ms`; hitungan diulang setiap index berubah (termasuk karena diklik).
export function useAutoplay(n: number, ms: number, index: number, setIndex: (i: number) => void, paused: boolean) {
  useEffect(() => {
    if (paused || n < 2) return;
    const t = setTimeout(() => setIndex((index + 1) % n), ms);
    return () => clearTimeout(t);
  }, [n, ms, index, setIndex, paused]);
}

// Selisih bertanda terpendek dari index aktif ke i, melingkar (untuk 3 kartu: -1, 0, 1).
function offset(i: number, index: number, n: number) {
  let d = (((i - index) % n) + n) % n;
  if (d > n / 2) d -= n;
  return d;
}

export function Spotlight({
  items,
  index,
  onChange,
  onHover,
  step = 0.74,
  sideScale = 0.84,
  sideOpacity = 0.5,
  label,
  className = "",
  itemClassName = "",
}: {
  items: ReactNode[];
  index: number;
  onChange: (i: number) => void;
  onHover?: (hovering: boolean) => void;
  // Jarak antar pusat kartu, dalam lebar kartu.
  step?: number;
  sideScale?: number;
  sideOpacity?: number;
  label: string;
  className?: string;
  itemClassName?: string;
}) {
  const n = items.length;
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(false);

  const end = () => {
    if (!start.current) return;
    start.current = null;
    setDragging(false);
    if (Math.abs(drag) > 50) onChange((index + (drag < 0 ? 1 : -1) + n) % n);
    setDrag(0);
  };

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
      tabIndex={0}
      className={`relative grid touch-pan-y select-none overflow-x-clip outline-none ${dragging ? "cursor-grabbing" : "cursor-grab"} ${className}`}
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
      onFocus={() => onHover?.(true)}
      onBlur={() => onHover?.(false)}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") onChange((index + 1) % n);
        if (e.key === "ArrowLeft") onChange((index - 1 + n) % n);
      }}
      onPointerDown={(e) => {
        start.current = { x: e.clientX, y: e.clientY };
        moved.current = false;
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const dx = e.clientX - start.current.x;
        if (!dragging && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(e.clientY - start.current.y)) {
          setDragging(true);
          moved.current = true;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }
        if (dragging || moved.current) setDrag(dx);
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {items.map((item, i) => {
        const d = offset(i, index, n);
        const a = Math.abs(d);
        const active = d === 0;
        return (
          <div
            key={i}
            aria-hidden={!active}
            inert={!active}
            // Penanda kartu samping, supaya induk bisa menyembunyikannya lewat CSS (mis. hanya di HP).
            data-side={!active}
            onClickCapture={(e) => {
              // Klik setelah menggeser tidak dihitung; klik kartu samping memindah fokus ke kartu itu.
              if (moved.current || !active) {
                e.preventDefault();
                e.stopPropagation();
              }
              if (!moved.current && !active) onChange(i);
            }}
            className={`col-start-1 row-start-1 mx-auto w-full self-center ${itemClassName}`}
            style={{
              transform: `translateX(calc(${d * step * 100}% + ${drag}px)) scale(${active ? 1 : a === 1 ? sideScale : sideScale * 0.85})`,
              opacity: active ? 1 : a === 1 ? sideOpacity : 0,
              zIndex: 10 - a,
              // Kartu yang tak terlihat tidak boleh menangkap klik.
              pointerEvents: a > 1 || (!active && sideOpacity === 0) ? "none" : undefined,
              cursor: active ? undefined : "pointer",
              transition: dragging ? "none" : `transform 800ms ${EASE}, opacity 600ms ${EASE}`,
            }}
          >
            {item}
          </div>
        );
      })}
    </div>
  );
}

// Titik-titik penanda; titik aktif melebar dan terisi sesuai sisa waktu autoplay.
export function SpotlightDots({
  n,
  index,
  onChange,
  ms,
  paused,
  tone = "light",
  labels,
}: {
  n: number;
  index: number;
  onChange: (i: number) => void;
  ms: number;
  paused: boolean;
  tone?: "light" | "dark";
  labels?: string[];
}) {
  const base = tone === "dark" ? "bg-white/25" : "bg-ink/15";
  const fill = tone === "dark" ? "bg-white" : "bg-ink";
  return (
    <div className="flex items-center gap-1.5">
      {Array.from({ length: n }, (_, i) => (
        <button
          key={i}
          type="button"
          aria-label={labels?.[i] ?? `Slide ${i + 1}`}
          aria-current={i === index}
          onClick={() => onChange(i)}
          className="grid h-6 place-items-center"
        >
          <span className={`relative block h-1.5 overflow-hidden rounded-full transition-all duration-500 ${base} ${i === index ? "w-8" : "w-1.5"}`}>
            {i === index && (
              <span
                key={index}
                data-paused={paused}
                className={`progress-fill absolute inset-0 rounded-full ${fill}`}
                style={{ ["--progress-ms" as string]: `${ms}ms` }}
              />
            )}
          </span>
        </button>
      ))}
    </div>
  );
}
