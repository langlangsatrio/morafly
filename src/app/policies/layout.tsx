import type { Metadata } from "next";

// Isi halaman ini tergantung wallet yang tersambung, jadi tidak diindeks.
export const metadata: Metadata = {
  title: "My policies",
  robots: { index: false, follow: true },
};

export default function PoliciesLayout({ children }: LayoutProps<"/policies">) {
  return children;
}
