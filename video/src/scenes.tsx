import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { C, clamp, display, ease, mono } from "./theme";
import { Caret, Card, Coin, Fill, H, LogoMark, Micro, Wordmark, usePop, useRise } from "./parts";

const pad = (n: number) => String(n).padStart(3, "0");

// Contoh santunan $50 dalam token pilihan (harga contoh, bukan kutipan live).
export const PAYOUTS = [
  { symbol: "BONK", amount: "25,773,195" },
  { symbol: "WIF", amount: "416.67" },
  { symbol: "JUP", amount: "250.00" },
  { symbol: "POPCAT", amount: "2,500.00" },
  { symbol: "SOL", amount: "0.8423" },
];

// ---------- 1. "Your flight is late." diketik ----------
export function TypeLate() {
  const f = useCurrentFrame();
  const text = "Your flight is late.";
  const n = Math.floor(interpolate(f, [8, 52], [0, text.length], clamp));
  return (
    <Fill>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
        <H size={168}>
          {text.slice(0, n)}
          <Caret />
        </H>
      </AbsoluteFill>
    </Fill>
  );
}

// ---------- 2. Penghitung menit telat, melewati ambang 60 ----------
export function DelayCounter() {
  const f = useCurrentFrame();
  const mins = Math.round(interpolate(f, [12, 78], [0, 72], { ...clamp, easing: ease }));
  const hit = mins >= 60;
  const chip = useRise(0, 16, 24);
  const pct = Math.min(mins, 90) / 90;
  return (
    <Fill>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 36 }}>
        <div style={{ ...chip, display: "flex", alignItems: "center", gap: 16, background: "#fff", borderRadius: 999, padding: "14px 30px", boxShadow: "0 10px 30px -12px rgba(30,27,35,0.25)", fontSize: 30 }}>
          <span style={{ width: 14, height: 14, borderRadius: 14, background: C.flap }} />
          <span style={{ fontWeight: 600 }}>Flight BA117</span>
          <span style={{ color: C.fog }}>LHR → JFK</span>
        </div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 28 }}>
          <span style={{ fontFamily: display, fontSize: 360, fontWeight: 500, letterSpacing: "-0.05em", lineHeight: 0.9, color: hit ? C.flap : C.ink, fontVariantNumeric: "tabular-nums" }}>
            {mins}
          </span>
          <span style={{ fontFamily: display, fontSize: 84, color: C.fog }}>min late</span>
        </div>
        <div style={{ position: "relative", width: 1100, height: 14, borderRadius: 14, background: "rgba(30,27,35,0.08)" }}>
          <div style={{ position: "absolute", inset: 0, width: `${pct * 100}%`, borderRadius: 14, background: hit ? C.gold : C.flap }} />
          <div style={{ position: "absolute", left: `${(60 / 90) * 100}%`, top: -14, bottom: -14, width: 3, background: C.ink }} />
          <span style={{ position: "absolute", left: `${(60 / 90) * 100}%`, top: 36, transform: "translateX(-50%)", fontFamily: mono, fontSize: 22, color: hit ? C.copper : C.fog, whiteSpace: "nowrap" }}>
            {hit ? "60 MIN · PAYOUT TRIGGERED" : "60 MIN · PAYOUT"}
          </span>
        </div>
      </AbsoluteFill>
    </Fill>
  );
}

