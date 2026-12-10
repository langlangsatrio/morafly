"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, fmtToken, fmtUsdPrice, usdc, type PolicyDetail, type TokenInfo } from "@/lib/client";
import { fairPrice, vsFair } from "@/lib/fairPrice";
import { CoinGeckoAttribution, PlaneIcon, SplitFlap, TokenBadge, usePoolUnit } from "./ui";
import { Spotlight, SpotlightDots, useAutoplay, useInView } from "./Spotlight";

// ---------- Hero: kapsul bercahaya yang mengikuti satu penerbangan sampai santunan cair ----------

export const SCRIPT = [
  { delay: 0, title: "Watching BA117", body: "London → New York · on time", paid: false },
  { delay: 25, title: "BA117 is 25 min late", body: "Payout triggers at 60 min", paid: false },
  { delay: 65, title: "BA117 is 65 min late", body: "Threshold hit · paying out", paid: false },
  { delay: 65, title: "+50.00 USDC received", body: "Sent to your wallet, no claim needed", paid: true },
];

export function HeroGlow() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % SCRIPT.length), 2800);
    return () => clearInterval(t);
  }, []);
  const s = SCRIPT[i];
  const pct = Math.min(100, (s.delay / 90) * 100);

  return (
    <div className="card relative overflow-hidden rounded-[32px] px-5 py-16 sm:py-24">
      <div className="blob -left-10 top-6 h-64 w-64 text-[#ecc6b5]/70" />
      <div className="blob right-0 top-1/3 h-72 w-72 text-[#f8cf94]/70 [animation-delay:-5s]" />
      <div className="blob bottom-0 left-1/3 h-56 w-56 text-[#fbe6c4] [animation-delay:-9s]" />
      <p className="micro relative text-center">Working while you wait at the gate</p>

      <div className="relative mx-auto mt-10 max-w-md">
        <div className="glow-capsule rounded-[44px] bg-white/90 px-7 py-7 backdrop-blur-xl sm:px-9">
          <div className="flex items-center justify-between text-xs text-fog">
            <span className="flex items-center gap-2 font-medium text-ink">
              <span className="grid h-5 w-5 place-items-center rounded-full bg-ink text-white">
                <PlaneIcon className="h-2.5 w-2.5 rotate-45" />
              </span>
              mora.fly
            </span>
            <span>now</span>
          </div>
          <div key={i} className="animate-swap mt-4">
            <p className={`display text-[28px] leading-tight sm:text-[32px] ${s.paid ? "text-cash" : "text-ink"}`}>{s.title}</p>
            <p className="mt-1 text-sm text-fog">{s.body}</p>
          </div>
          <div className="mt-6">
            <div className="relative h-1.5 rounded-full bg-ink/[0.07]">
              <div
                className={`h-full rounded-full transition-all duration-1000 ease-out-soft ${s.delay >= 60 ? "bg-cash" : "bg-ink"}`}
                style={{ width: `${Math.max(pct, 2)}%` }}
              />
              <div className="absolute -top-1 left-[66.6%] h-3.5 w-px bg-ink/30" />
            </div>
            <div className="mt-2 flex justify-between font-mono text-[10px] text-fog">
              <span>0 min</span>
              <span className="text-ink">60 min</span>
              <span>90</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- Hero: headline dengan token yang berganti + papan keberangkatan split-flap ----------
// Satu detak (TICK_MS) menggerakkan keduanya: headline ganti token tiap detak, papan maju satu langkah cerita.
// Saat BA117 dibayar, kolom COVER di papan menampilkan token yang sama dengan headline.

const TICK_MS = 2400;
// Token yang tampil di headline, berurutan. Logo diambil dari data CoinGecko bila sudah termuat.
// Daftar dibatasi supaya lebar headline stabil (≤6 huruf) dan nama tokennya layak tampil di hero.
const HERO_TOKENS = ["BONK", "WIF", "JUP", "POPCAT", "SOL"];

type Tone = "plain" | "late" | "paid" | "dim";
type BoardCell = { text: string; tone: Tone };

// Tiga tahap penerbangan pengguna (BA117). Papan menampilkan status singkat, panel tahapan menerjemahkannya
// ke kalimat biasa. Tahap berjalan sendiri sampai pengguna mengklik salah satu tombol tahap.
type Stage = { label: string; delay: number; status: BoardCell; cover: (token: string) => BoardCell; say: (token: string) => string };
const STAGES: Stage[] = [
  {
    label: "On time",
    delay: 0,
    status: { text: "ON TIME", tone: "plain" },
    cover: () => ({ text: "ACTIVE", tone: "plain" }),
    say: () => "You're covered. Nothing to do but board.",
  },
  {
    label: "30 min late",
    delay: 30,
    status: { text: "DELAYED 30", tone: "late" },
    cover: () => ({ text: "ACTIVE", tone: "plain" }),
    say: () => "30 minutes late. Payout starts at 60.",
  },
  {
    label: "65 min late",
    delay: 65,
    status: { text: "DELAYED 65", tone: "late" },
    cover: (t) => ({ text: `+$50 ${t}`, tone: "paid" }),
    say: (t) => `65 minutes late. $50 in ${t} just hit your wallet.`,
  },
];
const TICKS_PER_STAGE = 2; // saat berjalan sendiri: satu tahap = dua detak token

// Penerbangan lain di papan: tidak dilindungi, kolom cover kosong, warnanya diredam.
// Di layar pendek (≥640px lebar) baris belakang disembunyikan supaya papan + panel tetap muat satu layar.
const SHORT_HIDE = ["", "", "sm:[@media(max-height:760px)]:hidden", "sm:[@media(max-height:860px)]:hidden"];
const OTHER_ROWS = [
  { time: "08:10", flight: "LH921", to: "FRANKFURT", status: (t: number) => (t % 6 < 3 ? "BOARDING" : "CLOSED") },
  { time: "08:45", flight: "EK2", to: "DUBAI", status: () => "ON TIME" },
  { time: "09:30", flight: "SQ317", to: "SINGAPORE", status: (t: number) => (t % 6 >= 4 ? "GATE 7" : "ON TIME") },
  { time: "10:50", flight: "CX252", to: "HONG KONG", status: (t: number) => (t % 6 >= 2 ? "DELAYED 10" : "ON TIME") },
];

// Warna papan mengikuti palet situs: latar terang, teks ink, telat oranye, cair hijau.
const TONE_TEXT: Record<Tone, string> = { plain: "text-ink", late: "text-flap", paid: "text-cash", dim: "text-ink/40" };
const METER_MAX = 90; // menit; ambang 60 menit jatuh di 2/3 lebar

export function Hero() {
  const { tokens } = useTokens();
  const words = HERO_TOKENS.map((symbol) => ({ symbol, imageUrl: tokens.find((t) => t.symbol === symbol)?.imageUrl ?? null }));
  const [tick, setTick] = useState(0);
  const [picked, setPicked] = useState<number | null>(null); // null = tahap berjalan sendiri
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), TICK_MS);
    return () => clearInterval(t);
  }, []);
  const w = words[tick % words.length];
  const stageIdx = picked ?? Math.floor(tick / TICKS_PER_STAGE) % STAGES.length;
  const stage = STAGES[stageIdx];
  const paid = stage.delay >= 60;
  const message = stage.say(w.symbol);

  return (
    // ≥640px: hero + papan + panel tahapan muat satu layar. Tinggi = layar − header (64px) − padding main (32px) − jarak bawah 24px, maks 900px.
    // Ukuran headline, huruf papan, dan jarak ikut tinggi layar (svh); baris papan membagi sisa ruang.
    <section className="flex flex-col pt-6 sm:h-[min(calc(100svh-120px),900px)] sm:min-h-[600px] sm:pt-[clamp(8px,3svh,40px)]">
      <div className="flex-none">
        {/* Ukuran headline: ikut tinggi layar (svh), tapi dibatasi lebar kolom/19 supaya baris pertama
            ("Flight insurance you can actually trade—" ≈ 18em) tetap satu baris di layar ≥640px. */}
        <h1 className="display animate-rise text-[38px] leading-[1.04] sm:text-[length:clamp(32px,min(6.6svh,calc((100vw_-_48px)/19)),60px)] lg:text-[length:clamp(40px,min(7.4svh,calc((min(100vw,1152px)_-_48px)/19)),76px)]">
          <span className="sr-only">Flight insurance you can actually trade, settled in the token you pick.</span>
          <span aria-hidden>
            Flight insurance you can actually trade—
            <br />
            settled in{" "}
            <span key={w.symbol} className="cycler-in inline-flex items-baseline whitespace-nowrap">
              <TokenCoin symbol={w.symbol} imageUrl={w.imageUrl} />
              {w.symbol}
            </span>
            .
          </span>
        </h1>
        <div className="animate-rise mt-7 flex flex-wrap items-center justify-between gap-x-10 gap-y-5 [animation-delay:120ms] sm:mt-[clamp(12px,2.6svh,28px)]">
          <p className="max-w-lg leading-relaxed text-fog">
            Autonomous flight protection on Solana. Get paid INSTANTLY in your favorite token or trade your policy protection on the open market.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/buy" className="btn-ink inline-flex h-12 items-center gap-2 rounded-full px-6 text-[15px] font-medium transition-all duration-300">
              Cover my flight <span aria-hidden>→</span>
            </Link>
            <Link href="/pool" className="btn-soft inline-flex h-12 items-center rounded-full px-6 text-[15px] font-medium transition-all duration-300">
              Provide liquidity
            </Link>
          </div>
        </div>
      </div>

      <div className="animate-rise mt-10 flex min-h-0 flex-1 flex-col [animation-delay:200ms] sm:mt-[clamp(14px,3.4svh,44px)]">
        <div className="hero-board card flex min-h-0 flex-1 flex-col overflow-hidden rounded-[28px]">
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-none items-center justify-between border-b border-ink/[0.06] px-5 py-4 sm:px-8 sm:py-[clamp(8px,1.6svh,16px)]">
              <p className="font-mono text-xs font-semibold tracking-[0.28em] sm:text-sm">
                DEPARTURES <span className="ml-2 font-normal text-fog">LONDON LHR</span>
              </p>
              <BoardClock />
            </div>
            <div className="min-h-0 flex-1 overflow-x-auto sm:overflow-hidden">
              <table className="w-full font-mono text-[11px] sm:h-full sm:min-w-[620px] sm:text-[clamp(13px,1.9svh,17px)] lg:text-[clamp(13px,2.1svh,20px)]">
                <thead>
                  <tr className="text-left text-[10px] tracking-[0.22em] text-fog">
                    <th className="hidden px-5 pb-2 pt-4 font-normal sm:table-cell sm:px-8 sm:pb-1 sm:pt-[clamp(8px,1.6svh,16px)]">TIME</th>
                    <th className="pb-2 pl-4 pr-2 pt-4 font-normal sm:pb-1 sm:pl-0 sm:pt-[clamp(8px,1.6svh,16px)]">FLIGHT</th>
                    <th className="hidden pb-2 pt-4 font-normal sm:table-cell sm:pb-1 sm:pt-[clamp(8px,1.6svh,16px)]">TO</th>
                    <th className="pb-2 pt-4 font-normal sm:pb-1 sm:pt-[clamp(8px,1.6svh,16px)]">STATUS</th>
                    <th className="px-4 pb-2 pt-4 font-normal sm:px-8 sm:pb-1 sm:pt-[clamp(8px,1.6svh,16px)]">COVER</th>
                  </tr>
                </thead>
                <tbody>
                  <BoardRow time="07:40" flight="BA117" to="NEW YORK" status={stage.status} cover={stage.cover(w.symbol)} featured />
                  {OTHER_ROWS.map((r, i) => (
                    <BoardRow
                      key={r.flight}
                      time={r.time}
                      flight={r.flight}
                      to={r.to}
                      status={{ text: r.status(tick), tone: "dim" }}
                      cover={{ text: "", tone: "dim" }}
                      className={SHORT_HIDE[i]}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Panel tahapan: penerbangan siapa, tahap mana, kapan cair. */}
          <div className="flex-none border-t border-ink/[0.06] bg-ink/[0.015] px-5 pb-6 pt-4 sm:px-8 sm:pb-[clamp(12px,2.4svh,28px)] sm:pt-[clamp(10px,1.8svh,20px)]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
              <span className="rounded-full bg-jet px-2.5 py-0.5 text-xs font-medium text-ink sm:text-[13px]">Your flight</span>
              <span className="text-xs text-fog sm:text-[13px]">BA117 · London → New York · covered for $5</span>
              <div role="group" aria-label="Show a flight stage" className="flex w-full gap-1 rounded-full bg-ink/[0.05] p-1 sm:ml-auto sm:w-auto">
                {STAGES.map((st, i) => (
                  <button
                    key={st.label}
                    type="button"
                    aria-pressed={i === stageIdx}
                    onClick={() => setPicked(i)}
                    className={`flex-1 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-all duration-300 sm:flex-none sm:px-3.5 ${
                      i === stageIdx ? "bg-white text-ink shadow-[0_1px_3px_rgba(30,27,35,0.12)]" : "text-ink/55 hover:text-ink"
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>
            <p key={message} className="cycler-in display mt-3 text-[22px] leading-tight sm:mt-[clamp(6px,1.2svh,12px)] sm:text-[clamp(18px,3.2svh,32px)]" aria-live="polite">
              <span className={paid ? "text-cash" : "text-ink"}>{message}</span>
            </p>
            <div className="mt-5 sm:mt-[clamp(8px,1.8svh,20px)]" aria-hidden>
              <div className="relative h-1.5 rounded-full bg-ink/[0.08]">
                <div
                  className={`h-full rounded-full transition-[width,background-color] duration-700 ease-out-soft ${paid ? "bg-mint" : "bg-flap"}`}
                  style={{ width: `${Math.max((stage.delay / METER_MAX) * 100, 1.5)}%` }}
                />
                <div className="absolute -top-1.5 h-4.5 w-px bg-ink/40" style={{ left: `${(60 / METER_MAX) * 100}%` }} />
              </div>
              <div className="relative mt-2 h-4 font-mono text-[10px] text-fog sm:text-[11px]">
                <span className="absolute left-0">0 min late</span>
                <span className="absolute -translate-x-1/2 whitespace-nowrap text-ink" style={{ left: `${(60 / METER_MAX) * 100}%` }}>
                  60 min · payout
                </span>
                <span className="absolute right-0">90</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function BoardRow({
  time,
  flight,
  to,
  status,
  cover,
  featured,
  className = "",
}: {
  time: string;
  flight: string;
  to: string;
  status: BoardCell;
  cover: BoardCell;
  featured?: boolean;
  className?: string;
}) {
  return (
    <tr className={`border-t border-ink/[0.06] ${featured ? "bg-jet/[0.08]" : "text-ink/40"} ${className}`}>
      <td className={`hidden px-5 py-2.5 sm:table-cell sm:px-8 sm:py-1.5 ${featured ? "shadow-[inset_3px_0_0_var(--color-jet)]" : ""}`}>
        <SplitFlap text={time} length={5} />
      </td>
      <td className={`py-2.5 pl-4 pr-2 sm:py-1.5 sm:pl-0 ${featured ? "shadow-[inset_3px_0_0_var(--color-jet)] sm:shadow-none" : ""}`}>
        <SplitFlap text={flight} length={6} />
      </td>
      <td className="hidden py-2.5 sm:table-cell sm:py-1.5">
        <SplitFlap text={to} length={9} />
      </td>
      <td className={`py-2.5 sm:py-1.5 ${TONE_TEXT[status.tone]}`}>
        <SplitFlap text={status.text} length={10} />
      </td>
      <td className={`px-4 py-2.5 sm:px-8 sm:py-1.5 ${TONE_TEXT[cover.tone]}`}>
        <SplitFlap text={cover.text} length={11} />
      </td>
    </tr>
  );
}

function BoardClock() {
  const [now, setNow] = useState("");
  useEffect(() => {
    const on = () => setNow(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));
    on();
    const t = setInterval(on, 15000);
    return () => clearInterval(t);
  }, []);
  return <p className="font-mono text-sm tabular-nums text-fog sm:text-base">{now}</p>;
}

// Logo token seukuran huruf di headline.
export function TokenCoin({ symbol, imageUrl }: { symbol: string; imageUrl: string | null }) {
  return (
    <span className="mr-[0.18em] inline-grid h-[0.8em] w-[0.8em] shrink-0 place-items-center self-center overflow-hidden rounded-full bg-ink/[0.06] ring-1 ring-ink/10">
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        <span className="text-[0.32em] font-semibold">{symbol.slice(0, 2)}</span>
      )}
    </span>
  );
}

// ---------- Strip token: harga live dari CoinGecko ----------

// Satu permintaan /api/tokens dipakai bersama semua komponen di halaman, disimpan 5 menit di browser.
// Server sendiri menyimpan daftar CoinGecko 10 menit (lib/coingecko.ts), jadi kuota API tidak terpakai ulang.
const TOKENS_CLIENT_TTL_MS = 5 * 60_000;
let tokensCache: { at: number; p: Promise<{ tokens: TokenInfo[]; online: boolean }> } | null = null;
function loadTokens() {
  if (!tokensCache || Date.now() - tokensCache.at > TOKENS_CLIENT_TTL_MS) {
    const p = api<{ tokens: TokenInfo[]; online: boolean }>("/api/tokens").then((r) => ({
      tokens: r.tokens.filter((t) => t.eligible),
      online: r.online,
    }));
    tokensCache = { at: Date.now(), p };
    p.catch(() => (tokensCache = null));
  }
  return tokensCache.p;
}

export function useTokens() {
  const [tokens, setTokens] = useState<TokenInfo[]>([]);
  const [online, setOnline] = useState(true);
  useEffect(() => {
    let alive = true;
    loadTokens()
      .then((r) => {
        if (!alive) return;
        setTokens(r.tokens);
        setOnline(r.online);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return { tokens, online };
}

export function TokenMarquee() {
  const { tokens, online } = useTokens();
  if (!tokens.length) return <div className="h-[92px]" />;
  const loop = [...tokens, ...tokens];
  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]">
        <div className="animate-marquee flex w-max gap-2.5 py-1">
          {loop.map((t, i) => (
            <div key={`${t.mint}-${i}`} className="card flex items-center gap-2.5 rounded-full py-2 pl-2 pr-4">
              <TokenBadge symbol={t.symbol} imageUrl={t.imageUrl} size={26} />
              <span className="text-sm font-medium text-ink">{t.symbol}</span>
              <span className="font-mono text-xs text-fog">{fmtUsdPrice(t.priceUsd)}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="flex justify-center">
        <CoinGeckoAttribution offline={!online} />
      </div>
    </div>
  );
}

// ---------- Cara kerja: panel Deep Stratosphere dengan langkah bernomor yang berganti otomatis ----------

const STEPS = [
  { title: "Pick your flight", body: "Flight number and date. We check the route's delay history and price your cover." },
  { title: "Prove your ticket", body: "Drop the airline's confirmation email. Its DKIM signature proves it's real." },
  { title: "Late? Paid.", body: "60+ min late or cancelled: the payout lands in your wallet automatically." },
];

const STEP_MS = 4200;

export function HowItWorks() {
  const [active, setActive] = useState(0);
  const [hover, setHover] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const inView = useInView(box);
  const paused = hover || !inView;
  useAutoplay(STEPS.length, STEP_MS, active, setActive, paused);
  const setPaused = setHover;

  return (
    <div ref={box} className="relative overflow-hidden rounded-[32px] bg-ink p-7 text-white sm:p-12">
      <div className="blob -right-20 -top-20 h-80 w-80 text-jet/20" />
      <div className="blob -bottom-24 left-1/4 h-72 w-72 text-[#b9776a]/20 [animation-delay:-6s]" />
      <div className="relative grid items-center gap-10 lg:grid-cols-[1fr_1fr]">
        <div onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
          <p className="text-[13px] text-white/70">How it works</p>
          <h2 className="display mt-3 text-4xl leading-[1.05] sm:text-5xl">
            Three steps.
            <br />
            Zero claim forms.
          </h2>
          <ol className="mt-8 space-y-2">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <button
                  type="button"
                  onClick={() => setActive(i)}
                  className={`relative flex w-full items-start gap-4 overflow-hidden rounded-2xl px-4 py-3 text-left transition-all duration-500 ease-out-soft ${
                    active === i ? "bg-white/12" : "hover:bg-white/[0.06]"
                  }`}
                >
                  <span
                    className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs transition-colors ${
                      active === i ? "bg-jet text-ink" : "bg-white/15 text-white/80"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span>
                    <span className="block font-medium">{s.title}</span>
                    <span
                      className={`grid text-sm text-white/70 transition-all duration-500 ease-out-soft ${
                        active === i ? "mt-1 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                      }`}
                    >
                      <span className="min-h-0 overflow-hidden">{s.body}</span>
                    </span>
                  </span>
                  {/* Sisa waktu sebelum langkah berikutnya. */}
                  {active === i && (
                    <span className="absolute inset-x-4 bottom-0 h-px overflow-hidden bg-white/10">
                      <span
                        key={active}
                        data-paused={paused}
                        className="progress-fill absolute inset-0 bg-white/60"
                        style={{ ["--progress-ms" as string]: `${STEP_MS}ms` }}
                      />
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ol>
        </div>

        {/* Carousel kartu langkah: otomatis, bisa digeser, kartu samping dan titik bisa diklik. */}
        <div className="flex flex-col items-center gap-6">
          <Spotlight
            label="How it works"
            items={[<StepFlight key="f" />, <StepTicket key="t" />, <StepPaid key="p" />]}
            index={active}
            onChange={setActive}
            onHover={setPaused}
            step={0.6}
            sideOpacity={0}
            className="min-h-[300px] w-full"
            itemClassName="max-w-[300px]"
          />
          <SpotlightDots n={STEPS.length} index={active} onChange={setActive} ms={STEP_MS} paused={paused} tone="dark" labels={STEPS.map((x) => x.title)} />
        </div>
      </div>
    </div>
  );
}

function MiniCard({ children }: { children: ReactNode }) {
  return <div className="rounded-[28px] bg-white p-6 text-ink">{children}</div>;
}

function StepFlight() {
  return (
    <MiniCard>
      <p className="micro">Flight</p>
      <div className="mt-3 flex items-center gap-3">
        <span className="display text-3xl">SIN</span>
        <span className="relative h-px flex-1 border-t border-dashed border-ink/20">
          <PlaneIcon className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rotate-90 bg-white text-ink" />
        </span>
        <span className="display text-3xl">LHR</span>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-2xl bg-canvas p-3">
          <p className="text-xs text-fog">Late 60+ min</p>
          <p className="mt-0.5 font-medium">~14% of flights</p>
        </div>
        <div className="rounded-2xl bg-canvas p-3">
          <p className="text-xs text-fog">Route multiplier</p>
          <p className="mt-0.5 font-medium">4.9×</p>
        </div>
      </div>
    </MiniCard>
  );
}

function StepTicket() {
  return (
    <MiniCard>
      <p className="micro">E-ticket</p>
      <div className="mt-3 flex items-center gap-3 rounded-2xl bg-canvas p-3">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-lg shadow-sm">✉</span>
        <div className="min-w-0 text-sm">
          <p className="truncate font-medium">booking-confirmation.eml</p>
          <p className="text-xs text-fog">DKIM checked</p>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3 rounded-2xl bg-mint/20 p-3 text-sm">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-cash text-xs text-white">✓</span>
        <span>DKIM signature valid · booking K7••••</span>
      </div>
    </MiniCard>
  );
}

function StepPaid() {
  return (
    <MiniCard>
      <p className="micro">Payout</p>
      <p className="display mt-3 text-5xl text-cash">+50.00</p>
      <p className="text-sm text-fog">USDC · sent automatically</p>
      <div className="mt-5 space-y-2 text-sm">
        {[
          ["Delay reported", "65 min"],
          ["Sources agree", "2 of 2"],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between border-t border-ink/[0.06] pt-2">
            <span className="text-fog">{k}</span>
            <span className="font-medium">{v}</span>
          </div>
        ))}
      </div>
    </MiniCard>
  );
}

// ---------- Pasar sekunder: cover bisa dijual sebelum berangkat, harga = peluang telat ----------

const RESALE_POINTS = [
  {
    title: "Sell up to a day before takeoff",
    body: "List your cover at your own price. Trading closes 24 hours before departure.",
  },
  {
    title: "The buyer takes the payout",
    body: "The cover moves to the buyer's wallet. If the flight runs 60+ min late or is cancelled, the payout goes to them.",
  },
  {
    title: "The price is the odds",
    body: "A $12 cover that pays $50 means the market sees a 24% chance of delay.",
  },
];

const LISTING_MS = 4500;

// `href`: halaman listing (boarding pass + panel beli), sama dengan tombol Buy di halaman Market.
type Listing = {
  key: string;
  href: string;
  origin: string;
  destination: string;
  flight: string;
  dep: string;
  price: number;
  payout: number;
  model: number;
};

// Pengisi sementara untuk render server dan bila /api/market gagal; tombolnya mengarah ke halaman Market.
const SAMPLE_LISTINGS: Listing[] = [
  { key: "s1", href: "/market", origin: "LHR", destination: "JFK", flight: "BA117", dep: "08:20", price: 12, payout: 50, model: 0.31 },
  { key: "s2", href: "/market", origin: "SIN", destination: "HND", flight: "SQ634", dep: "13:05", price: 6, payout: 40, model: 0.18 },
  { key: "s3", href: "/market", origin: "DXB", destination: "CDG", flight: "EK73", dep: "18:20", price: 21, payout: 60, model: 0.29 },
  { key: "s4", href: "/market", origin: "DPS", destination: "SYD", flight: "QF44", dep: "09:55", price: 9, payout: 30, model: 0.33 },
];

type MarketResp = {
  listings: { listing: { policyId: string; price: number }; pricedOdds: number; detail: PolicyDetail }[];
};

// Listing dari /api/market: urutan penerbangan sama dengan halaman Market ("Most traded"). Di devnet ini listing on-chain asli;
// di mode simulasi listing contoh milik halaman Market (halamannya ada, pembelian disimulasikan).
function useListings(): { listings: Listing[]; live: boolean } {
  const [live, setLive] = useState<Listing[] | null>(null);
  useEffect(() => {
    api<MarketResp>("/api/market")
      .then((r) => {
        if (!r.listings?.length) return;
        // Satu listing per penerbangan (yang termurah: baris tiap penerbangan sudah urut harga), supaya rutenya beragam.
        const seen = new Set<string>();
        const one = r.listings.filter(({ detail }) => !seen.has(detail.policy.flightKey) && !!seen.add(detail.policy.flightKey));
        setLive(
          one.slice(0, 8).map(({ listing, pricedOdds, detail }) => ({
            key: listing.policyId,
            href: `/policy/${detail.policy.id}`,
            origin: detail.route?.origin ?? "···",
            destination: detail.route?.destination ?? "···",
            flight: detail.route?.mirrorOf ?? detail.route?.flightNumber ?? detail.policy.flightKey,
            dep: detail.flight
              ? new Date(detail.flight.scheduledDep).toLocaleString("en-GB", {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                })
              : "–",
            price: listing.price / 1e6,
            payout: detail.policy.payout / 1e6,
            model: pricedOdds,
          })),
        );
      })
      .catch(() => {});
  }, []);
  return live ? { listings: live, live: true } : { listings: SAMPLE_LISTINGS, live: false };
}

function ListingCard({ l }: { l: Listing }) {
  const fair = Math.round(fairPrice(l.payout, l.model) * 100) / 100;
  const deal = vsFair(l.price, fair);
  const money = (x: number) => (Number.isInteger(x) ? `$${x}` : `$${x.toFixed(2)}`);
  return (
    <div className="card rounded-[24px] p-5 sm:rounded-[28px] sm:p-7">
      <div className="flex items-center justify-between gap-3">
        <p className="micro">For sale</p>
        <span className="rounded-full bg-mint/20 px-2.5 py-1 text-xs font-medium text-cash">Trading open</span>
      </div>

      <div className="mt-3 flex items-center gap-3 sm:mt-4">
        <span className="display text-2xl sm:text-3xl">{l.origin}</span>
        <span className="relative h-px flex-1 border-t border-dashed border-ink/20">
          <PlaneIcon className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rotate-90 bg-white text-ink" />
        </span>
        <span className="display text-2xl sm:text-3xl">{l.destination}</span>
      </div>
      <p className="mt-1 text-[13px] text-fog sm:mt-1.5 sm:text-sm">
        {l.flight} · departs {l.dep}
      </p>

      <div className="mt-4 flex items-end justify-between gap-4 border-t border-ink/[0.06] pt-4 sm:mt-6 sm:pt-5">
        <div>
          <p className="text-xs text-fog">Asking price</p>
          <p className="display mt-1 text-3xl sm:text-4xl">
            {money(l.price)}
            <span className="ml-1 text-sm text-fog sm:ml-1.5 sm:text-base">USDC</span>
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-fog">Pays if 60+ min late</p>
          <p className="display mt-1 text-3xl text-cash sm:text-4xl">{money(l.payout)}</p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 text-[13px] sm:mt-5 sm:gap-3 sm:text-sm">
        <div className="rounded-2xl bg-canvas p-3">
          <p className="text-xs text-fog">Fair price</p>
          <p className="mt-0.5 font-medium">{money(fair)}</p>
        </div>
        <div className={`rounded-2xl p-3 ${deal.cheap ? "bg-mint/20" : "bg-canvas"}`}>
          <p className={`text-xs ${deal.cheap ? "font-medium text-cash" : "text-fog"}`}>{deal.cheap ? "Good deal" : "Asking more"}</p>
          <p className={`mt-0.5 font-medium ${deal.cheap ? "text-cash" : ""}`}>{deal.text}</p>
        </div>
      </div>

      {/* Ke halaman listing: boarding pass dan panel beli (wallet), sama seperti tombol Buy di halaman Market. */}
      <Link
        href={l.href}
        draggable={false}
        className="mt-4 flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-ink text-[14px] font-medium text-white transition-opacity duration-300 hover:opacity-90 sm:mt-5 sm:h-11"
      >
        Buy for {money(l.price)} <span aria-hidden>→</span>
      </Link>
    </div>
  );
}

// `flip`: di desktop listing di kiri dan teks di kanan (dipakai di LP supaya susunan section bergantian).
// Di HP urutannya judul → kartu → penjelasan (tiga blok grid; di desktop kartu mengisi dua baris di kolomnya).
export function ResaleSection({ flip }: { flip?: boolean }) {
  const { listings } = useListings();
  const [index, setIndex] = useState(0);
  const [hover, setHover] = useState(false);
  const box = useRef<HTMLElement>(null);
  const inView = useInView(box);
  const paused = hover || !inView;
  const setPaused = setHover;
  const n = listings.length;
  const current = index % n;
  const go = (i: number) => setIndex(((i % n) + n) % n);
  useAutoplay(n, LISTING_MS, current, setIndex, paused);

  return (
    <section ref={box} className="grid gap-8 lg:grid-cols-[1fr_1fr] lg:grid-rows-[1fr_auto_auto_1fr] lg:gap-x-16 lg:gap-y-0">
      <div className={`lg:row-start-2 ${flip ? "lg:col-start-2" : "lg:col-start-1"}`}>
        <p className="text-[13px] text-fog">Secondary market</p>
        <h2 className="display mt-3 text-4xl leading-[1.05] sm:text-5xl">
          Plans changed?
          <br />
          <span className="text-jet-deep">Sell your cover.</span>
        </h2>
      </div>

      {/* Slider listing: otomatis, bisa digeser; kartu samping, titik, dan panah bisa diklik.
          HP: hanya kartu aktif (kartu samping disembunyikan) dan tanpa pudar di tepi kiri-kanan. */}
      <div
        className={`flex min-w-0 flex-col items-center gap-4 lg:row-span-4 lg:row-start-1 lg:gap-5 lg:self-center ${flip ? "lg:col-start-1" : "lg:col-start-2"}`}
      >
        <Spotlight
          label="Covers for sale"
          items={listings.map((l) => (
            <ListingCard key={l.key} l={l} />
          ))}
          index={current}
          onChange={go}
          onHover={setPaused}
          sideOpacity={0.4}
          className="w-full py-2 max-md:[&>[data-side=true]]:pointer-events-none max-md:[&>[data-side=true]]:opacity-0! md:py-4 md:[mask-image:linear-gradient(90deg,transparent,black_14%,black_86%,transparent)]"
          itemClassName="max-w-[320px] sm:max-w-[380px]"
        />
        <SpotlightDots
          n={n}
          index={current}
          onChange={go}
          ms={LISTING_MS}
          paused={paused}
          labels={listings.map((l) => `${l.flight} ${l.origin} to ${l.destination}`)}
        />
      </div>

      <div className={`lg:row-start-3 lg:pt-8 ${flip ? "lg:col-start-2" : "lg:col-start-1"}`}>
        <ol className="space-y-5">
          {RESALE_POINTS.map((p, i) => (
            <li key={p.title} className="flex gap-4">
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink text-xs text-white">{i + 1}</span>
              <span>
                <span className="block font-medium">{p.title}</span>
                <span className="mt-1 block text-sm leading-relaxed text-fog">{p.body}</span>
              </span>
            </li>
          ))}
        </ol>
        <Link
          href="/market"
          className="btn-soft mt-9 inline-flex h-11 items-center gap-2 rounded-full px-6 text-[15px] font-medium transition-all duration-300"
        >
          Browse the market <span aria-hidden>→</span>
        </Link>
      </div>
    </section>
  );
}

// ---------- Bayar dengan token apa saja: konversi memakai harga CoinGecko live ----------

// `children`: teks pengantar di kolom kiri kartu; figur tukar token di kolom kanan (desktop).
// Harga asli dari CoinGecko (lewat /api/tokens). Token berganti sendiri sampai pengunjung memilih token di salah satu baris.
export function AnyTokenCard({ children }: { children?: ReactNode }) {
  const { tokens, online } = useTokens();
  const auto = useMemo(() => tokens.filter((t) => t.symbol !== "USDC"), [tokens]);
  const [i, setI] = useState(0);
  const [payMint, setPayMint] = useState<string | null>(null);
  const [outMint, setOutMint] = useState<string | null>(null);
  const manual = payMint !== null || outMint !== null;
  const box = useRef<HTMLDivElement>(null);
  const inView = useInView(box);
  useEffect(() => {
    if (manual || auto.length < 2 || !inView) return;
    const t = setInterval(() => setI((x) => (x + 1) % auto.length), 3000);
    return () => clearInterval(t);
  }, [auto.length, manual, inView]);
  const autoPay = auto[i % Math.max(1, auto.length)];
  const autoOut = auto[(i + 3) % Math.max(1, auto.length)];
  // Token yang dipilih tetap; baris yang belum dipilih tetap memakai token terakhir dari putaran otomatis.
  const pay = tokens.find((t) => t.mint === payMint) ?? autoPay;
  const out = tokens.find((t) => t.mint === outMint) ?? autoOut;
  const premium = 10;
  const payout = 50;

  const freeze = () => {
    if (!manual && autoPay && autoOut) {
      setPayMint(autoPay.mint);
      setOutMint(autoOut.mint);
    }
  };

  return (
    // Tanpa kartu pembungkus: section ini terbuka di atas kanvas supaya LP tidak berisi kotak berturut-turut.
    <div ref={box}>
      <div className="relative grid items-center gap-10 lg:grid-cols-[1fr_minmax(0,28rem)] lg:gap-16">
        {children && <div>{children}</div>}
        <div className="mx-auto w-full max-w-md space-y-3 lg:mr-0">
          <SwapRow
            label="You pay"
            token={pay}
            tokens={tokens}
            onPick={(m) => {
              freeze();
              setPayMint(m);
            }}
            amount={pay ? fmtToken(premium / pay.priceUsd) : "–"}
            note={pay ? `${fmtUsdPrice(pay.priceUsd)} per ${pay.symbol}` : ""}
            tick={manual ? pay?.mint ?? "" : String(i)}
            z="z-30"
          />
          <div className="relative z-10 -my-1 flex justify-center">
            <span className="grid h-9 w-9 place-items-center rounded-full border border-ink/[0.06] bg-white text-fog shadow-sm">↓</span>
          </div>
          <div className="rounded-3xl bg-ink px-5 py-4 text-white">
            <div className="flex items-center justify-between text-sm">
              <span className="text-white/60">Premium to pool</span>
              <span className="font-medium">{premium}.00 USDC</span>
            </div>
            <div className="mt-2 flex items-center justify-between text-sm">
              <span className="text-white/60">Payout if 60+ min late</span>
              <span className="font-medium text-[#7ef0bb]">{payout}.00 USDC</span>
            </div>
          </div>
          <div className="relative z-10 -my-1 flex justify-center">
            <span className="grid h-9 w-9 place-items-center rounded-full border border-ink/[0.06] bg-white text-fog shadow-sm">↓</span>
          </div>
          <SwapRow
            label="You receive"
            token={out}
            tokens={tokens}
            onPick={(m) => {
              freeze();
              setOutMint(m);
            }}
            amount={out ? fmtToken(payout / out.priceUsd) : "–"}
            note={out ? `at ${fmtUsdPrice(out.priceUsd)} now · priced again when you're paid` : "priced at the moment you're paid"}
            tick={manual ? out?.mint ?? "" : String(i)}
            accent
            z="z-20"
          />
          <div className="flex justify-center pt-3">
            <CoinGeckoAttribution offline={!online} />
          </div>
        </div>
      </div>
    </div>
  );
}

function SwapRow({
  label,
  token,
  tokens,
  onPick,
  amount,
  note,
  tick,
  accent,
  z,
}: {
  label: string;
  token?: TokenInfo;
  tokens: TokenInfo[];
  onPick: (mint: string) => void;
  amount: string;
  note: string;
  tick: string;
  accent?: boolean;
  z: string;
}) {
  return (
    <div className={`relative rounded-3xl border border-ink/[0.06] bg-white/85 p-5 backdrop-blur ${z}`}>
      <p className="text-xs text-fog">{label}</p>
      <div className="mt-2 flex items-center justify-between gap-3">
        <span key={tick} className={`animate-swap display truncate text-3xl tabular-nums ${accent ? "text-cash" : "text-ink"}`}>
          {amount}
        </span>
        <TokenPicker token={token} tokens={tokens} onPick={onPick} label={label} />
      </div>
      <p className="mt-1 text-xs text-fog">{note}</p>
    </div>
  );
}

// Pilihan token: daftar token yang lolos saringan, dengan logo dan harga CoinGecko.
function TokenPicker({ token, tokens, onPick, label }: { token?: TokenInfo; tokens: TokenInfo[]; onPick: (mint: string) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${token?.symbol ?? "token"}. Change token`}
        disabled={!tokens.length}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-full bg-canvas py-1.5 pl-1.5 pr-2.5 text-sm font-medium transition-colors duration-300 hover:bg-ink/[0.07]"
      >
        {token ? <TokenBadge symbol={token.symbol} imageUrl={token.imageUrl} size={22} /> : <span className="h-[22px] w-[22px] rounded-full bg-ink/10" />}
        {token?.symbol ?? "···"}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className={`h-3.5 w-3.5 text-fog transition-transform duration-300 ${open ? "rotate-180" : ""}`} aria-hidden>
          <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label={label}
          className="animate-swap absolute right-0 top-full z-40 mt-2 max-h-72 w-64 overflow-auto rounded-2xl border border-ink/[0.06] bg-white p-1.5 shadow-[0_20px_50px_-20px_rgba(11,11,14,0.35)]"
        >
          {tokens.map((t) => (
            <li key={t.mint}>
              <button
                type="button"
                role="option"
                aria-selected={t.mint === token?.mint}
                onClick={() => {
                  onPick(t.mint);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors ${
                  t.mint === token?.mint ? "bg-ink/[0.06]" : "hover:bg-ink/[0.04]"
                }`}
              >
                <TokenBadge symbol={t.symbol} imageUrl={t.imageUrl} size={24} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{t.symbol}</span>
                  <span className="block truncate text-xs text-fog">{t.name}</span>
                </span>
                <span className="font-mono text-xs text-fog">{fmtUsdPrice(t.priceUsd)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- Ringkasan pool ----------

type PoolResp = {
  pool: { totalAssets: number; locked: number; free: number; activePolicies: number; premiumsTotal: number; unearned: number };
  lps: unknown[];
};

// Ajakan jadi penyedia likuiditas: teks di kiri, widget pool dengan angka live dari /api/pool di kanan
// (pola yang sama dengan AnyTokenCard). Tidak menampilkan klaim imbal hasil; detailnya ada di /pool.
export function PoolInvite() {
  const unit = usePoolUnit();
  const [data, setData] = useState<PoolResp | null>(null);
  useEffect(() => {
    api<PoolResp>("/api/pool").then(setData).catch(() => {});
  }, []);
  const p = data?.pool;
  const util = p && p.totalAssets ? Math.round((p.locked / p.totalAssets) * 100) : 0;
  // Premi yang risikonya sudah lewat dan kini menjadi milik LP (rumus yang sama dengan halaman /pool).
  const earned = p ? p.premiumsTotal - p.unearned : 0;

  return (
    // Terbuka di atas kanvas, sama seperti AnyTokenCard.
    <div>
      <div className="relative grid items-center gap-10 lg:grid-cols-[1fr_minmax(0,28rem)] lg:gap-16">
        <div>
          <p className="text-[13px] text-fog">For liquidity providers</p>
          <h2 className="display mt-3 max-w-md text-[34px] leading-[1.05] sm:text-[42px]">Want to earn passively?</h2>
          <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-fog">
            Deposit USDC into the pool that backs every policy. Travelers&apos; premiums flow to the pool, and the pool pays out when flights
            run late. Withdraw your share anytime.
          </p>
          <Link
            href="/pool"
            className="mt-8 inline-flex h-11 items-center gap-2 rounded-full bg-ink px-6 text-[15px] font-medium text-white transition-opacity duration-300 hover:opacity-90"
          >
            Learn more <span aria-hidden>→</span>
          </Link>
        </div>

        <div className="mx-auto w-full max-w-md space-y-3 lg:mr-0">
          <div className="rounded-3xl border border-ink/[0.06] bg-white/85 p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs text-fog">Pool size</p>
              <span className="rounded-full bg-ink/[0.05] px-2.5 py-1 font-mono text-[11px] text-mist">{unit}</span>
            </div>
            <p className="display mt-2 text-3xl tabular-nums">{p ? usdc(p.totalAssets, 0) : "–"}</p>
            <div className="mt-5">
              <div className="mb-2 flex justify-between text-xs text-fog">
                <span>Locked for live policies</span>
                <span className="tabular-nums">{util}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-ink/[0.07]">
                <div className="h-full rounded-full bg-ink transition-all duration-1000" style={{ width: `${Math.max(util, 2)}%` }} />
              </div>
            </div>
          </div>
          <div className="rounded-3xl bg-ink px-5 py-4 text-white">
            <div className="flex items-center justify-between text-sm">
              <span className="text-white/60">Premiums earned by LPs</span>
              <span className="font-medium tabular-nums text-[#7ef0bb]">{p ? usdc(earned, 2) : "–"}</span>
            </div>
            <div className="mt-2 flex items-center justify-between text-sm">
              <span className="text-white/60">Free to underwrite</span>
              <span className="font-medium tabular-nums">{p ? usdc(p.free, 0) : "–"}</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-3xl border border-ink/[0.06] bg-white/85 p-5">
              <p className="text-xs text-fog">Liquidity providers</p>
              <p className="display mt-2 text-2xl tabular-nums">{data ? data.lps.length : "–"}</p>
            </div>
            <div className="rounded-3xl border border-ink/[0.06] bg-white/85 p-5">
              <p className="text-xs text-fog">Active policies</p>
              <p className="display mt-2 text-2xl tabular-nums">{p ? p.activePolicies : "–"}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
