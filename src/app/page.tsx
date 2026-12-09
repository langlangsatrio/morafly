import type { Metadata } from "next";
import { BuiltOnLogos } from "@/components/BuiltOn";
import { LandingSections } from "@/components/LandingSections";
import { SplitHero } from "@/components/SplitHero";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

// Data terstruktur untuk mesin pencari (schema.org WebApplication).
const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: SITE_NAME,
  url: SITE_URL,
  description: SITE_DESCRIPTION,
  applicationCategory: "FinanceApplication",
  operatingSystem: "Web",
  offers: { "@type": "Offer", price: "1", priceCurrency: "USD", description: "Premiums start at 1 USDC" },
};

export default function Home() {
  return (
    // mt-[-110px] = padding atas <main> (32px) + tinggi header (78px): hero mulai dari tepi atas layar, di belakang
    // bar putih navbar. Jadi saat navbar menyusut jadi kapsul, yang terlihat di belakangnya tetap hero (tanpa celah).
    <div className="mt-[-110px] space-y-28 sm:space-y-36">
      <div>
        <SplitHero />
        {/* Strip "dibangun di atas", setinggi 120px supaya hero + strip pas satu layar di desktop. */}
        <div className="relative left-1/2 w-screen -translate-x-1/2 border-y border-ink/[0.06] bg-white">
          <div className="mx-auto flex min-h-[120px] max-w-[1400px] flex-wrap items-center justify-center gap-x-14 gap-y-5 px-6 py-7">
            <span className="micro">Built on</span>
            <BuiltOnLogos />
          </div>
        </div>
      </div>
      <LandingSections />
      <script
        type="application/ld+json"
        // Isinya konstanta di atas, bukan input pengguna. "<" di-escape supaya tidak bisa menutup tag script.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, "\\u003c") }}
      />
    </div>
  );
}
