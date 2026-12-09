import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Img, interpolate, Sequence, spring, staticFile, useCurrentFrame as useRawFrame, useVideoConfig } from "remotion";
import { CameraMotionBlur } from "@remotion/motion-blur";
import { LogoMark } from "./parts";
import { C, clamp, display, ease, mono, sans } from "./theme";

// Teaser v4. Kata-kata berjalan dari detik pertama. Bagian tengah memakai komponen asli web
// (kartu payout di hero, tiga langkah, kartu listing jual, grafik market), dibangun ulang di ukuran piksel web lalu diperbesar.

const MINT20 = "rgba(20,241,149,0.2)";

// Semua gerak diperlambat: satu "frame" di kode ini = K frame video.
const K = 1.25;
const useCurrentFrame = () => useRawFrame() / K;

// ---------- Alat gerak ----------

const useT = (at: number, dur = 14) => {
  const f = useCurrentFrame();
  return interpolate(f, [at, at + dur], [0, 1], { ...clamp, easing: ease });
};
const usePop = (at: number, damping = 15) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: f - at, fps, config: { damping, mass: 0.6 } });
};

// Kata muncul dari bawah, tegas.
function W({ at, children, color, style }: { at: number; children: ReactNode; color?: string; style?: CSSProperties }) {
  const t = useT(at, 17);
  return (
    <span style={{ display: "inline-block", overflow: "hidden", verticalAlign: "bottom", paddingTop: "0.06em", marginTop: "-0.06em", paddingBottom: "0.22em", marginBottom: "-0.22em" }}>
      <span style={{ display: "inline-block", transform: `translateY(calc(${(1 - t) * 100}% + ${(1 - t) * 0.3}em))`, color, ...style }}>{children}</span>
    </span>
  );
}
const Words = ({ at, text, gap = 5, color, style }: { at: number; text: string; gap?: number; color?: string; style?: CSSProperties }) => (
  <>
    {text.split(" ").map((w, i) => (
      <span key={i}>
        <W at={at + i * gap} color={color} style={style}>
          {w}
        </W>
        {i < text.split(" ").length - 1 ? " " : ""}
      </span>
    ))}
  </>
);

// Gulung isi saat kunci berganti (sama dengan Roll di SplitHero: geser murni, tanpa fade).
function Roll({ items, at, every, style }: { items: ReactNode[]; at: number; every: number; style?: CSSProperties }) {
  const f = useCurrentFrame();
  const i = Math.max(0, Math.min(items.length - 1, Math.floor((f - at) / every)));
  const local = f - at - i * every;
  const t = i === 0 ? 1 : interpolate(local, [0, 21], [0, 1], { ...clamp, easing: ease });
  return (
    <span style={{ display: "inline-grid", overflow: "hidden", paddingTop: "0.06em", marginTop: "-0.06em", paddingBottom: "0.22em", marginBottom: "-0.22em", ...style }}>
      {i > 0 && t < 1 && <span style={{ gridArea: "1/1", transform: `translateY(calc(${-t * 100}% - ${t * 0.3}em))` }}>{items[i - 1]}</span>}
      <span style={{ gridArea: "1/1", transform: `translateY(calc(${(1 - t) * 100}% + ${(1 - t) * 0.3}em))` }}>{items[i]}</span>
    </span>
  );
}

