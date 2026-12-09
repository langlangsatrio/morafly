-- CreateTable
CREATE TABLE "Activity" (
    "id" TEXT NOT NULL,
    "wallet" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "policyId" TEXT,
    "usd" BIGINT,
    "price" BIGINT,
    "tokens" JSONB NOT NULL,
    "tx" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Activity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Activity_wallet_at_idx" ON "Activity"("wallet", "at");
