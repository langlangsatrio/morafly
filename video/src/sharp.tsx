import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Img, Sequence, staticFile, useCurrentFrame } from "remotion";
import { loadFont as loadAnton } from "@remotion/google-fonts/Anton";
import { C, display, mono, sans } from "./theme";

// Sampel gaya "potongan tajam": ganti di beat tanpa easing, kata besar diam sementara gambar di belakangnya berganti,
// tumpukan kartu berganti tiap 4 frame, satu kata melompat ukuran dan font.

const anton = loadAnton("normal", { weights: ["400"], subsets: ["latin"] }).fontFamily;
const step = (f: number, n = 2) => Math.floor(f / n) * n; // gerak patah-patah per 2 frame

const BODY =
  "Cover takes about a minute. Pick your flight and date. We check the route's delay history and price your cover. Drop the airline's confirmation email; its DKIM signature proves it's real. If the flight lands 60+ minutes late or is cancelled, the payout goes to your wallet automatically, in the token you pick. Sell anytime before departure. The buyer takes the payout. The price is the odds.";

// ---------- A. Halaman editorial, kata utama muncul satu per satu ----------
function Editorial() {
  const f = useCurrentFrame();
  const z = 1 + step(f) * 0.0022;
  const words = [
    { w: "Every", at: 0 },
    { w: "delayed", at: 7 },
    { w: "flight", at: 12 },
  ];
  const bar = 120 + step(f, 3) * 9;
  return (
    <AbsoluteFill style={{ background: "#efebe6", overflow: "hidden" }}>
      <AbsoluteFill style={{ transform: `scale(${z})`, transformOrigin: "52% 48%" }}>
        <Img src={staticFile("film/window/060.webp")} style={{ position: "absolute", left: 150, top: 110, width: 132, height: 92, objectFit: "cover", filter: "grayscale(0.4)" }} />
        <div style={{ position: "absolute", left: 300, top: 112, width: 330, fontFamily: sans, fontSize: 12, lineHeight: 1.5, color: "#b9b0aa" }}>{BODY.slice(0, 160)}</div>
        <div style={{ position: "absolute", left: 150, top: 260, fontFamily: sans, fontSize: 22, color: "#a59c96" }}>mora.fly</div>
        <div style={{ position: "absolute", left: 150, top: 300, width: 560, fontFamily: sans, fontSize: 14, lineHeight: 1.6, color: "#bdb4ae" }}>
          {BODY.split(" ").map((w, i) => (
            <span key={i} style={{ color: [8, 9, 31, 32, 33].includes(i) ? C.ink : undefined, fontWeight: [8, 9, 31, 32, 33].includes(i) ? 600 : 400 }}>
              {w}{" "}
            </span>
          ))}
        </div>
        <div style={{ position: "absolute", right: 170, top: 76, width: 170, height: 24, background: C.flap }} />
        <div style={{ position: "absolute", right: 170, top: 120, width: 150, fontFamily: sans, fontSize: 12, lineHeight: 1.55, color: "#c3bab4" }}>{BODY.slice(160)}</div>
        <div style={{ position: "absolute", right: 300, bottom: 150, fontFamily: sans, fontSize: 26, color: "#9c938d" }}>what happens when you land late</div>
        <div style={{ position: "absolute", left: 1640 - bar + 120, bottom: 150, width: bar, height: 30, background: C.flap }} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 470, display: "flex", justifyContent: "center", gap: 18, fontFamily: display, fontWeight: 500, fontSize: 64, letterSpacing: "-0.03em", color: C.ink }}>
          {words.map(({ w, at }) =>
            f >= at ? (
              <span key={w} style={{ display: "inline-block", transform: f < at + 2 ? "translateY(-26px) scale(0.86)" : undefined }}>
                {w}
              </span>
            ) : null,
          )}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