const Coin = ({ s, size = 28 }: { s: string; size?: number }) => (
  <Img src={staticFile(`tokens/${s}.png`)} style={{ width: size, height: size, borderRadius: size, flex: "none", boxShadow: "0 0 0 1px rgba(30,27,35,0.05)" }} />
);
const Micro = ({ children, style }: { children: ReactNode; style?: CSSProperties }) => (
  <p style={{ margin: 0, fontFamily: mono, fontSize: 11, letterSpacing: "0.14em", textTransform: "uppercase", color: C.fog, ...style }}>{children}</p>
);
const Disp = ({ children, size, style }: { children: ReactNode; size: number; style?: CSSProperties }) => (
  <span style={{ fontFamily: display, fontWeight: 500, letterSpacing: "-0.035em", lineHeight: 1.1, fontSize: size, ...style }}>{children}</span>
);
const Plane = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill={C.ink} style={{ transform: "rotate(90deg)", background: "#fff" }}>
    <path d="M21.5 15.5v-2l-8-5V3a1.5 1.5 0 0 0-3 0v5.5l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5l-2-1.5v-6l8 2.5Z" />
  </svg>
);
const Route = ({ a, b, size = 30 }: { a: string; b: string; size?: number }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
    <Disp size={size}>{a}</Disp>
    <span style={{ position: "relative", height: 0, flex: 1, borderTop: "1px dashed rgba(30,27,35,0.2)" }}>
      <span style={{ position: "absolute", left: "50%", top: 0, transform: "translate(-50%,-50%)", display: "flex" }}>
        <Plane />
      </span>
    </span>
    <Disp size={size}>{b}</Disp>
  </div>
);
// Ukuran piksel web, diperbesar ke layar video.
const Web = ({ scale, children, style }: { scale: number; children: ReactNode; style?: CSSProperties }) => (
  <div style={{ fontFamily: sans, color: C.ink, fontSize: 14, transform: `scale(${scale})`, ...style }}>{children}</div>
);
const Card = ({ children, w, style }: { children: ReactNode; w: number; style?: CSSProperties }) => (
  <div style={{ width: w, background: "#fff", borderRadius: 28, padding: 24, border: "1px solid rgba(11,11,14,0.06)", boxShadow: "0 1px 2px rgba(11,11,14,0.04), 0 8px 24px rgba(11,11,14,0.05)", ...style }}>
    {children}
  </div>
);
function Cursor({ path, f }: { path: [number, number, number][]; f: number }) {
  // path: [frame, x, y]
  const xs = path.map((p) => p[0]);
  const x = interpolate(f, xs, path.map((p) => p[1]), { ...clamp, easing: ease });
  const y = interpolate(f, xs, path.map((p) => p[2]), { ...clamp, easing: ease });
  return (
    <svg width={44} height={44} viewBox="0 0 24 24" style={{ position: "absolute", left: x, top: y, filter: "drop-shadow(0 2px 4px rgba(0,0,0,0.25))" }}>
      <path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.5-6.9L5 19.5Z" fill="#fff" stroke={C.ink} strokeWidth={1.4} strokeLinejoin="round" />
    </svg>
  );
}

const Big = ({ children, color = C.ink, size = 126, style }: { children: ReactNode; color?: string; size?: number; style?: CSSProperties }) => (
  <div style={{ fontFamily: display, fontWeight: 500, letterSpacing: "-0.045em", lineHeight: 1, fontSize: size, color, textAlign: "center", ...style }}>{children}</div>
);

// ---------- Latar: awan bergerak di balik krem tipis, dengan jejak asap pesawat yang tergambar ----------

const TRAILS = [
  [[-100, 900, 2000, 140], [-200, 260, 2100, 760]],
  [[2000, 980, -100, 300], [300, -80, 1500, 1160]],
  [[-100, 700, 2000, 380], [1700, -80, 500, 1160]],
];
// Dirender sekali di bawah semua scene: awan bolak-balik (tanpa loncatan saat film habis), jejak asap muncul bergiliran.
const TRAIL_CYCLE = 230;
function SharedBg() {
  const f = useCurrentFrame();
  const span = 94;
  const u = (f * 0.35) % (span * 2);
  const i = 1 + Math.round(u < span ? u : span * 2 - u);
  const cyc = Math.floor(f / TRAIL_CYCLE);
  const lf = f % TRAIL_CYCLE;
  return (
    <AbsoluteFill style={{ background: C.canvas, overflow: "hidden" }}>
      <Img
        src={staticFile(`film/clouds/${String(i).padStart(3, "0")}.webp`)}
        style={{ position: "absolute", width: 2600, height: 1462, left: -300 - ((f * 0.4) % 400), top: -90, objectFit: "cover", filter: "blur(3px) saturate(0.9)" }}
      />
      <AbsoluteFill style={{ background: "rgba(246,242,236,0.74)" }} />
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        {TRAILS[cyc % TRAILS.length].map(([x0, y0, x1, y1], k) => {
          const t = interpolate(lf, [k * 18, k * 18 + 190], [0, 1.5], clamp);
          const hx = x0 + (x1 - x0) * Math.min(1, t);
          const hy = y0 + (y1 - y0) * Math.min(1, t);
          const tx = x0 + (x1 - x0) * Math.min(1, Math.max(0, t - 0.45));
          const ty = y0 + (y1 - y0) * Math.min(1, Math.max(0, t - 0.45));
          const ang = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI + 90;
          const id = `tr-${cyc}-${k}`;
          return t > 0 && t < 1.45 ? (
            <g key={k}>
              <defs>
                <linearGradient id={id} x1={tx} y1={ty} x2={hx} y2={hy} gradientUnits="userSpaceOnUse">
                  <stop offset="0" stopColor="#fff" stopOpacity="0" />
                  <stop offset="1" stopColor="#fff" stopOpacity="1" />
                </linearGradient>
              </defs>
              <line x1={tx} y1={ty} x2={hx} y2={hy} stroke={`url(#${id})`} strokeWidth={5} strokeLinecap="round" />
              {t < 1 && (
                <g transform={`translate(${hx} ${hy}) rotate(${ang}) translate(-11 -11) scale(${22 / 24})`}>
                  <path d="M21.5 15.5v-2l-8-5V3a1.5 1.5 0 0 0-3 0v5.5l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5l-2-1.5v-6l8 2.5Z" fill={C.mist} opacity={0.55} />
                </g>
              )}
            </g>
          ) : null;
        })}
      </svg>
    </AbsoluteFill>
  );
}
const Bg = ({ children }: { seed?: number; children?: ReactNode }) => <AbsoluteFill>{children}</AbsoluteFill>;

