import type { ReactNode } from "react";
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame } from "remotion";
import { clamp } from "./theme";
import { CloudsShot, DelayCounter, EndCard, LogoReveal, Market, PayoutCard, ThreeSteps, TypeLate, WindowShot } from "./scenes";

// Alur ±40 detik @30fps. Tiap adegan masuk dengan fade singkat (potongan cepat ala video launch).
const STEP = 80;
const SCENES: { dur: number; el: ReactNode }[] = [
  { dur: 90, el: <TypeLate /> },
  { dur: 105, el: <DelayCounter /> },
  { dur: 120, el: <WindowShot dur={120} /> },
  { dur: 165, el: <PayoutCard /> },
  { dur: STEP * 3, el: <ThreeSteps per={STEP} /> },
  { dur: 165, el: <Market /> },
  { dur: 120, el: <CloudsShot dur={120} /> },
  { dur: 75, el: <LogoReveal /> },
  { dur: 150, el: <EndCard /> },
];
export const TOTAL = SCENES.reduce((a, s) => a + s.dur, 0);

function FadeIn({ children }: { children: ReactNode }) {
  const f = useCurrentFrame();
  return <AbsoluteFill style={{ opacity: interpolate(f, [0, 6], [0, 1], clamp) }}>{children}</AbsoluteFill>;
}

export function Launch() {
  let at = 0;
  return (
    <AbsoluteFill style={{ background: "#f6f2ec" }}>
      {SCENES.map((s, i) => {
        const from = at;
        at += s.dur;
        return (
          <Sequence key={i} from={from} durationInFrames={s.dur}>
            <FadeIn>{s.el}</FadeIn>
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}
