import type { Metadata } from "next";

// Satu halaman per polis milik seseorang: tidak diindeks, tapi tautannya tetap bisa dibagikan.
export const metadata: Metadata = {
  title: "Boarding pass",
  description: "A mora.fly flight delay cover: live delay status and the payout if the flight runs 60+ minutes late.",
  robots: { index: false, follow: true },
};

export default function PolicyLayout({ children }: LayoutProps<"/policy/[id]">) {
  return children;
}
