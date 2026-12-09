import type { Metadata } from "next";

// Isi halaman ini tergantung wallet yang tersambung, jadi tidak diindeks.
export const metadata: Metadata = {
  title: "Activity",
  robots: { index: false, follow: true },
};

export default function ActivityLayout({ children }: LayoutProps<"/activity">) {
  return children;
}