// ---------- B. Layar hitam, teks kecil diacak lalu terbaca ----------
const ABC = "abcdefghijklmnopqrstuvwxyzYKX#";
function Scramble({ text, settle }: { text: string; settle: number }) {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: "#000", alignItems: "center", justifyContent: "center" }}>
      <span style={{ fontFamily: sans, fontSize: 30, color: "#fff", whiteSpace: "pre" }}>
        {text
          .split("")
          .map((ch, i) => (ch === " " || f >= settle + i * 0.4 ? ch : ABC[(f * 5 + i * 11) % ABC.length]))
          .join("")}
      </span>
    </AbsoluteFill>
  );
}

// ---------- C. Kata raksasa diam, gambar di belakangnya berganti ----------
const PHOTOS = [
  { src: "film/window/050.webp", at: 0 },
  { src: "film/clouds/020.webp", at: 12 },
  { src: "film/sky.webp", at: 20 },
  { src: "film/window/088.webp", at: 27 },
  { src: "film/clouds/090.webp", at: 33 },
  { src: "", at: 39 },
];
function BigOverPhotos({ word }: { word: string }) {
  const f = useCurrentFrame();
  const cur = [...PHOTOS].reverse().find((p) => f >= p.at)!;
  const z = 1.02 + (f - cur.at) * 0.006;
  return (
    <AbsoluteFill style={{ background: "#0d0c10", overflow: "hidden" }}>
      {cur.src && <Img src={staticFile(cur.src)} style={{ width: 1920, height: 1080, objectFit: "cover", transform: `scale(${z})`, filter: "contrast(1.05)" }} />}
      <svg width={0} height={0} style={{ position: "absolute" }}>
        <filter id="rough">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="1" seed={Math.floor(f / 2)} result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="5" />
        </filter>
      </svg>
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: -40,
          textAlign: "center",
          fontFamily: anton,
          fontSize: 400,
          lineHeight: 1,
          letterSpacing: "-0.01em",
          color: "#f4f1ec",
          filter: "url(#rough)",
          transform: f < 2 ? "scale(1.08)" : undefined,
        }}
      >
        {word}
      </div>
      {f < 2 && <AbsoluteFill style={{ border: `46px solid ${C.flap}` }} />}
    </AbsoluteFill>
  );
}

// ---------- D. Tumpukan kartu token berganti cepat ----------
const STACK = [
  { s: "BONK", amt: "4,166,000 BONK" },
  { s: "WIF", amt: "27.40 WIF" },
  { s: "POPCAT", amt: "151.5 POPCAT" },
  { s: "JUP", amt: "89.29 JUP" },
  { s: "TRUMP", amt: "6.21 TRUMP" },
  { s: "SOL", amt: "0.36 SOL" },
];
function TokenStack() {
  const f = useCurrentFrame();
  const typed = "what do you get back?".slice(0, Math.floor(f / 1.2));
  const i = Math.floor((f - 4) / 4);
  const final = i >= STACK.length;
  const card = (k: number, style?: CSSProperties) => (
    <div style={{ width: 300, background: "#fff", padding: 14, boxShadow: "0 2px 0 rgba(0,0,0,0.05), 0 18px 40px rgba(30,27,35,0.14)", ...style }}>
      <Img src={staticFile(`tokens/${STACK[k].s}.png`)} style={{ width: 272, height: 272, objectFit: "cover", filter: "grayscale(0.15)" }} />
      <div style={{ marginTop: 10, fontFamily: mono, fontSize: 16, letterSpacing: "0.08em", color: C.ink }}>{STACK[k].amt}</div>
    </div>
  );
  return (
    <AbsoluteFill style={{ background: "#efebe6", overflow: "hidden" }}>
      <div style={{ position: "absolute", left: 150, top: 120, fontFamily: sans, fontSize: 24, color: "#9c938d" }}>
        {typed}
        <span style={{ opacity: Math.floor(f / 6) % 2 ? 0 : 1 }}>_</span>
      </div>
      <div style={{ position: "absolute", left: 1200, top: 210, width: 420, fontFamily: sans, fontSize: 13, lineHeight: 1.55, color: "#c3bab4" }}>{BODY}</div>
      {f >= 4 && !final && (
        <>
          {i > 0 && <div style={{ position: "absolute", left: 1330, top: 640, transform: "rotate(4deg) scale(0.55)", transformOrigin: "0 0" }}>{card(i - 1)}</div>}
          <div style={{ position: "absolute", left: 960 - 150, top: 230, transform: `rotate(${(i % 2 ? 1 : -1) * 2.5}deg)` }}>{card(i)}</div>
        </>
      )}
      {final && (
        <div style={{ position: "absolute", left: 960 - 170, top: 300, width: 340, height: 300, background: C.cash, display: "flex", alignItems: "center", justifyContent: "center", transform: "rotate(-2deg)" }}>
          <span style={{ fontFamily: anton, fontSize: 150, color: "#fff", lineHeight: 1 }}>+$50</span>
        </div>
      )}
    </AbsoluteFill>
  );
}

