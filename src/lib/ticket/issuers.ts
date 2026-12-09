// Daftar resmi maskapai/OTA: domain penandatangan DKIM (d=) yang diterima.
// Subdomain dari domain di daftar ikut diterima (misal email.airasia.com).
// Domain mirip seperti garuda-tiket.com otomatis ditolak karena bukan domain/subdomain di daftar.
//
// Parser khusus per maskapai ditambahkan setelah ada contoh .eml asli.
// Sementara semua memakai parser umum (lihat parse.ts), yang mewajibkan nomor penerbangan
// dan tanggal yang dipilih pembeli muncul di bagian email yang ditandatangani.

export type Issuer = {
  id: string;
  name: string;
  domains: string[];
  demoOnly?: boolean;
};

export const DEMO_DKIM_DOMAIN = "demo-air.test";
export const DEMO_DKIM_SELECTOR = "dc1";

export const ISSUERS: Issuer[] = [
  { id: "garuda", name: "Garuda Indonesia", domains: ["garuda-indonesia.com"] },
  { id: "airasia", name: "AirAsia", domains: ["airasia.com"] },
  { id: "lionair", name: "Lion Air Group", domains: ["lionair.co.id", "lionairgroup.com"] },
  { id: "traveloka", name: "Traveloka", domains: ["traveloka.com"] },
  { id: "tiketcom", name: "tiket.com", domains: ["tiket.com"] },
  { id: "demo", name: "Demo Air (test)", domains: [DEMO_DKIM_DOMAIN], demoOnly: true },
];

export function issuerForDomain(signingDomain: string, demoMode: boolean): Issuer | null {
  const d = signingDomain.toLowerCase().replace(/\.$/, "");
  for (const iss of ISSUERS) {
    if (iss.demoOnly && !demoMode) continue;
    if (iss.domains.some((dom) => d === dom || d.endsWith(`.${dom}`))) return iss;
  }
  return null;
}