// ---------- Film: frame dari web (public/hero), diputar sesuai panjang adegan ----------
function Film({ dir, frames = 96, dur, zoom = 1.08 }: { dir: string; frames?: number; dur: number; zoom?: number }) {
  const f = useCurrentFrame();
  const i = Math.min(frames, 1 + Math.floor((f / dur) * frames));
  const z = interpolate(f, [0, dur], [1, zoom], clamp);
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <Img src={staticFile(`film/${dir}/${pad(i)}.webp`)} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${z})` }} />
    </AbsoluteFill>
  );
}

function Overlay({ lines, dur }: { lines: { text: string; at: number }[]; dur: number }) {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 8 }}>
      {lines.map((l, i) => {
        const t = interpolate(f, [l.at, l.at + 14], [0, 1], { ...clamp, easing: ease });
        const out = interpolate(f, [dur - 10, dur], [1, 0], clamp);
        return (
          <H key={i} size={132} style={{ color: "#fff", opacity: t * out, transform: `translateY(${(1 - t) * 30}px)`, textShadow: "0 6px 40px rgba(0,0,0,0.35)" }}>
            {l.text}
          </H>
        );
      })}
    </AbsoluteFill>
  );
}

// ---------- 3. Jendela pesawat: "Late is late. You get paid." ----------
export function WindowShot({ dur }: { dur: number }) {
  return (
    <AbsoluteFill>
      <Film dir="window" dur={dur} zoom={1.04} />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(0,0,0,0.25) 100%)" }} />
      <Overlay dur={dur} lines={[{ text: "Late is late.", at: 18 }, { text: "You get paid.", at: 52 }]} />
    </AbsoluteFill>
  );
}

// ---------- 4. Kartu santunan, token berganti ----------
export function PayoutCard() {
  const f = useCurrentFrame();
  const card = usePop(6);
  const usd = interpolate(f, [14, 48], [0, 50], { ...clamp, easing: ease });
  const step = 22;
  const i = Math.max(0, Math.min(PAYOUTS.length - 1, Math.floor((f - 50) / step)));
  const tk = PAYOUTS[i];
  const tIn = interpolate((f - 50) % step, [0, 8], [0, 1], { ...clamp, easing: ease });
  const head = useRise(0, 18, 30);
  return (
    <Fill>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 60 }}>
        <H size={96} style={head}>
          Settled in the token you pick.
        </H>
        <Card style={{ width: 760, padding: 48, transform: `scale(${0.9 + card * 0.1})`, opacity: card }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <Micro>Payout sent</Micro>
            <span style={{ fontSize: 24, color: C.fog }}>automatically</span>
          </div>
          <p style={{ margin: "18px 0 0", fontFamily: display, fontSize: 150, fontWeight: 500, letterSpacing: "-0.04em", color: C.cash, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
            +${usd.toFixed(2)}
          </p>
          <div style={{ marginTop: 34, display: "flex", alignItems: "center", gap: 22, background: C.canvas, borderRadius: 24, padding: "20px 24px", overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 22, opacity: f < 50 ? 0 : tIn, transform: `translateY(${(1 - tIn) * 24}px)` }}>
              <Coin symbol={tk.symbol} size={64} />
              <span style={{ fontSize: 44, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{tk.amount}</span>
              <span style={{ fontSize: 44, color: C.fog }}>{tk.symbol}</span>
            </div>
          </div>
        </Card>
      </AbsoluteFill>
    </Fill>
  );
}

// ---------- 5. Tiga langkah, panel gelap ----------
const STEPS = ["Pick your flight", "Prove your ticket", "Late? Paid."];
export function ThreeSteps({ per }: { per: number }) {
  const f = useCurrentFrame();
  const active = Math.min(2, Math.floor(f / per));
  const local = f - active * per;
  const title = useRise(0, 18, 30);
  return (
    <Fill bg={C.ink} style={{ color: "#fff" }}>
      <AbsoluteFill style={{ flexDirection: "row", alignItems: "center", padding: "0 160px", gap: 120 }}>
        <div style={{ flex: 1 }}>
          <H size={104} style={{ ...title, color: "#fff" }}>
            Three steps.
            <br />
            Zero claim forms.
          </H>
          <div style={{ marginTop: 64, display: "flex", flexDirection: "column", gap: 14 }}>
            {STEPS.map((s, i) => (
              <div
                key={s}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 24,
                  padding: "20px 26px",
                  borderRadius: 24,
                  fontSize: 38,
                  background: active === i ? "rgba(255,255,255,0.1)" : "transparent",
                  color: active === i ? "#fff" : "rgba(255,255,255,0.45)",
                }}
              >
                <span style={{ width: 46, height: 46, borderRadius: 46, display: "grid", placeItems: "center", fontSize: 24, background: active === i ? C.gold : "rgba(255,255,255,0.15)", color: active === i ? C.ink : "#fff" }}>
                  {i + 1}
                </span>
                {s}
              </div>
            ))}
          </div>
        </div>
        <div style={{ width: 640 }}>
          {active === 0 && <StepSearch f={local} />}
          {active === 1 && <StepTicket f={local} />}
          {active === 2 && <StepPaid f={local} />}
        </div>
      </AbsoluteFill>
    </Fill>
  );
}

function stepIn(f: number) {
  const t = interpolate(f, [0, 12], [0, 1], { ...clamp, easing: ease });
  return { opacity: t, transform: `translateY(${(1 - t) * 30}px) scale(${0.96 + t * 0.04})` };
}

function StepSearch({ f }: { f: number }) {
  const q = "BA117";
  const n = Math.floor(interpolate(f, [10, 34], [0, q.length], clamp));
  const found = f > 40;
  return (
    <Card style={{ padding: 40, color: C.ink, ...stepIn(f) }}>
      <Micro>Flight</Micro>
      <div style={{ marginTop: 18, borderRadius: 20, border: `2px solid ${C.gold}`, padding: "18px 24px", fontSize: 44, fontFamily: mono, fontWeight: 600 }}>
        {q.slice(0, n)}
        <Caret h="1em" />
      </div>
      <div style={{ marginTop: 24, display: "flex", alignItems: "center", gap: 18, opacity: found ? 1 : 0, transition: "none" }}>
        <span style={{ fontFamily: display, fontSize: 64 }}>LHR</span>
        <span style={{ flex: 1, borderTop: "2px dashed rgba(30,27,35,0.2)" }} />
        <span style={{ fontFamily: display, fontSize: 64 }}>JFK</span>
      </div>
      <div style={{ marginTop: 20, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, opacity: found ? 1 : 0 }}>
        <div style={{ background: C.canvas, borderRadius: 18, padding: 18 }}>
          <p style={{ margin: 0, fontSize: 22, color: C.fog }}>Late 60+ min</p>
          <p style={{ margin: "4px 0 0", fontSize: 30, fontWeight: 600 }}>~14% of flights</p>
        </div>
        <div style={{ background: C.canvas, borderRadius: 18, padding: 18 }}>
          <p style={{ margin: 0, fontSize: 22, color: C.fog }}>Cover $10 pays</p>
          <p style={{ margin: "4px 0 0", fontSize: 30, fontWeight: 600 }}>$50</p>
        </div>
      </div>
    </Card>
  );
}

function StepTicket({ f }: { f: number }) {
  const ok = f > 30;
  return (
    <Card style={{ padding: 40, color: C.ink, ...stepIn(f) }}>
      <Micro>E-ticket</Micro>
      <div style={{ marginTop: 18, display: "flex", alignItems: "center", gap: 20, background: C.canvas, borderRadius: 22, padding: 22 }}>
        <span style={{ width: 70, height: 70, borderRadius: 18, background: "#fff", display: "grid", placeItems: "center", fontSize: 34 }}>✉</span>
        <div>
          <p style={{ margin: 0, fontSize: 32, fontWeight: 600 }}>booking-confirmation.eml</p>
          <p style={{ margin: "4px 0 0", fontSize: 24, color: C.fog }}>{ok ? "DKIM checked" : "Checking signature…"}</p>
        </div>
      </div>
      <div style={{ marginTop: 18, display: "flex", alignItems: "center", gap: 18, borderRadius: 22, padding: 22, background: "rgba(13,158,107,0.12)", fontSize: 30, opacity: ok ? 1 : 0.0 }}>
        <span style={{ width: 44, height: 44, borderRadius: 44, background: C.cash, color: "#fff", display: "grid", placeItems: "center", fontSize: 26 }}>✓</span>
        Signed by the airline · booking K7••••
      </div>
    </Card>
  );
}

function StepPaid({ f }: { f: number }) {
  const v = interpolate(f, [8, 36], [0, 50], { ...clamp, easing: ease });
  return (
    <Card style={{ padding: 40, color: C.ink, ...stepIn(f) }}>
      <Micro>Payout</Micro>
      <p style={{ margin: "14px 0 0", fontFamily: display, fontSize: 120, color: C.cash, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>+{v.toFixed(2)}</p>
      <p style={{ margin: "6px 0 0", fontSize: 26, color: C.fog }}>USDC · sent automatically</p>
      {[
        ["Delay reported", "72 min"],
        ["Sources agree", "2 of 2"],
        ["Settled on Solana", "~1 sec"],
      ].map(([k, val], i) => (
        <div key={k} style={{ display: "flex", justifyContent: "space-between", borderTop: `1px solid ${C.line}`, marginTop: i ? 12 : 28, paddingTop: 12, fontSize: 28, opacity: f > 20 + i * 8 ? 1 : 0 }}>
          <span style={{ color: C.fog }}>{k}</span>
          <span style={{ fontWeight: 600 }}>{val}</span>
        </div>
      ))}
    </Card>
  );
}

// ---------- 6. Pasar sekunder: grafik harga penerbangan yang ramai ----------
// Bentuk data sama dengan contoh ZZ527 di devnet: listing (kosong) dan terjual (penuh), harga naik.
const HISTORY = [
  { odds: 0.109, sold: false },
  { odds: 0.109, sold: true },
  { odds: 0.13, sold: false },
  { odds: 0.13, sold: true },
  { odds: 0.163, sold: false },
  { odds: 0.163, sold: true },
  { odds: 0.174, sold: false },
  { odds: 0.196, sold: false },
];
export function Market() {
  const f = useCurrentFrame();
  const title = useRise(0, 18, 30);
  const card = usePop(10);
  const W = 860;
  const Hh = 300;
  const x = (i: number) => 60 + (i / (HISTORY.length - 1)) * (W - 90);
  const y = (o: number) => 20 + Hh - (o / 0.3) * Hh;
  const prog = interpolate(f, [26, 100], [0, HISTORY.length - 1], { ...clamp, easing: ease });
  const shown = HISTORY.slice(0, Math.floor(prog) + 1);
  const tail = prog % 1;
  const k = Math.floor(prog);
  const pts = shown.map((p, i) => [x(i), y(p.odds)]);
  if (k < HISTORY.length - 1) pts.push([x(k) + (x(k + 1) - x(k)) * tail, y(HISTORY[k].odds) + (y(HISTORY[k + 1].odds) - y(HISTORY[k].odds)) * tail]);
  const path = pts.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`).join("");
  const last = HISTORY[Math.min(HISTORY.length - 1, Math.round(prog))];
  const popular = usePop(96, 10);
  const sold = shown.filter((p) => p.sold).length;
  return (
    <Fill>
      <AbsoluteFill style={{ flexDirection: "row", alignItems: "center", padding: "0 130px", gap: 90 }}>
        <div style={{ flex: 1, ...title }}>
          <Micro>Secondary market</Micro>
          <H size={112} style={{ marginTop: 20 }}>
            Plans changed?
            <br />
            <span style={{ color: C.copper }}>Sell your cover.</span>
          </H>
          <p style={{ marginTop: 34, fontSize: 34, color: C.mist, lineHeight: 1.4, maxWidth: 600 }}>
            The buyer takes the payout. The price is the market&apos;s odds of a delay.
          </p>
        </div>
        <Card style={{ width: 960, padding: 48, opacity: card, transform: `translateY(${(1 - card) * 40}px)` }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <Micro>BA117</Micro>
              <p style={{ margin: "8px 0 0", fontFamily: display, fontSize: 64 }}>LHR → JFK</p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 30 }}>
              <span style={{ opacity: popular, transform: `scale(${0.6 + popular * 0.4})`, background: "rgba(245,168,58,0.18)", color: C.copper, borderRadius: 999, padding: "8px 20px", fontSize: 24, fontWeight: 600 }}>
                Popular
              </span>
              <div style={{ textAlign: "right" }}>
                <p style={{ margin: 0, fontFamily: display, fontSize: 52, fontVariantNumeric: "tabular-nums" }}>{sold}</p>
                <p style={{ margin: 0, fontSize: 22, color: C.fog }}>sold</p>
              </div>
            </div>
          </div>
          <p style={{ margin: "30px 0 0", fontSize: 24, color: C.fog }}>Market odds of a 60+ min delay</p>
          <p style={{ margin: "4px 0 0", fontFamily: display, fontSize: 72, fontVariantNumeric: "tabular-nums" }}>{Math.round(last.odds * 100)}%</p>
          <svg width={W} height={Hh + 50} style={{ marginTop: 10, overflow: "visible" }}>
            {[0, 0.15, 0.3].map((v) => (
              <g key={v}>
                <line x1={60} x2={W - 30} y1={y(v)} y2={y(v)} stroke="rgba(30,27,35,0.07)" />
                <text x={46} y={y(v)} dy="0.32em" textAnchor="end" fontSize={20} fill={C.fog} fontFamily={mono}>
                  {Math.round(v * 100)}%
                </text>
              </g>
            ))}
            <line x1={60} x2={W - 30} y1={y(0.16)} y2={y(0.16)} stroke="rgba(30,27,35,0.3)" strokeWidth={2} strokeDasharray="6 6" />
            <text x={70} y={y(0.16) - 10} fontSize={20} fill={C.fog}>
              our model 16%
            </text>
            <path d={path} fill="none" stroke={C.copper} strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" />
            {shown.map((p, i) => (
              <circle key={i} cx={x(i)} cy={y(p.odds)} r={9} fill={p.sold ? C.copper : "#fff"} stroke={p.sold ? "#fff" : C.copper} strokeWidth={4} />
            ))}
          </svg>
        </Card>
      </AbsoluteFill>
    </Fill>
  );
}

