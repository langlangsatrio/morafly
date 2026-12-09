import { AbsoluteFill, interpolate, Sequence, useCurrentFrame } from "remotion";
import { BoardingPassStamp, CloudsArc, TinyPlane, WindowShot } from "./opener";
import { Caret, Coin, LogoMark, usePop } from "./parts";
import { C, clamp, display, ease, mono, sans } from "./theme";

// Teaser v3: pembuka sinematik (langit, jendela), montase benda bandara dengan bentuk bebas,
// lalu bagian tengah ala Juice (kata-kata kinetik di latar polos, stiker token, mock UI), penutup logo.

const scramble = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const flip = (target: string, f: number, settle: number, seed = 0) =>
  target
    .split("")
    .map((ch, i) => (ch === " " || f >= settle + i ? ch : scramble[(Math.floor(f / 2) * 7 + i * 13 + seed) % scramble.length]))
    .join("");

// ---------- Bandara ----------

// Papan keberangkatan penuh layar. Status BA117 berganti dari ON TIME ke DELAYED 72.
const BOARD = [
  ["18:05", "EK73", "DUBAI", "A12", "BOARDING"],
  ["18:20", "SQ634", "SINGAPORE", "C04", "ON TIME"],
  ["18:40", "BA117", "NEW YORK JFK", "B32", "*"],
  ["18:55", "QF44", "SYDNEY", "D21", "ON TIME"],
  ["19:10", "LH903", "FRANKFURT", "A03", "ON TIME"],
  ["19:25", "JL42", "TOKYO HND", "E08", "ON TIME"],
];
function DepartureBoard({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const push = interpolate(f, [0, dur], [1, 1.07], { ...clamp, easing: ease });
  const cols = [90, 330, 570, 1150, 1330];
  return (
    <AbsoluteFill style={{ background: "#141217", overflow: "hidden" }}>
      <AbsoluteFill style={{ transform: `scale(${push})`, transformOrigin: "960px 470px", fontFamily: mono, fontWeight: 600 }}>
        <div style={{ position: "absolute", top: 120, left: 90, fontSize: 30, letterSpacing: 8, color: C.gold }}>DEPARTURES</div>
        {["TIME", "FLIGHT", "DESTINATION", "GATE", "STATUS"].map((h, i) => (
          <div key={h} style={{ position: "absolute", top: 200, left: cols[i], fontSize: 22, letterSpacing: 5, color: "#8a8088" }}>{h}</div>
        ))}
        {BOARD.map((row, r) => {
          const y = 260 + r * 118;
          const hot = row[1] === "BA117";
          return (
            <div key={r} style={{ position: "absolute", top: y, left: 0, right: 0, height: 100 }}>
              {hot && <div style={{ position: "absolute", left: 40, right: 40, top: -8, bottom: -8, background: "rgba(245,168,58,0.1)", borderRadius: 8 }} />}
              {row.map((cell, c) => {
                const text = cell === "*" ? (f < 14 ? "ON TIME" : flip("DELAYED 72", f, 14, r)) : cell;
                const late = cell === "*" && f >= 14;
                return (
                  <div key={c} style={{ position: "absolute", left: cols[c], top: 0, display: "flex", gap: 4 }}>
                    {text.split("").map((ch, i) => (
                      <span
                        key={i}
                        style={{
                          width: 38,
                          height: 74,
                          background: "#25212a",
                          borderRadius: 6,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: 46,
                          color: late ? C.gold : "#efe9e0",
                          boxShadow: "inset 0 -37px 0 0 rgba(0,0,0,0.18)",
                        }}
                      >
                        {ch === " " ? "" : ch}
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
          );
        })}
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

// Jam bandara di gate: jarum menit berlari 72 menit, sektor waktu yang hilang terisi oranye.
function GateClock({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const mins = interpolate(f, [4, dur - 6], [0, 72], { ...clamp, easing: ease });
  const cx = 960;
  const cy = 540;
  const R = 330;
  const start = 40; // 18:40
  const m = start + mins;
  const minA = (m / 60) * 360;
  const hourA = ((18 + m / 60) % 12) * 30;
  const pt = (deg: number, r: number) => [cx + Math.sin((deg * Math.PI) / 180) * r, cy - Math.cos((deg * Math.PI) / 180) * r];
  const a0 = (start / 60) * 360;
  const sweep = (mins / 60) * 360;
  const sector = () => {
    // sektor dari 18:40 sampai sekarang (bisa lebih dari satu putaran: gambar penuh lalu sisa)
    const r = R - 40;
    if (sweep <= 0.1) return "";
    if (sweep >= 359.9) return `M${cx} ${cy - r}A${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r}Z`;
    const [x0, y0] = pt(a0, r);
    const [x1, y1] = pt(a0 + sweep, r);
    return `M${cx} ${cy}L${x0} ${y0}A${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${x1} ${y1}Z`;
  };
  const hh = Math.floor(18 + m / 60);
  const mm = Math.floor(m % 60);
  return (
    <AbsoluteFill style={{ background: "#d9d2c6" }}>
      <svg width={1920} height={1080}>
        {(() => {
          const ring = (r: number, deg: number, color: string, w: number) => {
            const c = 2 * Math.PI * r;
            return (
              <circle cx={cx} cy={cy} r={r} fill="none" stroke={color} strokeWidth={w} strokeLinecap="round"
                strokeDasharray={`${(Math.min(deg, 360) / 360) * c} ${c}`} transform={`rotate(${a0 - 90} ${cx} ${cy})`} />
            );
          };
          return (
            <>
              <circle cx={cx} cy={cy} r={R + 70} fill="none" stroke="rgba(30,27,35,0.1)" strokeWidth={22} />
              {ring(R + 70, sweep, C.gold, 22)}
              {sweep > 360 && ring(R + 104, sweep - 360, C.flap, 22)}
            </>
          );
        })()}
        <circle cx={cx} cy={cy} r={R + 26} fill="#2a252d" />
        <circle cx={cx} cy={cy} r={R} fill="#fbf8f2" />
        {Array.from({ length: 60 }, (_, k) => {
          const [x1, y1] = pt(k * 6, R - 18);
          const [x2, y2] = pt(k * 6, k % 5 === 0 ? R - 70 : R - 38);
          return <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} stroke={C.ink} strokeWidth={k % 5 === 0 ? 12 : 4} />;
        })}
        {(() => {
          const [hx, hy] = pt(hourA, R * 0.5);
          const [mx, my] = pt(minA, R * 0.82);
          return (
            <>
              <line x1={cx} y1={cy} x2={hx} y2={hy} stroke={C.ink} strokeWidth={22} strokeLinecap="round" />
              <line x1={cx} y1={cy} x2={mx} y2={my} stroke={C.ink} strokeWidth={14} strokeLinecap="round" />
              <circle cx={cx} cy={cy} r={18} fill={C.flap} />
            </>
          );
        })()}
      </svg>
      <div style={{ position: "absolute", left: 120, top: 120, fontFamily: mono, fontWeight: 600, fontSize: 30, letterSpacing: 6, color: C.ink }}>GATE B32</div>
      <div style={{ position: "absolute", right: 120, bottom: 120, fontFamily: mono, fontWeight: 600, fontSize: 64, color: mins >= 60 ? C.flap : C.ink, textAlign: "right" }}>
        <div style={{ fontSize: 24, letterSpacing: 5, color: C.fog }}>{mins >= 60 ? `+${Math.round(mins)} MIN` : "SCHEDULED 18:40"}</div>
        {String(hh).padStart(2, "0")}:{String(mm).padStart(2, "0")}
      </div>
    </AbsoluteFill>
  );
}

// Tag bagasi berayun di atas ban berjalan.
function BagTag({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const swing = Math.sin(f / 4.2) * 9 * Math.exp(-f / 30) + 3;
  const belt = (f * 14) % 120;
  return (
    <AbsoluteFill style={{ background: "#2b282d", overflow: "hidden" }}>
      {Array.from({ length: 20 }, (_, k) => (
        <div key={k} style={{ position: "absolute", left: k * 120 - belt, top: 0, width: 4, height: 1080, background: "#1d1b1f" }} />
      ))}
      <div
        style={{
          position: "absolute",
          left: 960 - 230,
          top: -40,
          width: 460,
          height: 1000,
          transform: `rotate(${swing}deg)`,
          transformOrigin: "230px 0px",
        }}
      >
        <div style={{ position: "absolute", left: 225, top: 0, width: 10, height: 120, background: "#c9c1b4" }} />
        <div style={{ position: "absolute", top: 110, width: 460, height: 900, background: "#fbf8f2", borderRadius: 26, overflow: "hidden", fontFamily: mono, fontWeight: 600, color: C.ink }}>
          <div style={{ position: "absolute", left: 200, top: 30, width: 60, height: 60, borderRadius: 60, background: "#2b282d" }} />
          <div style={{ position: "absolute", top: 130, left: 0, right: 0, height: 90, background: C.gold }} />
          <div style={{ position: "absolute", top: 150, left: 40, fontSize: 40, letterSpacing: 6 }}>PRIORITY</div>
          <div style={{ position: "absolute", top: 260, left: 40, fontSize: 200, letterSpacing: -6, lineHeight: 1 }}>JFK</div>
          <div style={{ position: "absolute", top: 480, left: 40, fontSize: 34, letterSpacing: 4, color: C.fog }}>BA117 · LHR</div>
          <div style={{ position: "absolute", top: 560, left: 40, right: 40, height: 220, display: "flex", gap: 5 }}>
            {Array.from({ length: 44 }, (_, k) => (
              <div key={k} style={{ width: (k * 7) % 3 === 0 ? 7 : 3, height: "100%", background: C.ink }} />
            ))}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

// ---------- Kata-kata kinetik ala Juice ----------

// Satu kata muncul tegas (scale turun cepat), tanpa fade panjang.
function Word({ at, children, color = C.ink, size = 220 }: { at: number; children: React.ReactNode; color?: string; size?: number }) {
  const f = useCurrentFrame();
  if (f < at) return <span style={{ visibility: "hidden", fontSize: size }}>{children}</span>;
  const t = interpolate(f, [at, at + 7], [0, 1], { ...clamp, easing: ease });
  return (
    <span style={{ display: "inline-block", fontSize: size, color, transform: `translateY(${(1 - t) * 40}px) scale(${1.1 - 0.1 * t})`, opacity: Math.min(1, t * 3) }}>
      {children}
    </span>
  );
}

const Stage = ({ children, bg = C.canvas }: { children: React.ReactNode; bg?: string }) => (
  <AbsoluteFill style={{ background: bg, alignItems: "center", justifyContent: "center", fontFamily: display, fontWeight: 500, letterSpacing: "-0.045em", lineHeight: 0.95, color: C.ink }}>
    {children}
  </AbsoluteFill>
);

function KFlightDelayed() {
  return (
    <Stage>
      <div style={{ display: "flex", gap: 50 }}>
        <Word at={0}>Flight</Word>
        <Word at={9} color={C.flap}>delayed?</Word>
      </div>
    </Stage>
  );
}

function KMinutes({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const n = Math.round(interpolate(f, [0, dur - 8], [0, 72], { ...clamp, easing: ease }));
  const over = n >= 60;
  return (
    <Stage bg={over ? C.ink : C.canvas}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 30, color: over ? C.gold : C.ink }}>
        <span style={{ fontFamily: mono, fontWeight: 600, fontSize: 420, letterSpacing: "-0.06em", width: 520, textAlign: "right" }}>{n}</span>
        <span style={{ fontSize: 140 }}>min</span>
      </div>
      <div style={{ position: "absolute", bottom: 150, fontFamily: mono, fontSize: 30, letterSpacing: 6, color: over ? C.gold : C.fog, opacity: over ? 1 : 0.6 }}>
        {over ? "OVER 60 · PAYOUT TRIGGERED" : "WAITING FOR 60"}
      </div>
    </Stage>
  );
}

function KGetPaid() {
  return (
    <Stage>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
        <div style={{ display: "flex", gap: 46 }}>
          <Word at={0}>Get</Word>
          <Word at={5}>paid</Word>
        </div>
        <Word at={13} color={C.copper} size={180}>automatically.</Word>
      </div>
    </Stage>
  );
}

// "in BONK" dengan nama token berputar dan stiker koin bermunculan (kolase).
const ROLL = ["BONK", "WIF", "POPCAT", "JUP", "TRUMP", "SOL", "USDC", "BONK"];
const STICKERS = [
  { s: "WIF", x: 260, y: 210, r: -12, at: 4 },
  { s: "POPCAT", x: 1540, y: 180, r: 10, at: 8 },
  { s: "JUP", x: 1640, y: 760, r: -8, at: 12 },
  { s: "SOL", x: 230, y: 800, r: 14, at: 16 },
  { s: "TRUMP", x: 700, y: 120, r: 6, at: 20 },
  { s: "MEW", x: 1220, y: 880, r: -14, at: 24 },
  { s: "FARTCOIN", x: 560, y: 900, r: 9, at: 28 },
];
function Sticker({ s, x, y, r, at }: { s: string; x: number; y: number; r: number; at: number }) {
  const p = usePop(at, 11);
  return (
    <div style={{ position: "absolute", left: x - 80, top: y - 80, transform: `scale(${p}) rotate(${r}deg)`, filter: "drop-shadow(0 10px 18px rgba(30,27,35,0.18))" }}>
      <Coin symbol={s} size={160} />
    </div>
  );
}
const rollW = (t: string) => 170 + 36 + t.length * 160 + 40;
function KInToken({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  // diam sebentar di tiap nama token, lalu meluncur ke berikutnya
  const step = interpolate(f, [2, dur - 8], [0, ROLL.length - 1], clamp);
  const i = Math.min(ROLL.length - 1, Math.floor(step));
  const local = step - i;
  const frac = i >= ROLL.length - 1 ? 0 : local < 0.45 ? 0 : ease((local - 0.45) / 0.55);
  const lineH = 230;
  return (
    <Stage>
      {STICKERS.map((st) => (
        <Sticker key={st.s} {...st} />
      ))}
      <div style={{ display: "flex", alignItems: "center", gap: 50 }}>
        <span style={{ fontSize: 220 }}>in</span>
        <div style={{ height: lineH, overflow: "hidden", position: "relative", width: rollW(ROLL[i]) + (rollW(ROLL[Math.min(i + 1, ROLL.length - 1)]) - rollW(ROLL[i])) * frac }}>
          <div style={{ transform: `translateY(${-(i + frac) * lineH}px)` }}>
            {ROLL.map((t, k) => (
              <div key={k} style={{ height: lineH, display: "flex", alignItems: "center", gap: 36, fontSize: 220, color: C.copper }}>
                <Coin symbol={t} size={170} />
                {t}
              </div>
            ))}
          </div>
        </div>
      </div>
    </Stage>
  );
}

// Mock UI: ketik nomor penerbangan, lalu kartu berubah Covered → Paid.
function KMockUI({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const typed = "BA117".slice(0, Math.max(0, Math.floor((f - 4) / 3)));
  const covered = f >= 26;
  const paid = f >= 46;
  const pop = usePop(26, 13);
  const pop2 = usePop(46, 12);
  return (
    <Stage bg="#efe8dd">
      <div style={{ width: 1180, transform: "scale(1.15)", background: "#fff", borderRadius: 40, padding: 56, boxShadow: "0 30px 80px rgba(30,27,35,0.12)", fontFamily: sans, letterSpacing: "-0.01em" }}>
        <div style={{ fontFamily: mono, fontSize: 24, letterSpacing: 5, color: C.fog }}>FLIGHT NUMBER</div>
        <div style={{ marginTop: 16, height: 130, borderRadius: 24, border: `3px solid ${covered ? C.line : C.gold}`, display: "flex", alignItems: "center", padding: "0 36px", fontFamily: mono, fontWeight: 600, fontSize: 84, color: C.ink }}>
          {typed}
          {!covered && <Caret color={C.copper} h="0.85em" />}
        </div>
        <div style={{ marginTop: 34, height: 130, borderRadius: 24, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 36px", background: paid ? C.cash : covered ? C.ink : C.gold, color: paid || covered ? "#fff" : C.ink, transform: `scale(${paid ? 0.96 + 0.04 * pop2 : covered ? 0.96 + 0.04 * pop : 1})` }}>
          <span style={{ fontFamily: display, fontWeight: 500, fontSize: 56 }}>{paid ? "Paid" : covered ? "Covered" : "Cover this flight"}</span>
          <span style={{ fontFamily: mono, fontWeight: 600, fontSize: 48, display: "flex", alignItems: "center", gap: 18 }}>
            {paid ? (
              <>
                +50 <Coin symbol="BONK" size={64} />
              </>
            ) : covered ? (
              "BA117 · LHR→JFK"
            ) : (
              "$3"
            )}
          </span>
        </div>
      </div>
    </Stage>
  );
}

// ---------- Penutup ----------

function Close({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const a = interpolate(f, [6, 18, dur - 10, dur], [0, 1, 1, 0], clamp);
  return (
    <CloudsArc from={60} to={96} dur={dur}>
      <TinyPlane x0={1250} x1={1560} dur={dur} lift={40} size={20} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingBottom: 260, opacity: a }}>
        <div style={{ display: "flex", alignItems: "center", gap: 26 }}>
          <LogoMark size={70} color="#fff" start={6} stagger={4} dur={16} />
          <span style={{ fontFamily: display, fontWeight: 500, fontSize: 78, letterSpacing: "-0.035em", color: "#fff", textShadow: "0 2px 24px rgba(80,50,20,0.3)" }}>mora.fly</span>
        </div>
      </AbsoluteFill>
    </CloudsArc>
  );
}

const SHOTS: { dur: number; el: (d: number) => React.ReactNode }[] = [
  { dur: 40, el: (d) => (<CloudsArc from={1} to={26} dur={d}><TinyPlane x0={260} x1={700} dur={d} /></CloudsArc>) },
  { dur: 26, el: (d) => <WindowShot dur={d} /> },
  { dur: 40, el: (d) => <DepartureBoard dur={d} /> },
  { dur: 30, el: (d) => <GateClock dur={d} /> },
  { dur: 40, el: (d) => <BoardingPassStamp dur={d} hit={16} /> },
  { dur: 26, el: (d) => <BagTag dur={d} /> },
  { dur: 24, el: () => <KFlightDelayed /> },
  { dur: 34, el: (d) => <KMinutes dur={d} /> },
  { dur: 26, el: () => <KGetPaid /> },
  { dur: 56, el: (d) => <KInToken dur={d} /> },
  { dur: 66, el: (d) => <KMockUI dur={d} /> },
  { dur: 62, el: (d) => <Close dur={d} /> },
];
export const TEASER_FRAMES = SHOTS.reduce((s, x) => s + x.dur, 0);
const TEASER_CUTS = SHOTS.map((_, i) => SHOTS.slice(0, i).reduce((s, x) => s + x.dur, 0));

export function Teaser() {
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      {SHOTS.map((s, i) => (
        <Sequence key={i} from={TEASER_CUTS[i]} durationInFrames={s.dur}>
          {s.el(s.dur)}
        </Sequence>
      ))}
    </AbsoluteFill>
  );
}