// ---------- E. Satu kata, melompat ukuran dan font tiap beat ----------
const BEATS: { at: number; size: number; font: string; style?: CSSProperties; box?: boolean; blur?: boolean }[] = [
  { at: 0, size: 110, font: anton, box: true },
  { at: 3, size: 110, font: anton },
  { at: 9, size: 200, font: anton },
  { at: 15, size: 420, font: anton, blur: true },
  { at: 18, size: 420, font: anton },
  { at: 23, size: 300, font: display, style: { fontWeight: 500, letterSpacing: "-0.05em" } },
  { at: 28, size: 230, font: mono, style: { fontWeight: 600, letterSpacing: "-0.04em" } },
  { at: 33, size: 140, font: anton },
];
function PaidBeat({ word }: { word: string }) {
  const f = useCurrentFrame();
  const b = [...BEATS].reverse().find((x) => f >= x.at)!;
  const blur = b.blur && f < b.at + 3 ? 10 - (f - b.at) * 3 : 0;
  return (
    <AbsoluteFill style={{ background: C.flap, alignItems: "center", justifyContent: "center" }}>
      <span
        style={{
          fontFamily: b.font,
          fontSize: b.size,
          lineHeight: 1,
          color: "#fff",
          padding: b.box ? "4px 14px" : undefined,
          background: b.box ? C.gold : undefined,
          filter: blur ? `blur(${blur}px)` : undefined,
          transform: blur ? `scaleY(1.12)` : undefined,
          ...b.style,
        }}
      >
        {word}
      </span>
    </AbsoluteFill>
  );
}

function Sign() {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: C.flap, alignItems: "center", justifyContent: "center" }}>
      <span style={{ fontFamily: display, fontWeight: 500, fontSize: 64, letterSpacing: "-0.035em", color: "#fff", opacity: f < 2 ? 0 : 1 }}>mora.fly</span>
    </AbsoluteFill>
  );
}

const SHOTS: { dur: number; el: ReactNode }[] = [
  { dur: 30, el: <Editorial /> },
  { dur: 20, el: <Scramble text="usually ends up as" settle={4} /> },
  { dur: 46, el: <BigOverPhotos word="LOST TIME" /> },
  { dur: 44, el: <TokenStack /> },
  { dur: 40, el: <PaidBeat word="PAID" /> },
  { dur: 30, el: <Sign /> },
];
const CUTS = SHOTS.map((_, i) => SHOTS.slice(0, i).reduce((s, x) => s + x.dur, 0));
export const SHARP_FRAMES = SHOTS.reduce((s, x) => s + x.dur, 0);

export function Sharp() {
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      {SHOTS.map((s, i) => (
        <Sequence key={i} from={CUTS[i]} durationInFrames={s.dur}>
          {s.el}
        </Sequence>
      ))}
    </AbsoluteFill>
  );
}

