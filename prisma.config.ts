import { config } from "dotenv";
import { defineConfig } from "prisma/config";

config({ path: ".env.local" });
config();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx scripts/seed.ts",
  },
  // CLI Prisma (migrate, studio) memakai koneksi langsung. Pooler Neon (PgBouncer, mode transaksi)
  // tidak mendukung state sesi yang dipakai migrasi. App tetap memakai DATABASE_URL (pooled), lihat src/lib/db.ts.
  datasource: {
    url: process.env["DATABASE_URL_UNPOOLED"] || process.env["DATABASE_URL"],
  },
});
