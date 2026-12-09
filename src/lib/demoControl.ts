import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "./config";

// Kunci tombol demo ("simulate") per polis DAN per pemilik saat ini. Diberikan ke browser pembeli polis demo,
// atau ke pemilik baru setelah membeli cover di pasar sekunder (lihat /api/demo/key, butuh tanda tangan wallet).
// ID polis (ticket_hash) tidak rahasia: terlihat di akun on-chain dan di /api/policies?wallet=,
// jadi tanpa kunci ini siapa pun bisa mengubah status penerbangan demo milik orang lain.
// Pemilik ikut di-HMAC supaya penjual kehilangan kendali demo begitu covernya terjual (kalau tidak, penjual
// bisa menekan "depart on time" di cover yang sudah dibeli orang lain).
// Tanpa state: HMAC dengan rahasia server (dipisahkan dengan label, rahasia aslinya tidak bocor).
export function demoControlKey(policyId: string, owner: string) {
  return createHmac("sha256", config.quoteSignerSecret)
    .update(`mora-demo-control:${policyId}:${owner}`)
    .digest("hex")
    .slice(0, 32);
}

export function checkDemoControlKey(policyId: string, owner: string, given: string | undefined) {
  if (!given || !config.quoteSignerSecret) return false;
  const want = Buffer.from(demoControlKey(policyId, owner));
  const got = Buffer.from(given);
  return got.length === want.length && timingSafeEqual(got, want);
}

// Pesan yang ditandatangani wallet untuk meminta kunci demo (pemilik baru, atau pemilik yang kehilangan kuncinya).
export const DEMO_KEY_MAX_AGE_SEC = 300;
export function demoKeyMessage(policyId: string, wallet: string, issuedAt: number) {
  return `mora.fly: unlock demo controls\nPolicy: ${policyId}\nWallet: ${wallet}\nIssued at: ${issuedAt}`;
}
