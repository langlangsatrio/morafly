import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { config } from "./config";
import { flightKeyHash } from "./flightKey";

export function connection() {
  return new Connection(config.rpcUrl, "confirmed");
}

export function programId() {
  if (!config.programId) throw new Error("PROGRAM_ID is not set");
  return new PublicKey(config.programId);
}

export function keeperKeypair() {
  if (!config.keeperSecret) throw new Error("KEEPER_SECRET is not set (npm run keys)");
  return Keypair.fromSecretKey(bs58.decode(config.keeperSecret));
}

// PDA, sesuai seed di program. Flight dan Policy terikat ke pool (seed menyertakan alamat pool).
const poolPda = () =>
  PublicKey.findProgramAddressSync([Buffer.from("pool"), new PublicKey(config.usdcMint).toBuffer()], programId())[0];

export const pdas = {
  pool: poolPda,
  vault: (pool: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("vault"), pool.toBuffer()], programId())[0],
  lp: (pool: PublicKey, owner: PublicKey) =>
    PublicKey.findProgramAddressSync([Buffer.from("lp"), pool.toBuffer(), owner.toBuffer()], programId())[0],
  flight: (flightKey: string, pool = poolPda()) =>
    PublicKey.findProgramAddressSync([Buffer.from("flight"), pool.toBuffer(), flightKeyHash(flightKey)], programId())[0],
  policy: (ticketHashHex: string, pool = poolPda()) =>
    PublicKey.findProgramAddressSync([Buffer.from("policy"), pool.toBuffer(), Buffer.from(ticketHashHex, "hex")], programId())[0],
  // Pasar sekunder: satu listing per polis.
  listing: (policy: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("listing"), policy.toBuffer()], programId())[0],
};

export function explorerTx(sig: string) {
  if (sig.startsWith("sim_")) return null;
  const c =
    config.cluster === "mainnet-beta"
      ? ""
      : config.cluster === "localnet"
        ? `?cluster=custom&customUrl=${encodeURIComponent(config.rpcUrl)}`
        : `?cluster=${config.cluster}`;
  return `https://explorer.solana.com/tx/${sig}${c}`;
}
