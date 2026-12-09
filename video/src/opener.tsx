import { AbsoluteFill, Img, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { C, clamp, display, ease, mono } from "./theme";

// Sampel pembuka ±8 detik. Prinsipnya: satu lengkungan cakrawala yang sama di setiap shot (potongan menyambung lewat
// bentuk), skala melompat dari langit ke koin ke grafik, teks hanya di akhir. Footage dan merek milik kita sendiri.


// Lengkung bersama: puncak di y=520, turun ±80px di tepi layar 1920.
const CX = 960;
const R = 5800;
const TOP = 520;
const CY = TOP + R;
const arcY = (x: number, r = R) => CY - Math.sqrt(r * r - (x - CX) ** 2);
const arcPath = (x0: number, x1: number, r = R, lift = 0) => {
  const pts: string[] = [];
  for (let x = x0; x <= x1; x += 12) pts.push(`${pts.length ? "L" : "M"}${x.toFixed(1)},${(arcY(x, r) - lift).toFixed(1)}`);
  pts.push(`L${x1.toFixed(1)},${(arcY(x1, r) - lift).toFixed(1)}`);
  return pts.join("");
};

const pad = (n: number) => String(Math.max(1, Math.min(96, Math.round(n)))).padStart(3, "0");
const SKY = "linear-gradient(180deg, #a9b1b0 0%, #c0beb1 12%, #d8c8a7 26%, #e4ca93 36%, #eac377 43%, #ecb863 49%, #e9a75a 55%)";

// Awan di bawah lengkung, langit gradien di atasnya. Cakrawala asli film (y≈230→190 dari 900) diletakkan di tepi lengkung.
export function CloudsArc({ from, to, dur, children }: { from: number; to: number; dur: number; children?: React.ReactNode }) {
  const f = useCurrentFrame();
  const i = interpolate(f, [0, dur], [from, to], clamp);
  const s = 1.35;
  const horizonImg = interpolate(i, [1, 96], [230, 190]);
  const top = 500 - horizonImg * 1.2 * s;
  const z = interpolate(f, [0, dur], [1, 1.04], clamp);
  return (
    <AbsoluteFill style={{ background: SKY, overflow: "hidden" }}>
      <AbsoluteFill
        style={{
          WebkitMaskImage: `radial-gradient(circle at ${CX}px ${CY}px, #000 ${R - 22}px, transparent ${R + 6}px)`,
          maskImage: `radial-gradient(circle at ${CX}px ${CY}px, #000 ${R - 22}px, transparent ${R + 6}px)`,
          transform: `scale(${z})`,
          transformOrigin: `${CX}px ${TOP}px`,
        }}
      >
        <Img
          src={staticFile(`film/clouds/${pad(i)}.webp`)}
          style={{ position: "absolute", width: 1920 * s, height: 1080 * s, left: (1920 - 1920 * s) / 2, top }}
        />
      </AbsoluteFill>
      {/* kabut tipis di garis cakrawala */}
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        <path d={arcPath(0, 1920)} stroke="rgba(255,236,200,0.55)" strokeWidth={10} fill="none" style={{ filter: "blur(8px)" }} />
      </svg>
      {children}
    </AbsoluteFill>
  );
}

// Pesawat kecil di atas cakrawala, meninggalkan jejak asap yang mengikuti lengkung (gema "orang kecil berjalan").
export function TinyPlane({ x0, x1, dur, lift = 46, size = 26 }: { x0: number; x1: number; dur: number; lift?: number; size?: number }) {
  const f = useCurrentFrame();
  const x = interpolate(f, [0, dur], [x0, x1], clamp);
  const y = arcY(x) - lift;
  const slope = (arcY(x + 1) - arcY(x - 1)) / 2;
  const ang = (Math.atan(slope) * 180) / Math.PI + 90;
  const tail = Math.max(x0, x - 520);
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
      <defs>
        <linearGradient id={`trail-${x0}`} x1={tail} x2={x} y1={0} y2={0} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.85" />
        </linearGradient>
      </defs>
      {x - tail > 4 && <path d={arcPath(tail, x - 6, R, lift)} stroke={`url(#trail-${x0})`} strokeWidth={2.2} fill="none" strokeLinecap="round" />}
      <g transform={`translate(${x} ${y}) rotate(${ang}) translate(${-size / 2} ${-size / 2}) scale(${size / 24})`}>
        <path d="M21.5 15.5v-2l-8-5V3a1.5 1.5 0 0 0-3 0v5.5l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5l-2-1.5v-6l8 2.5Z" fill="#2a2328" />
      </g>
    </svg>
  );
}

