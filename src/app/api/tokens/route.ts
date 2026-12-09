import { handle, json } from "@/lib/api";
import { filterRules, listTokens } from "@/lib/coingecko";

// GET /api/tokens: token yang boleh dipakai bayar/cair (saringan CoinGecko), cache 5 menit.
export const GET = handle(async () => {
  const { tokens, online } = await listTokens();
  return json({ tokens, online, filter: filterRules, attribution: "Data by CoinGecko API" });
});
