import { config } from "../config";
import { chainLedger } from "./chain";
import { simLedger } from "./sim";
import type { Ledger } from "./types";

export function ledger(): Ledger {
  return config.ledgerMode === "chain" ? chainLedger : simLedger;
}

export { simLedger, chainLedger };
export * from "./types";
