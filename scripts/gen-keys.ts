// Mengisi kunci yang masih kosong di .env.local. Nilai yang sudah ada tidak ditimpa.
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";

const path = ".env.local";
if (!existsSync(path)) copyFileSync(".env.example", path);
let env = readFileSync(path, "utf8");

function fill(key: string, make: () => string) {
  const re = new RegExp(`^${key}=(.*)$`, "m");
  const m = env.match(re);
  if (m && m[1].trim() !== "") return false;
  const line = `${key}=${make()}`;
  env = m ? env.replace(re, line) : `${env.trimEnd()}\n${line}\n`;
  return true;
}

const made: string[] = [];
if (fill("ADMIN_TOKEN", () => randomBytes(18).toString("base64url"))) made.push("ADMIN_TOKEN");
if (fill("QUOTE_SIGNER_SECRET", () => bs58.encode(Keypair.generate().secretKey))) made.push("QUOTE_SIGNER_SECRET");
if (fill("KEEPER_SECRET", () => bs58.encode(Keypair.generate().secretKey))) made.push("KEEPER_SECRET");
if (
  fill("DEMO_DKIM_PRIVATE_KEY", () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    return Buffer.from(privateKey.export({ type: "pkcs8", format: "pem" })).toString("base64");
  })
)
  made.push("DEMO_DKIM_PRIVATE_KEY");

writeFileSync(path, env);
console.log(made.length ? `Diisi: ${made.join(", ")}` : "Semua kunci sudah ada.");
console.log("ADMIN_TOKEN ada di .env.local (dipakai untuk masuk ke /admin).");
