"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { useAppConfig } from "./Providers";
import { APP_NAME } from "@/lib/client";

const noopSubscribe = () => () => {};

// Tombol wallet hanya dirender di browser (adapter membaca window).
const WalletMultiButton = dynamic(() => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton), {
  ssr: false,
  loading: () => <div className="h-[38px] w-32 rounded-full bg-ink/10" />,
});

export function WalletButton() {
  return <WalletMultiButton />;
}

export function PlaneIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M21.5 15.5v-2l-8-5V3a1.5 1.5 0 0 0-3 0v5.5l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5l-2-1.5v-6l8 2.5Z" />
    </svg>
  );
}

// Logomark mora.fly: tiga jejak seperempat lingkaran konsentris yang naik (lepas landas).
// Sumber yang sama dipakai untuk favicon (src/app/icon.svg).
export function LogoMark({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="12 12 77 77" fill="currentColor" className={className} aria-hidden>
      <path d="M89.00 12.00A77 77 0 0 1 12.00 89.00L12.00 76.00A64 64 0 0 0 76.00 12.00Z" /><path d="M70.00 12.00A58 58 0 0 1 12.00 70.00L12.00 57.00A45 45 0 0 0 57.00 12.00Z" /><path d="M51.00 12.00A39 39 0 0 1 12.00 51.00L12.00 38.00A26 26 0 0 0 38.00 12.00Z" />
    </svg>
  );
}

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-1.5 text-ink">
      <LogoMark className="h-[22px] w-[22px]" />
      <span className="display text-[17px] tracking-tight">{APP_NAME}</span>
    </Link>
  );
}

// Tinggi header (pt-3 + navbar 64px + border), dipakai untuk menentukan kapan hero sudah lewat di bawah navbar.
const HEADER_H = 78;

const NAV = [
  { href: "/buy", label: "Get covered" },
  { href: "/market", label: "Market" },
  { href: "/pool", label: "Pool" },
  { href: "/policies", label: "My covers" },
  { href: "/activity", label: "Activity" },
];

