"use client";

// Peta alur produk (pola referensi harmonic.gg): bagan landscape berisi kotak-kotak pelaku (traveler, LP, pool,
// program, sumber data, Jupiter, pasar resale) yang dihubungkan garis lengkung. Section menempel di layar dan
// tiap langkah scroll menyalakan bagian bagan yang sedang diceritakan; sisanya memudar.
// Di HP bagan tetap landscape (lebar tetap) dan digeser supaya bagian yang menyala ada di tengah.

import { useEffect, useRef, useState } from "react";

type Side = "l" | "r" | "t" | "b";
type Node = { id: string; kind: string; name: string; sub: string; x: number; y: number; w?: number; h?: number; dark?: boolean };
type Edge = { id: string; from: [string, Side, number?]; to: [string, Side, number?]; dashed?: boolean };

const W = 1200;
const H = 560;
const NW = 180;
const NH = 66;

const NODES: Node[] = [
  { id: "airlabs", kind: "DATA", name: "AirLabs", sub: "tracks the flight", x: 380, y: 20 },
  { id: "avstack", kind: "DATA", name: "aviationstack", sub: "confirms it", x: 640, y: 20 },
  { id: "keeper", kind: "CHECKER", name: "Flight checker", sub: "writes status onchain", x: 510, y: 150 },
  { id: "traveler", kind: "SOURCE", name: "Traveler", sub: "pays in any token", x: 20, y: 290 },
  { id: "jupIn", kind: "SWAP", name: "Jupiter", sub: "token → USDC", x: 258, y: 290 },
  { id: "program", kind: "SOLANA PROGRAM", name: "mora.fly", sub: "policies & payouts", x: 490, y: 282, w: 220, h: 82, dark: true },
  { id: "jupOut", kind: "SWAP", name: "Jupiter", sub: "USDC → your token", x: 762, y: 290 },
  { id: "wallet", kind: "DESTINATION", name: "Traveler wallet", sub: "BONK, WIF, SOL…", x: 1000, y: 290 },
  { id: "lp", kind: "SOURCE", name: "Liquidity provider", sub: "deposits USDC", x: 20, y: 470 },
  { id: "pool", kind: "VAULT", name: "Shared USDC pool", sub: "backs every payout", x: 490, y: 470, w: 220 },
  { id: "resale", kind: "MARKET", name: "Resale market", sub: "sell before takeoff", x: 1000, y: 470 },
];

const EDGES: Edge[] = [
  { id: "t-j", from: ["traveler", "r"], to: ["jupIn", "l"] },
  { id: "j-p", from: ["jupIn", "r"], to: ["program", "l"] },
  { id: "lp-pool", from: ["lp", "r", -10], to: ["pool", "l", -10] },
  { id: "pool-lp", from: ["pool", "l", 14], to: ["lp", "r", 14], dashed: true },
  { id: "pool-p", from: ["pool", "t"], to: ["program", "b"] },
  { id: "a-k", from: ["airlabs", "b"], to: ["keeper", "t", -40] },
  { id: "v-k", from: ["avstack", "b"], to: ["keeper", "t", 40] },
  { id: "k-p", from: ["keeper", "b"], to: ["program", "t"] },
  { id: "p-j", from: ["program", "r"], to: ["jupOut", "l"] },
  { id: "j-w", from: ["jupOut", "r"], to: ["wallet", "l"] },
  { id: "w-r", from: ["wallet", "b"], to: ["resale", "t"] },
];

const STEPS: { tag: string; title: string; body: string; nodes: string[]; edges: string[] }[] = [
  {
    tag: "COVER",
    title: "You buy cover in any token.",
    body: "Pay in USDC or any Solana token. Jupiter swaps it to USDC, and the program writes your policy onchain.",
    nodes: ["traveler", "jupIn", "program"],
    edges: ["t-j", "j-p"],
  },
  {
    tag: "POOL",
    title: "Liquidity providers back every policy.",
    body: "LPs deposit USDC into one shared pool. Each new policy reserves its payout from it.",
    nodes: ["lp", "pool", "program"],
    edges: ["lp-pool", "pool-p"],
  },
  {
    tag: "FLIGHT DATA",
    title: "Two sources watch your flight.",
    body: "AirLabs tracks the flight and aviationstack confirms a delay or cancellation. If they disagree, nothing pays until a person checks.",
    nodes: ["airlabs", "avstack", "keeper", "program"],
    edges: ["a-k", "v-k", "k-p"],
  },
  {
    tag: "PAYOUT",
    title: "60+ minutes late or cancelled? You get paid.",
    body: "The program pays from the pool. Jupiter swaps the USDC into the token you picked and sends it to your wallet.",
    nodes: ["pool", "program", "jupOut", "wallet"],
    edges: ["pool-p", "p-j", "j-w"],
  },
  {
    tag: "ON TIME",
    title: "On time? The premium stays in the pool.",
    body: "LPs earn it. Each pool share is worth a little more, and they take it home when they withdraw.",
    nodes: ["pool", "lp"],
    edges: ["pool-lp"],
  },
  {
    tag: "RESALE",
    title: "Plans changed? Sell your cover.",
    body: "List the policy on the market before takeoff. Whoever buys it gets the payout if the flight is late.",
    nodes: ["wallet", "resale"],
    edges: ["w-r"],
  },
];

