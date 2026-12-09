import idl from "@/idl/mora.json";
import { config } from "./config";
import { programId } from "./solana";
import { relayablePrograms } from "./txPrograms";

export function allowedProgramIds() {
  return relayablePrograms(programId().toBase58(), config.swapMode === "jupiter");
}

const PROGRAM_ERRORS = new Map<number, string>(
  ((idl as { errors?: { code: number; msg?: string; name: string }[] }).errors ?? []).map((e) => [e.code, e.msg ?? e.name]),
);

// Ubah log transaksi yang gagal menjadi satu kalimat untuk pengguna.
export function explainTxError(logs: string[], fallback: string): string {
  const text = logs.join("\n");
  const anchorMsg = text.match(/Error Message: ([^\n]+?)\.?(?:\n|$)/)?.[1];
  if (anchorMsg) return `${anchorMsg}.`;
  const custom = text.match(/custom program error: 0x([0-9a-f]+)/i);
  if (custom) {
    const code = parseInt(custom[1], 16);
    if (PROGRAM_ERRORS.has(code)) return `${PROGRAM_ERRORS.get(code)}.`;
    if (code === 1) return "Not enough USDC in your wallet.";
  }
  if (/already in use/i.test(text)) return "This e-ticket is already covered by a policy.";
  if (/insufficient (funds|lamports)/i.test(text + fallback)) return "Not enough USDC or SOL in your wallet.";
  if (/blockhash not found|block height exceeded/i.test(text + fallback)) return "The transaction expired before it landed. Try again.";
  return `The transaction failed on-chain (${fallback.slice(0, 120)}).`;
}