// Navigasi: kapsul mengambang. Di homepage, selama hero masih terlihat (dasarnya belum lewat di bawah navbar),
// navbar berupa bar putih selebar layar yang menutup tepi atas; begitu hero lewat, menyusut jadi kapsul.
// Di HP kapsulnya pekat tanpa blur (backdrop-blur pada elemen sticky membuat scroll di Safari HP tersendat).
// Di homepage, navbar disembunyikan selama film hero masih menempel (html[data-hero-film] di globals.css).
export function Header() {
  const path = usePathname();
  const cfg = useAppConfig();
  const [scrolled, setScrolled] = useState(false);
  // Hero homepage (SplitHero, [data-hero]) masih terlihat di bawah navbar. Default true supaya render server = bar.
  const [inHero, setInHero] = useState(true);
  const [open, setOpen] = useState(false);
  // Header ada di dalam Suspense, jadi bisa ter-hydrate setelah /api/config selesai.
  // Chip jaringan baru ditampilkan setelah mount supaya render pertama sama dengan HTML server.
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);

  // Dijalankan ulang tiap pindah halaman, karena hero hanya ada di homepage.
  useEffect(() => {
    const on = () => {
      setScrolled(window.scrollY > 12);
      const hero = document.querySelector("[data-hero]");
      setInHero(hero ? hero.getBoundingClientRect().bottom > HEADER_H : false);
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [path]);

  // Homepage (hero split, pola referensi "Baked"): di posisi awal navbar berupa bar putih selebar layar, bukan transparan.
  const splitHome = path === "/";
  const bar = splitHome && inHero && !open;

  const network = mounted && cfg ? (cfg.ledgerMode === "sim" ? "Simulation" : cfg.cluster) : null;

  return (
    // Satu elemen navbar yang berubah bentuk (tidak ada lapisan latar terpisah yang memudar), tinggi selalu 66px,
    // dan header selalu 78px supaya halaman di bawahnya tidak bergeser. Semua ukuran memakai angka (bukan "none")
    // supaya transisinya bisa dianimasikan.
    // Lebar navbar di semua halaman = kolom konten <main> (max-w-6xl dengan px-4/sm:px-6, jadi 1104px di layar lebar).
    <header
      className={`site-header sticky top-0 z-40 flex justify-center pt-3 transition-[padding] duration-500 ease-out-soft ${bar ? "px-0" : "px-4 sm:px-6"}`}
    >
      <div
        className={`relative w-full border transition-all duration-500 ease-out-soft md:backdrop-blur-xl ${
          bar
            ? // Homepage posisi awal: bar putih selebar layar menempel di tepi atas (naik 12px menutup padding header).
              // Logo dan tombol wallet sejajar dengan margin hero (GUTTER di SplitHero): baris punya pl-4/pr-3. Di bawah xl hero bertumpuk dengan px-12, jadi bar ikut 48px.
              "max-w-[100vw] -translate-y-3 rounded-[0px] border-x-transparent border-b-ink/[0.06] border-t-transparent bg-white sm:pl-8 sm:pr-9 xl:pl-[calc(clamp(24px,7.8vw,144px)-16px)] xl:pr-[calc(clamp(24px,7.8vw,144px)-12px)]"
            : scrolled || open
              ? "max-w-[1104px] translate-y-0 rounded-[33px] border-ink/[0.06] bg-white/95 px-0 shadow-[0_10px_40px_-12px_rgba(11,11,14,0.18)] md:bg-white/80"
              : "max-w-[1104px] translate-y-0 rounded-[33px] border-transparent bg-transparent px-0"
        }`}
      >
        <div className="flex h-[64px] items-center gap-4 pl-4 pr-3">
          <Logo />
          <nav className="mx-auto hidden items-center gap-1 text-[13px] md:flex">
            {NAV.map((n) => {
              const active = path.startsWith(n.href);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  className={`rounded-full px-3.5 py-1.5 transition-colors duration-300 ${
                    active ? "bg-ink/[0.06] text-ink" : "text-mist hover:text-ink"
                  }`}
                >
                  {n.label}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-2 md:ml-0">
            {network && (
              <span className="hidden items-center gap-1.5 rounded-full bg-ink/[0.05] px-2.5 py-1 font-mono text-[11px] text-mist sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-cash" />
                {network}
              </span>
            )}
            <WalletButton />
            <button
              type="button"
              aria-label="Menu"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              className="grid h-[38px] w-[38px] place-items-center rounded-full bg-ink/[0.05] md:hidden"
            >
              <span className="relative block h-3 w-4">
                <span className={`absolute left-0 h-[1.5px] w-4 bg-ink transition-all duration-300 ${open ? "top-1.5 rotate-45" : "top-0"}`} />
                <span className={`absolute left-0 top-1.5 h-[1.5px] w-4 bg-ink transition-opacity duration-300 ${open ? "opacity-0" : ""}`} />
                <span className={`absolute left-0 h-[1.5px] w-4 bg-ink transition-all duration-300 ${open ? "top-1.5 -rotate-45" : "top-3"}`} />
              </span>
            </button>
          </div>
        </div>
        <div
          className={`grid overflow-hidden transition-[grid-template-rows] duration-500 ease-out-soft md:hidden ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
        >
          <nav className="min-h-0">
            <div className="flex flex-col gap-1 px-2 pb-3 pt-1">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className="rounded-2xl px-4 py-3 text-[15px] text-ink hover:bg-ink/[0.04]">
                  {n.label}
                </Link>
              ))}
            </div>
          </nav>
        </div>
      </div>
    </header>
  );
}

// Elemen muncul halus saat masuk layar.
export function Reveal({
  children,
  delay = 0,
  className = "",
  as: Tag = "div",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  as?: "div" | "section" | "li";
}) {
  const ref = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setShown(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <Tag
      ref={ref as never}
      data-shown={shown}
      className={`reveal ${className}`}
      style={{ ["--reveal-delay" as string]: `${delay}ms` } as CSSProperties}
    >
      {children}
    </Tag>
  );
}

// Satuan yang jujur: di devnet dan simulasi angkanya token uji, bukan dolar sungguhan.
export function usePoolUnit() {
  const cfg = useAppConfig();
  if (!cfg) return "USDC";
  if (cfg.ledgerMode === "sim") return "sim USDC";
  return cfg.cluster === "mainnet-beta" ? "USDC" : "test USDC";
}

// Logo resmi CoinGecko (CG-Lockup-2.svg dari Brand Kit brand.coingecko.com, versi untuk latar terang).
function CoinGeckoLogo() {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/brand/coingecko-lockup.svg" alt="CoinGecko" width={73} height={16} className="h-4 w-auto" />;
}

export function CoinGeckoAttribution({ offline }: { offline?: boolean }) {
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs text-fog">
      <a
        href="https://www.coingecko.com/en/api"
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1.5 font-medium text-mist underline-offset-2 hover:underline"
      >
        Data powered by
        <CoinGeckoLogo />
      </a>
      {offline && <span className="text-flap">· sample prices, API key not set</span>}
    </p>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`card rounded-[28px] p-6 ${className}`}>{children}</div>;
}

export function Button({
  children,
  onClick,
  disabled,
  variant = "primary",
  type = "button",
  size = "md",
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: "primary" | "secondary" | "danger" | "ghost" | "cash";
  type?: "button" | "submit";
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const styles = {
    primary: "btn-ink",
    cash: "bg-cash text-white shadow-[0_6px_24px_-6px_rgba(13,158,107,0.6)] hover:bg-[#0b8a5d]",
    secondary: "btn-soft",
    ghost: "text-mist hover:text-ink hover:bg-ink/[0.04]",
    danger: "bg-alert/10 text-alert hover:bg-alert/15",
  }[variant];
  const sizes = { sm: "h-8 px-3.5 text-xs", md: "h-10 px-5 text-sm", lg: "h-12 px-7 text-[15px]" }[size];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 rounded-full font-medium transition-all duration-300 ease-out-soft active:scale-[0.97] disabled:pointer-events-none disabled:opacity-35 ${styles} ${sizes} ${className}`}
    >
      {children}
    </button>
  );
}

export function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return <p className="animate-rise rounded-2xl bg-alert/[0.07] px-4 py-3 text-sm text-[#b4232a]">{error}</p>;
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: string; tone?: "cash" | "flap" }) {
  const color = tone === "cash" ? "text-cash" : tone === "flap" ? "text-flap" : "text-ink";
  return (
    <div>
      <p className="micro">{label}</p>
      <p className={`display mt-2 text-[28px] leading-none tabular-nums ${color}`}>{value}</p>
      {hint && <p className="mt-1.5 text-xs text-fog">{hint}</p>}
    </div>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-ink/[0.055] px-3 py-1 text-[13px] text-mist">{children}</span>
  );
}

export function SimNotice() {
  const cfg = useAppConfig();
  if (cfg?.ledgerMode !== "sim") return null;
  return (
    <p className="rounded-2xl bg-flap/[0.07] px-4 py-3 text-xs leading-relaxed text-[#7a4a0b]">
      <b className="font-semibold">Simulation mode.</b> The Solana program is not connected here, so balances and payouts are recorded in a
      database. Your wallet still signs every action, and the rules are exactly the ones the program enforces.
    </p>
  );
}

const FLAP_CHARS = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+-:.";

// Teks papan keberangkatan: tiap karakter berputar sebentar sebelum berhenti di huruf baru.
export function SplitFlap({ text, length, className = "" }: { text: string; length?: number; className?: string }) {
  const target = (length ? text.toUpperCase().padEnd(length).slice(0, length) : text.toUpperCase()).split("");
  const [shown, setShown] = useState(target);
  const [flipping, setFlipping] = useState<boolean[]>(() => target.map(() => false));
  const key = target.join("");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const goal = key.split("");
    let tick = 0;
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(() => {
      tick++;
      setShown((prev) =>
        goal.map((c, i) => {
          if (tick > 3 + i * 0.6 || prev[i] === c) return c;
          return FLAP_CHARS[(FLAP_CHARS.indexOf(prev[i] ?? " ") + 1 + i) % FLAP_CHARS.length];
        }),
      );
      setFlipping(goal.map((_, i) => tick <= 3 + i * 0.6));
      if (tick > 4 + goal.length * 0.6) {
        clearInterval(timer.current!);
        setShown(goal);
        setFlipping(goal.map(() => false));
      }
    }, 70);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [key]);

  return (
    <span className={`inline-flex ${className}`} aria-label={text}>
      {shown.map((c, i) => (
        <span key={i} className={`flap-cell ${flipping[i] ? "flipping" : ""}`} aria-hidden>
          {c === " " ? " " : c}
        </span>
      ))}
    </span>
  );
}

const BADGE_COLORS = ["#f5b544", "#7c86f0", "#34c58a", "#b18cf5", "#f58b5b", "#f06b81", "#93cf4a"];

export function TokenBadge({ symbol, imageUrl, size = 28 }: { symbol: string; imageUrl?: string | null; size?: number }) {
  if (imageUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={imageUrl} alt={symbol} width={size} height={size} className="shrink-0 rounded-full bg-ink/5 ring-1 ring-ink/5" />;
  }
  const color = BADGE_COLORS[[...symbol].reduce((a, c) => a + c.charCodeAt(0), 0) % BADGE_COLORS.length];
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, background: color, fontSize: size * 0.36 }}
    >
      {symbol.slice(0, 2)}
    </span>
  );
}