// ---------- 1. Pembuka di langit ----------

const pad = (n: number) => String(Math.max(1, Math.min(96, Math.round(n)))).padStart(3, "0");
function Film({ dir, from, to, dur, children }: { dir: "clouds" | "window"; from: number; to: number; dur: number; children?: ReactNode }) {
  const f = useCurrentFrame();
  const i = interpolate(f, [0, dur], [from, to], clamp);
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <Img src={staticFile(`film/${dir}/${pad(i)}.webp`)} style={{ width: 1920, height: 1080, objectFit: "cover" }} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
}

function OpenLate({ dur }: { dur: number }) {
  return (
    <Film dir="clouds" from={1} to={30} dur={dur}>
      <Big color="#fff" style={{ textShadow: "0 4px 40px rgba(60,35,15,0.35)", marginTop: -120 }}>
        <Words at={4} text="Your flight is late." />
      </Big>
    </Film>
  );
}

function OpenMinutes({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const n = Math.round(interpolate(f, [2, dur - 6], [0, 72], { ...clamp, easing: ease }));
  return (
    <Film dir="window" from={44} to={70} dur={dur}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 24, color: "#fff", fontFamily: display, fontWeight: 500, letterSpacing: "-0.045em", textShadow: "0 4px 40px rgba(0,0,0,0.4)" }}>
        <span style={{ fontSize: 250, width: 340, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{n}</span>
        <span style={{ fontSize: 92 }}>min</span>
      </div>
    </Film>
  );
}

function OpenPayout() {
  return (
    <Bg seed={0}>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <Big size={138}>
        <Words at={0} text="That's a" />{" "}
        <W at={10} color={C.cash}>
          payout.
        </W>
      </Big>
      </AbsoluteFill>
    </Bg>
  );
}

// ---------- 2. Hero: badge telat → titik turun → kartu payout ----------

const SCEN = [
  { flight: "BA117", from: "LHR 🇬🇧", to: "JFK 🇺🇸", late: "72 min late", payout: 50, token: "BONK", amt: "4,166,000", px: "$0.000012" },
  { flight: "SQ322", from: "SIN 🇸🇬", to: "CDG 🇫🇷", late: "95 min late", payout: 40, token: "WIF", amt: "27.40", px: "$1.46" },
  { flight: "LH400", from: "FRA 🇩🇪", to: "JFK 🇺🇸", late: "84 min late", payout: 80, token: "JUP", amt: "142.8", px: "$0.56" },
];

function HeroFlow({ f, s, c, drop, count }: { f: number; s: number; c: number; drop: number; count: [number, number, number] }) {
  const sb = SCEN[s];
  const sc = SCEN[c];
  const badge = useT(0, 22);
  const line = useT(6, 22);
  const card = useT(12, 24);
  const dotY = interpolate(f, [drop, drop + 18], [0, 96], { ...clamp, easing: (x) => x * x });
  const dotOn = f >= drop && f < drop + 19;
  const val = interpolate(f, [count[0], count[0] + 22], [count[1], count[2]], { ...clamp, easing: ease });
  return (
    <div style={{ width: 400, display: "flex", flexDirection: "column", alignItems: "center" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, whiteSpace: "nowrap", borderRadius: 999, background: "#fff", padding: "8px 16px 8px 8px", fontSize: 15, opacity: badge, transform: `translateY(${(1 - badge) * 16}px)` }}>
        <span style={{ display: "grid", placeItems: "center", width: 28, height: 28, borderRadius: 28, background: "rgba(194,73,15,0.15)" }}>
          <span style={{ width: 8, height: 8, borderRadius: 8, background: C.flap }} />
        </span>
        <span style={{ fontWeight: 500 }}>
          Flight {sb.flight}
        </span>
        <span style={{ color: C.mist }}>
          {sb.from} → {sb.to}
        </span>
        <span style={{ fontWeight: 500, color: C.flap }}>{sb.late}</span>
      </div>
      <div style={{ position: "relative", width: 1, height: 96 * line, background: "rgba(255,255,255,0.7)", marginBottom: 96 * (1 - line) }}>
        {dotOn && <span style={{ position: "absolute", left: -5, top: dotY - 5, width: 10, height: 10, borderRadius: 10, background: "#fff" }} />}
      </div>
      <div style={{ width: "100%", borderRadius: 28, background: "#fff", padding: 24, opacity: card, transform: `translateY(${(1 - card) * 20}px)` }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Micro>Payout sent</Micro>
          <span style={{ fontSize: 12, color: C.fog }}>automatically</span>
        </div>
        <p style={{ margin: "12px 0 0", fontFamily: display, fontWeight: 500, letterSpacing: "-0.035em", fontSize: 52, lineHeight: 1, color: C.cash, fontVariantNumeric: "tabular-nums" }}>
          +${Math.round(val)}.00
        </p>
        <div style={{ marginTop: 20, borderRadius: 16, background: C.canvas, padding: 12, display: "flex", alignItems: "center", gap: 12 }}>
          <Coin s={sc.token} />
          <span style={{ flex: 1, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>
            {sc.amt} {sc.token}
          </span>
          <span style={{ fontSize: 12, color: C.fog }}>at {sc.px}</span>
        </div>
      </div>
    </div>
  );
}

// Fase A: langit penuh, kartu di tengah. Fase B: panel krem masuk dari kiri dengan headline web, token berganti.
function HeroScene({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const split = useT(62, 30);
  // badge ganti → titik turun → kartu ganti (urutan sama dengan hero web)
  const s = f < 80 ? 0 : 1;
  const drops = [16, 92];
  const drop = [...drops].reverse().find((d) => f >= d) ?? 16;
  const c = f < 110 ? 0 : 1;
  const count: [number, number, number] = c === 0 ? [34, 0, 50] : [110, SCEN[0].payout, SCEN[1].payout];
  const panelW = 1920 * 0.46 * split;
  const cx = panelW + (1920 - panelW) / 2;
  const zoom = interpolate(f, [0, 60], [1.04, 1], clamp);
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <Bg seed={1} />
      <div style={{ position: "absolute", left: panelW, top: 0, right: 0, bottom: 0, overflow: "hidden" }}>
        <Img src={staticFile("film/sky.webp")} style={{ position: "absolute", width: 1920, height: 1080, left: -(panelW / 2), objectFit: "cover", objectPosition: "50% 30%", transform: `scale(${zoom})` }} />
      </div>
      <div style={{ position: "absolute", left: cx - 200, top: 540 - 170, width: 400, transformOrigin: "200px 170px", transform: `scale(${2.05 - 0.5 * split})` }}>
        <Web scale={1}>
          <HeroFlow f={f} s={s} c={c} drop={drop} count={count} />
        </Web>
      </div>
      {split > 0 && (
        <div style={{ position: "absolute", left: -(1 - split) * 200, top: 0, bottom: 0, width: 1920 * 0.46, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", opacity: split }}>
          <Disp size={68} style={{ display: "block", lineHeight: 1.08, letterSpacing: "-0.02em", width: 640 }}>
            <Words at={70} text="Get paid automatically in" gap={4} />{" "}
            <W at={84}>
              <Roll
                at={78}
                every={32}
                items={SCEN.slice(0, 2).map((x) => (
                  <span key={x.token} style={{ display: "inline-flex", alignItems: "center", gap: 14 }}>
                    <Coin s={x.token} size={58} />
                    {x.token}.
                  </span>
                ))}
              />
            </W>
          </Disp>
        </div>
      )}
    </AbsoluteFill>
  );
}

// ---------- 3. Tiga langkah, hanya kata (judul dan kalimat dari How it works di web) ----------

const STEPS = [
  { t: "Pick your flight.", sub: "Flight number and date." },
  { t: "Prove your ticket.", sub: "Drop the airline's confirmation email." },
  { t: "Late? Paid.", sub: "60+ min late or cancelled." },
];
function StepWords({ per }: { per: number }) {
  const f = useCurrentFrame();
  const cur = Math.min(2, Math.floor(f / per));
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 34 }}>
        <div style={{ display: "flex", gap: 28, fontFamily: mono, fontSize: 22, letterSpacing: "0.14em" }}>
          {["01", "02", "03"].map((n, i) => (
            <span key={n} style={{ color: cur === i ? C.ink : "rgba(30,27,35,0.25)" }}>{n}</span>
          ))}
        </div>
        <Big size={132}>
          <Roll at={0} every={per} items={STEPS.map((x, i) => <span key={i} style={{ color: i === 2 ? C.cash : C.ink }}>{x.t}</span>)} />
        </Big>
        <div style={{ fontFamily: sans, fontSize: 30, color: C.mist }}>
          <Roll at={4} every={per} items={STEPS.map((x, i) => <span key={i}>{x.sub}</span>)} />
        </div>
      </div>
    </AbsoluteFill>
  );
}

// ---------- 3b. Kolase stiker token ----------

const STICK = [
  { s: "BONK", x: 330, y: 250, r: -10, at: 10, z: 190 },
  { s: "WIF", x: 1580, y: 230, r: 9, at: 14, z: 170 },
  { s: "POPCAT", x: 1660, y: 780, r: -7, at: 18, z: 200 },
  { s: "JUP", x: 260, y: 790, r: 12, at: 22, z: 160 },
  { s: "TRUMP", x: 760, y: 170, r: 6, at: 26, z: 140 },
  { s: "MEW", x: 1200, y: 900, r: -12, at: 30, z: 150 },
  { s: "SOL", x: 1220, y: 150, r: -5, at: 34, z: 130 },
  { s: "FARTCOIN", x: 640, y: 910, r: 8, at: 38, z: 140 },
  { s: "USDC", x: 1740, y: 500, r: 4, at: 42, z: 110 },
];
function Sticker({ s: sym, x, y, r, at, z }: (typeof STICK)[number]) {
  const f = useCurrentFrame();
  const p = usePop(at, 12);
  const float = Math.sin((f + at * 3) / 14) * 8;
  return (
    <div style={{ position: "absolute", left: x - z / 2, top: y - z / 2 + float, transform: `scale(${p}) rotate(${r + float * 0.3}deg)`, filter: "drop-shadow(0 14px 22px rgba(30,27,35,0.18))" }}>
      <Img src={staticFile(`tokens/${sym}.png`)} style={{ width: z, height: z, borderRadius: z, border: "6px solid #fff", boxSizing: "border-box" }} />
    </div>
  );
}
function TokenCollage() {
  return (
    <Bg seed={5}>
      {STICK.map((st) => (
        <Sticker key={st.s} {...st} />
      ))}
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
        <Big size={120}>
          <Words at={0} text="In your" />
          <br />
          <Words at={8} text="favorite token." color={C.copper} />
        </Big>
      </AbsoluteFill>
    </Bg>
  );
}

// ---------- 4. Jual cover ----------

function ListingCard({ bought }: { bought: number }) {
  return (
    <Card w={380} style={{ padding: 28 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <Micro>For sale</Micro>
        <span style={{ borderRadius: 999, background: MINT20, padding: "4px 10px", fontSize: 12, fontWeight: 500, color: C.cash }}>Trading open</span>
      </div>
      <div style={{ marginTop: 16 }}>
        <Route a="LHR" b="JFK" />
      </div>
      <p style={{ margin: "6px 0 0", fontSize: 14, color: C.fog }}>BA117 · departs Dec 9, 15:50 · trading closes at departure</p>
      <div style={{ marginTop: 24, display: "flex", justifyContent: "space-between", alignItems: "flex-end", borderTop: "1px solid rgba(30,27,35,0.06)", paddingTop: 20 }}>
        <div>
          <p style={{ margin: 0, fontSize: 12, color: C.fog }}>Asking price</p>
          <p style={{ margin: "4px 0 0" }}>
            <Disp size={36}>$12</Disp>
            <span style={{ marginLeft: 6, fontSize: 16, color: C.fog }}>USDC</span>
          </p>
        </div>
        <div style={{ textAlign: "right" }}>
          <p style={{ margin: 0, fontSize: 12, color: C.fog }}>Pays if 60+ min late</p>
          <p style={{ margin: "4px 0 0" }}>
            <Disp size={36} style={{ color: C.cash }}>
              $50
            </Disp>
          </p>
        </div>
      </div>
      <div style={{ marginTop: 20, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, fontSize: 14 }}>
        <div style={{ borderRadius: 16, background: C.canvas, padding: 12 }}>
          <p style={{ margin: 0, fontSize: 12, color: C.fog }}>Price implies</p>
          <p style={{ margin: "2px 0 0", fontWeight: 500 }}>24% chance of delay</p>
        </div>
        <div style={{ borderRadius: 16, background: C.canvas, padding: 12 }}>
          <p style={{ margin: 0, fontSize: 12, color: C.fog }}>Our model</p>
          <p style={{ margin: "2px 0 0", fontWeight: 500 }}>
            31% <span style={{ fontWeight: 400, color: C.fog }}>· a bargain</span>
          </p>
        </div>
      </div>
      <div style={{ marginTop: 20, height: 44, borderRadius: 999, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontSize: 14, fontWeight: 500, color: "#fff", background: bought > 0 ? C.cash : C.ink, transform: `scale(${1 - 0.04 * Math.sin(Math.min(1, bought * 2) * Math.PI)})` }}>
        {bought > 0 ? "✓ Cover is yours" : "Buy for $12"}
      </div>
    </Card>
  );
}

function Resale({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const words = 0;
  const cardIn = useT(30, 24);
  const click = 74;
  const bought = interpolate(f, [click, click + 8], [0, 1], clamp);
  const toMarket = useT(112, 26);
  const buyerLine = useT(84, 20);
  const oddsLine = useT(138, 20);
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <Bg seed={3} />
      {/* kata pembuka penuh layar */}
      {f < 32 && (
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
          <Big size={130}>
            <Words at={words} text="Plans changed?" />
            <br />
            <Words at={words + 12} text="Sell your cover." color={C.copper} />
          </Big>
        </AbsoluteFill>
      )}
      {f >= 30 && (
        <>
          <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 960, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", opacity: cardIn * (1 - toMarket), transform: `translateY(${-toMarket * 40}px)` }}>
            <Disp size={68} style={{ display: "block", lineHeight: 1.08 }}>
              <Words at={34} text="Sell anytime" />
              <br />
              <Words at={44} text="before takeoff." color={C.copper} />
            </Disp>
            <p style={{ margin: "26px 0 0", fontFamily: sans, fontSize: 26, color: C.mist, opacity: buyerLine }}>The buyer takes the payout.</p>
          </div>
          <div style={{ position: "absolute", left: 1330 - 190, top: 540 - 250, width: 380, transformOrigin: "190px 250px", opacity: cardIn * (1 - toMarket), transform: `translateY(${(1 - cardIn) * 60 - toMarket * 80}px) scale(${1.6 - toMarket * 0.2})` }}>
            <Web scale={1}>
              <ListingCard bought={bought} />
            </Web>
          </div>
          {f < 112 && (
            <Cursor
              f={f}
              path={[
                [44, 1900, 1080],
                [70, 1335, 820],
                [click, 1330, 815],
                [100, 1420, 900],
              ]}
            />
          )}
          {f >= 108 && (
            <>
              <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", opacity: toMarket }}>
                <Big size={130}>
                  <Words at={114} text="The price is the" />
                  <br />
                  <W at={126} color={C.copper}>
                    odds.
                  </W>
                </Big>
                <p style={{ margin: "36px 0 0", fontFamily: sans, fontSize: 26, color: C.mist, opacity: oddsLine }}>
                  A $12 cover that pays $50 means the market sees a 24% chance of delay.
                </p>
              </AbsoluteFill>
            </>
          )}
        </>
      )}
    </AbsoluteFill>
  );
}

// ---------- 5. Penutup: headline web, lalu logo di awan ----------

const END_TOKENS = ["BONK", "WIF", "JUP", "BONK"];
function Headline() {
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <Disp size={92} style={{ display: "block", lineHeight: 1.12, letterSpacing: "-0.02em", textAlign: "center", whiteSpace: "nowrap" }}>
        <Words at={0} text="Onchain flight delay protection," gap={4} />
        <br />
        <Words at={18} text="settled in" />{" "}
        <W at={26}>
          <Roll
            at={30}
            every={22}
            style={{ verticalAlign: "bottom" }}
            items={END_TOKENS.map((t, i) => (
              <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 16 }}>
                <Coin s={t} size={78} />
                {t}.
              </span>
            ))}
          />
        </W>
      </Disp>
    </AbsoluteFill>
  );
}

function EndLogo({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const a = interpolate(f, [4, 16, dur - 10, dur], [0, 1, 1, 0], clamp);
  return (
    <Film dir="clouds" from={60} to={96} dur={dur}>
      <div style={{ display: "flex", alignItems: "center", gap: 26, opacity: a, marginTop: -140 }}>
        <LogoMark size={78} color="#fff" start={4} stagger={4} dur={16} />
        <span style={{ fontFamily: display, fontWeight: 500, fontSize: 86, letterSpacing: "-0.035em", color: "#fff", textShadow: "0 2px 24px rgba(80,50,20,0.3)" }}>mora.fly</span>
      </div>
    </Film>
  );
}

const SHOTS: { dur: number; el: (d: number) => ReactNode }[] = [
  { dur: 46, el: (d) => <OpenLate dur={d} /> },
  { dur: 34, el: (d) => <OpenMinutes dur={d} /> },
  { dur: 30, el: () => <OpenPayout /> },
  { dur: 140, el: (d) => <HeroScene dur={d} /> },
  { dur: 108, el: () => <StepWords per={36} /> },
  { dur: 62, el: () => <TokenCollage /> },
  { dur: 176, el: (d) => <Resale dur={d} /> },
  { dur: 96, el: () => <Headline /> },
  { dur: 64, el: (d) => <EndLogo dur={d} /> },
];
const CUTS = SHOTS.map((_, i) => Math.round(SHOTS.slice(0, i).reduce((s, x) => s + x.dur, 0) * K));
export const V4_FRAMES = Math.round(SHOTS.reduce((s, x) => s + x.dur, 0) * K);

// Tiap scene mulai OV frame lebih awal dan saling melebur dengan scene sebelumnya.
const OV = 14;
function Fade({ len, inn, out, children }: { len: number; inn: boolean; out: boolean; children: ReactNode }) {
  const f = useRawFrame();
  const a = inn ? interpolate(f, [0, OV], [0, 1], { ...clamp, easing: ease }) : 1;
  const b = out ? interpolate(f, [len - OV, len], [1, 0], { ...clamp, easing: ease }) : 1;
  return <AbsoluteFill style={{ opacity: a * b, transform: `scale(${1.015 - 0.015 * a})` }}>{children}</AbsoluteFill>;
}

export function TeaserV4() {
  return (
    <CameraMotionBlur shutterAngle={200} samples={8}>
      <AbsoluteFill style={{ background: C.canvas }}>
        <SharedBg />
        {SHOTS.map((s, i) => {
          const from = CUTS[i] - (i ? OV : 0);
          const end = i < SHOTS.length - 1 ? CUTS[i + 1] : V4_FRAMES;
          const len = end - from;
          return (
            <Sequence key={i} from={from} durationInFrames={len}>
              <Fade len={len} inn={i > 0} out={i < SHOTS.length - 1}>
                {s.el(s.dur)}
              </Fade>
            </Sequence>
          );
        })}
      </AbsoluteFill>
    </CameraMotionBlur>
  );
}