// Jendela pesawat: cakrawala di balik kaca jatuh di garis yang sama.
export function WindowShot({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const i = interpolate(f, [0, dur], [44, 72], clamp);
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <Img src={staticFile(`film/window/${pad(i)}.webp`)} style={{ position: "absolute", width: 1980, height: 1114, left: -30, top: -34 }} />
    </AbsoluteFill>
  );
}

// Tepi koin emas dari dekat, seperti planet di ruang gelap: gerigi di pinggir, sedikit buram (kedalaman bidang makro).
function CoinRim({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const r = 1500;
  const cy = TOP + 10 + r;
  const rot = interpolate(f, [0, dur], [0, 1.2], clamp);
  const ticks = Array.from({ length: 900 }, (_, k) => (k / 900) * 360);
  return (
    <AbsoluteFill style={{ background: C.ink, overflow: "hidden" }}>
      <svg width={1920} height={1080}>
        <defs>
          <radialGradient id="gold" cx={CX} cy={cy} r={r} gradientUnits="userSpaceOnUse">
            <stop offset="0.9" stopColor="#c98a2c" />
            <stop offset="0.975" stopColor="#f2bd5c" />
            <stop offset="1" stopColor="#8a5414" />
          </radialGradient>
        </defs>
        <circle cx={CX} cy={cy} r={r} fill="url(#gold)" />
        <g transform={`rotate(${rot} ${CX} ${cy})`} style={{ filter: "blur(1.2px)" }}>
          {ticks.map((t) => {
            const a = ((t - 90) * Math.PI) / 180;
            const x1 = CX + Math.cos(a) * (r - 2);
            const y1 = cy + Math.sin(a) * (r - 2);
            const x2 = CX + Math.cos(a) * (r - 26);
            const y2 = cy + Math.sin(a) * (r - 26);
            return y1 < 1100 ? <line key={t} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#7a4a12" strokeOpacity={0.55} strokeWidth={3} /> : null;
          })}
        </g>
        <circle cx={CX} cy={cy} r={r - 60} fill="none" stroke="#a86c1e" strokeWidth={6} style={{ filter: "blur(3px)" }} />
        <circle cx={CX} cy={cy} r={r + 1} fill="none" stroke="#fff1cf" strokeOpacity={0.9} strokeWidth={2} />
      </svg>
    </AbsoluteFill>
  );
}

// Lembar grafik: busur-busur menit telat (gema diagram ilmiah), garis 60 menit, angka mono kecil.
function DelayChart({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const sweep = interpolate(f, [0, dur], [520, 1300], { ...clamp, easing: ease });
  const rings = Array.from({ length: 14 }, (_, k) => R + (4 - k) * 34);
  return (
    <AbsoluteFill style={{ background: C.canvas, overflow: "hidden" }}>
      <svg width={1920} height={1080}>
        {rings.map((r, k) => (
          <path key={r} d={arcPath(0, 1920, r)} stroke={k === 4 ? C.flap : "rgba(30,27,35,0.35)"} strokeWidth={k === 4 ? 2.5 : 1} fill="none" />
        ))}
        <line x1={sweep} x2={sweep} y1={260} y2={1080} stroke={C.copper} strokeWidth={2} />
        <line x1={sweep - 160} x2={sweep + 160} y1={arcY(sweep, rings[4])} y2={arcY(sweep, rings[4])} stroke={C.copper} strokeWidth={2} />
        {rings.map((r, k) => (
          <text key={`t${r}`} x={1600} y={arcY(1600, r) - 6} fontFamily={mono} fontSize={18} fill={k === 4 ? C.flap : C.fog}>
            {k === 4 ? "60 MIN · PAYOUT" : `${(k * 15).toString().padStart(2, "0")} MIN`}
          </text>
        ))}
        <text x={sweep + 14} y={300} fontFamily={mono} fontSize={20} fill={C.copper}>
          BA117 · {Math.round(interpolate(f, [0, dur], [41, 72], clamp))} MIN
        </text>
      </svg>
    </AbsoluteFill>
  );
}

// Tiga jejak asap melengkung di langit di atas awan: logo kita, digambar sebagai jejak pesawat.
function ThreeTrails({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  return (
    <CloudsArc from={30} to={58} dur={dur}>
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        {[0, 1, 2].map((k) => {
          const x = interpolate(f, [k * 4, dur - 6 + k * 2], [-40, 1960], { ...clamp, easing: ease });
          const r = R + 120 + (2 - k) * 64;
          return <path key={k} d={arcPath(0, Math.max(1, x), r)} stroke="#fff" strokeOpacity={0.95 - k * 0.12} strokeWidth={16 - k * 2} fill="none" strokeLinecap="round" />;
        })}
      </svg>
    </CloudsArc>
  );
}

// Boarding pass dari dekat (makro, kamera mendekat), lalu stempel bulat DELAYED menghantam kertas.
// Puncak lingkaran stempel jatuh tepat di lengkung bersama (y=520).
export function BoardingPassStamp({ dur, hit = 20 }: { dur: number; hit?: number }) {
  const f = useCurrentFrame();
  const push = interpolate(f, [0, dur], [1.06, 1.14], clamp);
  const sr = 700;
  const scy = TOP + sr;
  const t = interpolate(f, [hit - 6, hit], [0, 1], { ...clamp, easing: (x) => x * x });
  const shake = f >= hit && f < hit + 4 ? (hit + 4 - f) * 1.5 : 0;
  const stampScale = f < hit ? 1.5 - 0.5 * t : 1;
  const stampOpacity = f < hit - 6 ? 0 : f < hit ? 0.35 + 0.4 * t : interpolate(f, [hit, hit + 3], [1, 0.9], clamp);
  const ink = C.flap;
  const field = (label: string, value: string, x: number, y: number, size = 44) => (
    <g transform={`translate(${x} ${y})`}>
      <text fontFamily={mono} fontSize={18} letterSpacing={4} fill={C.fog}>{label}</text>
      <text y={size + 8} fontFamily={mono} fontSize={size} fontWeight={600} fill={C.ink}>{value}</text>
    </g>
  );
  return (
    <AbsoluteFill style={{ background: "#e9e1d4", overflow: "hidden" }}>
      <AbsoluteFill style={{ transform: `scale(${push}) translate(${shake}px, ${-shake}px)`, transformOrigin: `${CX}px ${TOP}px` }}>
        <svg width={1920} height={1080}>
          <defs>
            <filter id="paper" x="0" y="0" width="100%" height="100%">
              <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" />
              <feColorMatrix values="0 0 0 0 0.45  0 0 0 0 0.38  0 0 0 0 0.3  0 0 0 0.07 0" />
              <feComposite in2="SourceGraphic" operator="in" />
            </filter>
            <filter id="ink" x="-10%" y="-10%" width="120%" height="120%">
              <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="3" seed="7" result="n" />
              <feDisplacementMap in="SourceGraphic" in2="n" scale="9" result="d" />
              <feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves="1" seed="11" result="g" />
              <feColorMatrix in="g" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.2 1.6" result="mask" />
              <feComposite in="d" in2="mask" operator="in" />
            </filter>
            <path id="stamp-top" d={`M ${CX - sr + 70} ${scy} A ${sr - 70} ${sr - 70} 0 0 1 ${CX + sr - 70} ${scy}`} />
          </defs>
          {/* kertas boarding pass */}
          <rect x={0} y={0} width={1920} height={1080} fill="#fbf8f2" />
          <rect x={0} y={0} width={1920} height={1080} fill="#fbf8f2" filter="url(#paper)" />
          {/* perforasi + takik setengah lingkaran di tepi atas */}
          <circle cx={1500} cy={-6} r={90} fill="#e9e1d4" />
          <circle cx={1500} cy={1086} r={90} fill="#e9e1d4" />
          {Array.from({ length: 30 }, (_, k) => <circle key={k} cx={1500} cy={90 + k * 34} r={5} fill="#e9e1d4" />)}
          {field("BOARDING PASS", "mora.fly", 110, 70, 44)}
          {field("FLIGHT", "BA117", 110, 200, 150)}
          {field("FROM", "LHR", 110, 470, 84)}
          {field("TO", "JFK", 520, 470, 84)}
          {field("SEAT", "14A", 930, 470, 84)}
          {field("GATE", "B32", 110, 720, 84)}
          {field("BOARDING", "18:40", 520, 720, 84)}
          {/* barcode di potongan kanan */}
          {Array.from({ length: 46 }, (_, k) => (
            <rect key={k} x={1580 + k * 6} y={260} width={(k * 7) % 3 === 0 ? 4 : 2} height={520} fill={C.ink} opacity={0.85} />
          ))}
          {field("SEAT", "14A", 1580, 110, 40)}
          {/* stempel */}
          <g
            transform={`translate(${CX} ${scy}) rotate(-7) scale(${stampScale}) translate(${-CX} ${-scy})`}
            opacity={stampOpacity}
            filter="url(#ink)"
          >
            <circle cx={CX} cy={scy} r={sr} fill="none" stroke={ink} strokeWidth={22} />
            <circle cx={CX} cy={scy} r={sr - 40} fill="none" stroke={ink} strokeWidth={6} />
            <text fontFamily={mono} fontWeight={600} fontSize={62} letterSpacing={18} fill={ink}>
              <textPath href="#stamp-top" startOffset="50%" textAnchor="middle">
                ★ DELAYED · 72 MIN ★
              </textPath>
            </text>
            <text x={CX} y={TOP + 330} textAnchor="middle" fontFamily={display} fontWeight={600} fontSize={170} letterSpacing={-4} fill={ink}>
              PAID
            </text>
          </g>
        </svg>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

// Papan keberangkatan: deretan keping split-flap berjajar mengikuti lengkung bersama (tepi atas keping = cakrawala).
// Tiap keping berputar acak lalu berhenti berurutan dari kiri, membentuk "BA117 DELAYED 72".
const FLAP_TEXT = "BA117 DELAYED 72";
const FLAP_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
function FlapArc({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const w = 104;
  const h = 150;
  const gap = 8;
  const n = FLAP_TEXT.length;
  const x0 = CX - ((n - 1) * (w + gap)) / 2;
  const push = interpolate(f, [0, dur], [1, 1.05], clamp);
  return (
    <AbsoluteFill style={{ background: C.ink, overflow: "hidden" }}>
      <AbsoluteFill style={{ transform: `scale(${push})`, transformOrigin: `${CX}px ${TOP}px` }}>
        <svg width={1920} height={1080}>
          {Array.from({ length: n }, (_, k) => {
            const x = x0 + k * (w + gap);
            const yTop = arcY(x) + 6;
            const ang = (Math.atan((arcY(x + 1) - arcY(x - 1)) / 2) * 180) / Math.PI;
            const settle = 6 + k * 1.3;
            const target = FLAP_TEXT[k];
            const tick = Math.floor(f / 2);
            const ch = target === " " ? "" : f >= settle ? target : FLAP_CHARS[(tick * 7 + k * 13) % FLAP_CHARS.length];
            const flipping = f < settle + 1 && target !== " ";
            const phase = (f % 2) / 2; // separuh atas melipat turun saat berganti
            const late = k >= 6;
            return (
              <g key={k} transform={`rotate(${ang} ${x} ${yTop})`}>
                <rect x={x - w / 2} y={yTop} width={w} height={h} rx={10} fill="#2b2630" />
                <rect x={x - w / 2} y={yTop} width={w} height={h / 2} rx={10} fill="#332d38" transform={flipping ? `translate(0 ${yTop + h / 2}) scale(1 ${1 - phase * 0.8}) translate(0 ${-(yTop + h / 2)})` : undefined} />
                <text x={x} y={yTop + h / 2 + 36} textAnchor="middle" fontFamily={mono} fontWeight={600} fontSize={104} fill={late && f >= settle ? C.gold : "#f6f2ec"}>
                  {ch}
                </text>
                <line x1={x - w / 2} x2={x + w / 2} y1={yTop + h / 2} y2={yTop + h / 2} stroke="#0e0c10" strokeWidth={3} />
              </g>
            );
          })}
        </svg>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

function Title({ dur }: { dur: number }) {
  const f = useCurrentFrame();
  const a = interpolate(f, [4, 18, dur - 12, dur], [0, 1, 1, 0], clamp);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "flex-start", paddingTop: 452 }}>
      <span style={{ fontFamily: display, fontWeight: 500, fontSize: 58, letterSpacing: "-0.03em", color: "#fff", opacity: a, textShadow: "0 2px 24px rgba(80,50,20,0.35)" }}>
        mora.fly
      </span>
    </AbsoluteFill>
  );
}

const SHOTS = [
  { at: 0, dur: 45 }, // awan + pesawat kecil
  { at: 45, dur: 30 }, // jendela
  { at: 75, dur: 50 }, // boarding pass + stempel DELAYED
  { at: 125, dur: 34 }, // drum split-flap
  { at: 159, dur: 28 }, // tepi koin
  { at: 187, dur: 32 }, // tiga jejak asap
  { at: 219, dur: 46 }, // awan + judul
];
export const OPENER_FRAMES = SHOTS[SHOTS.length - 1].at + SHOTS[SHOTS.length - 1].dur;

export function Opener() {
  const s = SHOTS;
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <Sequence from={s[0].at} durationInFrames={s[0].dur}>
        <CloudsArc from={1} to={28} dur={s[0].dur}>
          <TinyPlane x0={260} x1={720} dur={s[0].dur} />
        </CloudsArc>
      </Sequence>
      <Sequence from={s[1].at} durationInFrames={s[1].dur}>
        <WindowShot dur={s[1].dur} />
      </Sequence>
      <Sequence from={s[2].at} durationInFrames={s[2].dur}>
        <BoardingPassStamp dur={s[2].dur} hit={22} />
      </Sequence>
      <Sequence from={s[3].at} durationInFrames={s[3].dur}>
        <FlapArc dur={s[3].dur} />
      </Sequence>
      <Sequence from={s[4].at} durationInFrames={s[4].dur}>
        <CoinRim dur={s[4].dur} />
      </Sequence>
      <Sequence from={s[5].at} durationInFrames={s[5].dur}>
        <ThreeTrails dur={s[5].dur} />
      </Sequence>
      <Sequence from={s[6].at} durationInFrames={s[6].dur}>
        <CloudsArc from={60} to={96} dur={s[6].dur}>
          <TinyPlane x0={1250} x1={1560} dur={s[6].dur} lift={40} size={20} />
          <Title dur={s[6].dur} />
        </CloudsArc>
      </Sequence>
    </AbsoluteFill>
  );
}