const byId = Object.fromEntries(NODES.map((n) => [n.id, n]));
const size = (n: Node) => [n.w ?? NW, n.h ?? NH] as const;

function anchor([id, side, off = 0]: [string, Side, number?]) {
  const n = byId[id];
  const [w, h] = size(n);
  const cx = n.x + w / 2;
  const cy = n.y + h / 2;
  // Titik di sisi kotak + arah keluar dari sisi itu.
  if (side === "l") return { x: n.x, y: cy + off, dx: -1, dy: 0 };
  if (side === "r") return { x: n.x + w, y: cy + off, dx: 1, dy: 0 };
  if (side === "t") return { x: cx + off, y: n.y, dx: 0, dy: -1 };
  return { x: cx + off, y: n.y + h, dx: 0, dy: 1 };
}

// Kurva Bezier: keluar tegak lurus dari sisi asal, masuk tegak lurus ke sisi tujuan.
function pathOf(e: Edge) {
  const a = anchor(e.from);
  const b = anchor(e.to);
  const k = Math.max(24, Math.hypot(b.x - a.x, b.y - a.y) * 0.45);
  return `M ${a.x} ${a.y} C ${a.x + a.dx * k} ${a.y + a.dy * k}, ${b.x + b.dx * k} ${b.y + b.dy * k}, ${b.x} ${b.y}`;
}

const INK = "#1e1b23";
const DOT = "#9a4f0e"; // jet-deep
const MOBILE_W = 900; // lebar bagan di HP (px)
const STICKY_TOP = 96; // tinggi area navbar

