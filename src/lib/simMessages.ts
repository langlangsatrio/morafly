import { walletActionMessage } from "./quote";

// Pesan yang ditandatangani wallet di mode simulasi. Server menyusun ulang pesan yang sama saat memverifikasi.

export function buyMessage(q: { id: string; wallet: string; premium: bigint | number; payout: bigint | number; flightKey: string }) {
  return walletActionMessage("buy delay cover", {
    quote: q.id,
    flight: q.flightKey,
    premium: `${Number(q.premium) / 1e6} USDC`,
    payout: `${Number(q.payout) / 1e6} USDC`,
    wallet: q.wallet,
  });
}

export type LpAction = "deposit" | "request_withdraw" | "withdraw";

// nonce + waktu terbit: satu tanda tangan hanya berlaku sekali dan sebentar (mencegah replay).
export function lpMessage(action: LpAction, wallet: string, amount: number, nonce: string, issuedAt: number) {
  const label = { deposit: "deposit capital", request_withdraw: "request withdrawal", withdraw: "withdraw capital" }[action];
  return walletActionMessage(label, {
    amount: action === "deposit" ? `${amount / 1e6} USDC` : `${amount} shares`,
    wallet,
    nonce,
    issued: new Date(issuedAt * 1000).toISOString(),
  });
}
