import { PrismaPg } from "@prisma/adapter-pg";
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// DATABASE_URL = koneksi pooled (Neon: host "-pooler"), cocok untuk route handler dan keeper.
// Migrasi memakai DATABASE_URL_UNPOOLED lewat prisma.config.ts.
// URL Neon memakai sslmode=require. pg 8 sudah memperlakukannya sebagai verify-full, tapi pg 9 akan melonggarkannya,
// jadi verify-full ditulis eksplisit (sertifikat dan nama host tetap dicek).
function connectionString() {
  return process.env.DATABASE_URL?.replace(/sslmode=(require|prefer|verify-ca)\b/, "sslmode=verify-full");
}

function create() {
  const pool = new Pool({ connectionString: connectionString() });
  // Di Vercel (Fluid compute): koneksi idle ditutup sebelum instance fungsi disuspend, jadi tidak bocor ke pooler Neon.
  // Di luar Vercel (dev, keeper, skrip) fungsi ini tidak melakukan apa-apa.
  attachDatabasePool(pool);
  const adapter = new PrismaPg(pool);
  // Bawaan Prisma memberi 2 detik untuk memulai transaksi. Ke Neon itu bisa kurang: koneksi TLS baru,
  // dan compute yang baru bangun dari scale-to-zero butuh ratusan milidetik.
  return new PrismaClient({ adapter, transactionOptions: { maxWait: 10_000, timeout: 20_000 } });
}

export const db = globalForPrisma.prisma ?? create();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;
