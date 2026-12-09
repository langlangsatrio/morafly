import type { CSSProperties, ReactNode } from "react";
import { Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { C, clamp, display, ease, mono, sans } from "./theme";

// Naik + muncul, dengan easing yang sama dengan web (ease-out-soft).
export function useRise(start: number, dur = 18, dist = 40) {
  const f = useCurrentFrame();
  const t = interpolate(f, [start, start + dur], [0, 1], { ...clamp, easing: ease });
  return { opacity: t, transform: `translateY(${(1 - t) * dist}px)` } as CSSProperties;
}

export function usePop(start: number, damping = 14) {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: f - start, fps, config: { damping, mass: 0.7 } });
}

export function Fill({ children, bg = C.canvas, style }: { children: ReactNode; bg?: string; style?: CSSProperties }) {
  return (
    <div style={{ position: "absolute", inset: 0, background: bg, fontFamily: sans, color: C.ink, overflow: "hidden", ...style }}>
      {children}
    </div>
  );
}

export function Caret({ color = C.gold, h = "0.9em" }: { color?: string; h?: string }) {
  const f = useCurrentFrame();
  const on = Math.floor(f / 15) % 2 === 0;
  return <span style={{ display: "inline-block", width: "0.06em", height: h, background: color, marginLeft: "0.06em", verticalAlign: "-0.08em", opacity: on ? 1 : 0 }} />;
}

export function Coin({ symbol, size = 56 }: { symbol: string; size?: number }) {
  return (
    <Img
      src={staticFile(`tokens/${symbol}.png`)}
      style={{ width: size, height: size, borderRadius: size, boxShadow: `0 0 0 3px #fff`, objectFit: "cover", flex: "none" }}
    />
  );
}

export function Card({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        background: "#fff",
        borderRadius: 40,
        border: "1px solid rgba(11,11,14,0.06)",
        boxShadow: "0 2px 4px rgba(11,11,14,0.04), 0 40px 80px -30px rgba(30,27,35,0.28)",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function Micro({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <p style={{ margin: 0, fontFamily: mono, fontSize: 20, letterSpacing: "0.14em", textTransform: "uppercase", color: C.fog, ...style }}>{children}</p>;
}

export const H = ({ children, size = 120, style }: { children: ReactNode; size?: number; style?: CSSProperties }) => (
  <h1 style={{ margin: 0, fontFamily: display, fontWeight: 500, fontSize: size, letterSpacing: "-0.035em", lineHeight: 1.04, ...style }}>{children}</h1>
);

// Logo mora.fly: tiga busur seperempat lingkaran (pusat di pojok kiri atas, viewBox 12 12 77 77).
// Tiap busur "tergambar" lewat mask berbentuk irisan yang membuka dari 0° ke 90°.
const ARCS = [
  "M89.00 12.00A77 77 0 0 1 12.00 89.00L12.00 76.00A64 64 0 0 0 76.00 12.00Z",
  "M70.00 12.00A58 58 0 0 1 12.00 70.00L12.00 57.00A45 45 0 0 0 57.00 12.00Z",
  "M51.00 12.00A39 39 0 0 1 12.00 51.00L12.00 38.00A26 26 0 0 0 38.00 12.00Z",
];
function wedge(deg: number) {
  const r = 120;
  const a = (Math.min(deg, 89.999) * Math.PI) / 180;
  return `M12 12 L${12 + r} 12 A${r} ${r} 0 0 1 ${12 + r * Math.cos(a)} ${12 + r * Math.sin(a)} Z`;
}

export function LogoMark({ size = 120, color = C.ink, start = 0, stagger = 6, dur = 22 }: { size?: number; color?: string; start?: number; stagger?: number; dur?: number }) {
  const f = useCurrentFrame();
  return (
    <svg viewBox="12 12 77 77" width={size} height={size} style={{ overflow: "visible" }}>
      <defs>
        {ARCS.map((_, i) => {
          const t = interpolate(f, [start + i * stagger, start + i * stagger + dur], [0, 90], { ...clamp, easing: ease });
          return (
            <clipPath id={`arc-${i}-${start}`} key={i}>
              <path d={wedge(t)} />
            </clipPath>
          );
        })}
      </defs>
      {ARCS.map((d, i) => (
        <path key={i} d={d} fill={color} clipPath={`url(#arc-${i}-${start})`} />
      ))}
    </svg>
  );
}

export function Wordmark({ size = 64, color = C.ink }: { size?: number; color?: string }) {
  return <span style={{ fontFamily: display, fontWeight: 500, fontSize: size, letterSpacing: "-0.035em", color }}>mora.fly</span>;
}