export function FlowMap() {
  const wrap = useRef<HTMLElement>(null);
  const pan = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [shift, setShift] = useState(0);

  // Posisi scroll di dalam section → langkah yang aktif.
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      const el = wrap.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const span = r.height - (window.innerHeight - STICKY_TOP);
      const p = span > 0 ? Math.min(1, Math.max(0, (STICKY_TOP - r.top) / span)) : 0;
      setStep(Math.min(STEPS.length - 1, Math.floor(p * STEPS.length)));
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
  }, []);

  // HP: geser bagan supaya titik tengah kotak-kotak yang menyala ada di tengah layar.
  useEffect(() => {
    const box = pan.current;
    if (!box) return;
    const fit = () => {
      const vw = box.clientWidth;
      if (vw >= MOBILE_W) return setShift(0);
      const xs = STEPS[step].nodes.map((id) => byId[id].x + size(byId[id])[0] / 2);
      const mid = ((Math.min(...xs) + Math.max(...xs)) / 2) * (MOBILE_W / W);
      setShift(Math.min(0, Math.max(vw - MOBILE_W, vw / 2 - mid)));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [step]);

  const goTo = (i: number) => {
    const el = wrap.current;
    if (!el) return;
    const span = el.offsetHeight - (window.innerHeight - STICKY_TOP);
    const top = el.getBoundingClientRect().top + window.scrollY - STICKY_TOP;
    window.scrollTo({ top: top + span * ((i + 0.5) / STEPS.length), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };

  const s = STEPS[step];
  const onNode = new Set(s.nodes);
  const onEdge = new Set(s.edges);

  return (
    <section ref={wrap} className="relative" style={{ height: `calc(${STEPS.length * 55}svh + 100svh)` }}>
      <div className="sticky flex flex-col justify-center" style={{ top: STICKY_TOP, height: `calc(100svh - ${STICKY_TOP}px)` }}>
        <div className="flex items-end justify-between gap-6">
          <div>
            <p className="text-[13px] text-fog">Under the hood</p>
            <h2 className="display mt-3 text-[30px] leading-[1.08] sm:text-[40px]">One policy, from purchase to payout.</h2>
          </div>
        </div>

        {/* Bagan. Di HP: lebar tetap MOBILE_W, digeser sesuai langkah. */}
        <div ref={pan} className="mt-8 overflow-hidden max-md:-mx-4">
          <div
            className="transition-transform duration-700 ease-out-soft"
            style={{ width: "max(100%, " + MOBILE_W + "px)", transform: `translateX(${shift}px)` }}
          >
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="block h-auto w-full md:max-h-[calc(100svh-360px)]"
              role="img"
              aria-label="How mora.fly works: travelers pay in any token, swapped to USDC by Jupiter into the Solana program. Liquidity providers fund a shared USDC pool. AirLabs and aviationstack flight data reach the program through a flight checker. Payouts go from the pool, through Jupiter, to the traveler's wallet in the token they chose. Unused premiums stay with LPs, and policies can be resold before takeoff."
            >
              <defs>
                <marker id="fm-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0,1 L9,5 L0,9" fill="none" stroke={INK} strokeWidth="1.4" />
                </marker>
              </defs>

              {EDGES.map((e) => {
                const on = onEdge.has(e.id);
                const d = pathOf(e);
                return (
                  <g key={e.id} style={{ opacity: on ? 1 : 0.16, transition: "opacity 400ms" }}>
                    <path d={d} fill="none" stroke={INK} strokeWidth={1.4} strokeDasharray={e.dashed ? "4 5" : undefined} markerEnd="url(#fm-arrow)" />
                    {on && (
                      // Titik berjalan; disembunyikan bila pengguna minta gerak dikurangi.
                      <circle key={`${e.id}-${step}`} r={3.5} fill={DOT} className="motion-reduce:hidden">
                        <animateMotion dur="1.8s" repeatCount="indefinite" path={d} />
                      </circle>
                    )}
                  </g>
                );
              })}

              {NODES.map((n) => {
                const [w, h] = size(n);
                const on = onNode.has(n.id);
                const fg = n.dark ? "#ffffff" : INK;
                const muted = n.dark ? "rgba(255,255,255,0.6)" : "#766c68";
                return (
                  <g key={n.id} transform={`translate(${n.x} ${n.y})`} style={{ opacity: on ? 1 : 0.3, transition: "opacity 400ms" }}>
                    <rect width={w} height={h} rx={12} fill={n.dark ? INK : "#ffffff"} stroke={n.dark ? INK : "rgba(30,27,35,0.22)"} />
                    <text x={14} y={20} fill={muted} fontSize={9.5} letterSpacing="0.08em" style={{ fontFamily: "var(--font-geist-mono), monospace" }}>
                      {n.kind}
                    </text>
                    <text x={14} y={h / 2 + 6} fill={fg} fontSize={16} fontWeight={500}>
                      {n.name}
                    </text>
                    <text x={14} y={h - 12} fill={muted} fontSize={10.5} style={{ fontFamily: "var(--font-geist-mono), monospace" }}>
                      {n.sub}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Teks langkah aktif + penanda langkah. */}
        <div className="mt-8 grid gap-6 md:grid-cols-[1fr_auto] md:items-end">
          <div key={step} className="cycler-in min-h-[140px] max-w-xl" aria-live="polite">
            <p className="micro text-jet-deep">
              {String(step + 1).padStart(2, "0")} · {s.tag}
            </p>
            <p className="display mt-2 text-[24px] leading-[1.15] sm:text-[28px]">{s.title}</p>
            <p className="mt-2 text-[15px] leading-relaxed text-fog">{s.body}</p>
          </div>
          <div className="flex gap-1.5" role="tablist" aria-label="Steps">
            {STEPS.map((x, i) => (
              <button
                key={x.tag}
                type="button"
                role="tab"
                aria-selected={i === step}
                aria-label={`${i + 1}. ${x.title}`}
                onClick={() => goTo(i)}
                className="group grid h-6 place-items-center"
              >
                <span className={`block h-1 rounded-full transition-all duration-300 ${i === step ? "w-8 bg-ink" : "w-4 bg-ink/15 group-hover:bg-ink/30"}`} />
              </button>
            ))}
          </div>
        </div>

        {/* Semua langkah untuk pembaca layar. */}
        <ol className="sr-only">
          {STEPS.map((x) => (
            <li key={x.tag}>
              {x.title} {x.body}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
