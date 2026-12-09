import type { Metadata } from "next";
import { BuiltOnLogos } from "@/components/BuiltOn";
import { SITE_TITLE } from "@/lib/site";
import { LandingSections } from "@/components/LandingSections";
import { ScrollFilm } from "@/components/ScrollFilm";
import { Reveal } from "@/components/ui";

// Varian landing kedua (hero film jendela pesawat yang diputar dengan scroll), untuk dibandingkan dengan homepage.
// Tidak diindeks: isinya sama dengan homepage, jadi kanonikalnya "/".
export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  alternates: { canonical: "/" },
  robots: { index: false, follow: true },
};

// Jumlah frame di public/hero/window (klip Veo 4 detik × 24 fps).
const HERO_FRAMES = 96;

export default function Lp2() {
  return (
    // mt-[-110px] = padding atas <main> (32px) + tinggi header (78px): film mulai dari tepi atas layar, di bawah navbar.
    <div className="mt-[-110px] space-y-28 sm:space-y-36">
      <ScrollFilm frames={HERO_FRAMES} />

      {/* Dibangun di atas */}
      <Reveal className="-mt-12 sm:-mt-16">
        <p className="micro text-center">Built on</p>
        <BuiltOnLogos className="mt-6" />
      </Reveal>

      <LandingSections />
    </div>
  );
}
