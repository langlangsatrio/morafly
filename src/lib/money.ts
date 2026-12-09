import { MICRO } from "./config";

// Semua jumlah USDC di server disimpan dalam mikro-USDC (6 desimal).

export const toMicro = (usdc: number) => Math.round(usdc * MICRO);
export const fromMicro = (micro: number | bigint) => Number(micro) / MICRO;
export const n = (v: bigint | number) => Number(v);

export function bpsOf(amount: number, bps: number) {
  return Math.floor((amount * bps) / 10_000);
}