// ---------- 7. Awan: bayar pakai apa saja, dibayar pakai apa saja ----------
export function CloudsShot({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const coins = ["BONK", "WIF", "JUP", "POPCAT", "SOL", "TRUMP", "MEW", "USDC"];
  return (
    <AbsoluteFill>
      <Film dir="clouds" dur={dur} zoom={1.06} />
      <AbsoluteFill style={{ background: "rgba(30,27,35,0.18)" }} />
      <Overlay dur={dur} lines={[{ text: "Pay in anything.", at: 10 }, { text: "Get paid in anything.", at: 36 }]} />
      <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 140 }}>
        <div style={{ display: "flex", gap: 26 }}>
          {coins.map((s, i) => {
            const t = interpolate(f, [50 + i * 4, 64 + i * 4], [0, 1], { ...clamp, easing: ease });
            const out = interpolate(f, [dur - 10, dur], [1, 0], clamp);
            return (
              <div key={s} style={{ opacity: t * out, transform: `translateY(${(1 - t) * 40}px)` }}>
                <Coin symbol={s} size={84} />
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

// ---------- 8. Logo tergambar ----------
export function LogoReveal() {
  const f = useCurrentFrame();
  const word = interpolate(f, [34, 54], [0, 1], { ...clamp, easing: ease });
  return (
    <Fill>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 40 }}>
        <LogoMark size={220} start={4} />
        <div style={{ overflow: "hidden" }}>
          <div style={{ opacity: word, transform: `translateX(${(1 - word) * -60}px)` }}>
            <Wordmark size={170} />
          </div>
        </div>
      </AbsoluteFill>
    </Fill>
  );
}

// ---------- 9. Penutup: headline web, token berganti ----------
export function EndCard() {
  const f = useCurrentFrame();
  // Token berganti sekali putaran, lalu berhenti di BONK untuk sisa adegan (frame terakhir tidak kosong).
  const step = 18;
  const seq = [...PAYOUTS.map((p) => p.symbol), "BONK"];
  const k = Math.min(seq.length - 1, Math.floor(Math.max(0, f - 20) / step));
  const tk = seq[k];
  const tIn = interpolate(Math.max(0, f - 20) - k * step, [0, 8], [0, 1], { ...clamp, easing: ease });
  const head = useRise(0, 20, 40);
  const sub = useRise(26, 18, 24);
  const logos = useRise(40, 18, 24);
  return (
    <Fill>
      <AbsoluteFill style={{ justifyContent: "center", padding: "0 160px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, ...head }}>
          <LogoMark size={56} start={-100} />
          <Wordmark size={52} />
        </div>
        <H size={104} style={{ marginTop: 50, ...head }}>
          Onchain flight delay protection—
          <br />
          settled in{" "}
          <span style={{ display: "inline-flex", alignItems: "center", gap: 22, verticalAlign: "-0.12em", opacity: tIn, transform: `translateY(${(1 - tIn) * 30}px)` }}>
            <Coin symbol={tk} size={88} />
            {tk}.
          </span>
        </H>
        <p style={{ margin: "44px 0 0", fontSize: 40, color: C.mist, ...sub }}>
          Delayed 60+ minutes or cancelled? Get paid automatically.{" "}
          <span style={{ color: C.copper, fontWeight: 600 }}>Live on Solana devnet.</span>
        </p>
        <div style={{ marginTop: 90, display: "flex", alignItems: "center", gap: 70, opacity: 0.55, ...logos }}>
          <span style={{ fontFamily: mono, fontSize: 22, letterSpacing: "0.14em", color: C.fog }}>BUILT ON</span>
          <Img src={staticFile("brand/solana-logotype.svg")} style={{ height: 34 }} />
          <Img src={staticFile("brand/coingecko-lockup.svg")} style={{ height: 52 }} />
          <Img src={staticFile("brand/anchor-icon.png")} style={{ height: 52 }} />
          <Img src={staticFile("brand/airlabs-logo.svg")} style={{ height: 36 }} />
        </div>
      </AbsoluteFill>
    </Fill>
  );
}
