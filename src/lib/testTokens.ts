import devnet from "./testTokens.devnet.json";

// Token tiruan devnet (dibuat oleh scripts/setup-test-tokens-devnet.ts). Kuncinya mint mainnet token asli:
// harga, volume, dan likuiditas tetap diambil dari CoinGecko untuk token asli itu, lalu dipakai untuk menukar
// token tiruannya. Dipakai server dan browser (tanpa config server).

export type TestToken = { mint: string; symbol: string; decimals: number };

const BY_REAL = devnet as Record<string, TestToken>;
const BY_TEST = new Map(Object.entries(BY_REAL).map(([real, t]) => [t.mint, { ...t, real }]));

/** Token tiruan untuk mint mainnet `realMint`, atau null kalau tidak ada (mis. USDC, SOL). */
export const testTokenFor = (realMint: string): TestToken | null => BY_REAL[realMint] ?? null;

/** Mint mainnet token asli untuk mint tiruan `testMint`. */
export const realMintFor = (testMint: string): string | null => BY_TEST.get(testMint)?.real ?? null;

/** Token tiruan untuk mint tiruan `testMint`, atau null. */
export const testTokenByMint = (testMint: string): TestToken | null => BY_TEST.get(testMint) ?? null;

/** Token tiruan yang dibagikan faucet demo. Hanya ini yang bisa dipakai membayar: pembeli tidak bisa mendapat yang lain. */
export const FAUCET_TEST_SYMBOLS = ["BONK", "WIF", "JUP"];

/** Token tiruan untuk `realMint` kalau faucet membagikannya, atau null. */
export const payableTestTokenFor = (realMint: string): TestToken | null => {
  const t = testTokenFor(realMint);
  return t && FAUCET_TEST_SYMBOLS.includes(t.symbol) ? t : null;
};

/** Simbol yang ditampilkan untuk token tiruan: "tBONK". */
export const testSymbol = (symbol: string) => `t${symbol}`;
