// Identitas situs untuk metadata, sitemap, dan robots. Aman diimpor dari server mana pun (tanpa rahasia).
import type { Metadata } from "next";

export const SITE_NAME = "mora.fly";
export const SITE_TITLE = "mora.fly · Onchain flight delay protection on Solana";
export const SITE_DESCRIPTION =
  "Cover your flight onchain. Delayed 60+ minutes or cancelled? Get paid automatically in your favorite token. Pay with any token, built on Solana with CoinGecko data.";

// URL publik situs. Urutan: SITE_URL (domain sendiri) → domain produksi Vercel (variabel sistem Vercel,
// tersedia saat build dan runtime) → localhost untuk pengembangan.
function siteUrl() {
  const explicit = process.env.SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) return `https://${vercel}`;
  return "http://localhost:3000";
}

export const SITE_URL = siteUrl();

// Halaman publik yang boleh diindeks, juga isi sitemap.
export const PUBLIC_PATHS = ["/", "/buy", "/market", "/pool"] as const;

const SHARE_IMAGE_ALT =
  "mora.fly: onchain flight delay protection on Solana. A delayed flight pays out automatically in the token you picked.";

// Metadata lengkap untuk satu halaman publik. openGraph/twitter di level halaman MENGGANTIKAN milik layout
// (tidak digabung), jadi gambar dan judulnya ditulis lagi di sini.
export function pageMetadata({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  const fullTitle = `${title} · ${SITE_NAME}`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: "en_US",
      url: path,
      title: fullTitle,
      description,
      images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: SHARE_IMAGE_ALT }],
    },
    twitter: { card: "summary_large_image", title: fullTitle, description, images: ["/twitter-image.png"] },
  };
}
