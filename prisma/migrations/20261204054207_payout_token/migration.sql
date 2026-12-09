-- AlterTable
ALTER TABLE "PayoutLog" ADD COLUMN     "payoutSymbol" TEXT NOT NULL DEFAULT 'USDC',
ADD COLUMN     "priceUsd" DOUBLE PRECISION,
ADD COLUMN     "tokenAmount" TEXT;
