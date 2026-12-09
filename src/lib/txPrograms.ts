// Program yang boleh muncul di transaksi mora.fly. Dipakai server (/api/tx/send menolak transaksi lain)
// dan browser (wallet hanya diminta menandatangani transaksi dari server yang isinya sesuai).
// Lighthouse dan Memo ditambahkan sebagian wallet (mis. Phantom) saat menandatangani.
export const BASE_PROGRAMS = [
  "ComputeBudget111111111111111111111111111111",
  "11111111111111111111111111111111",
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  "Ed25519SigVerify111111111111111111111111111",
  "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95",
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo",
];
export const JUPITER_V6 = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";

export function relayablePrograms(programId: string, jupiter: boolean) {
  return new Set([...BASE_PROGRAMS, programId, ...(jupiter ? [JUPITER_V6] : [])]);
}
