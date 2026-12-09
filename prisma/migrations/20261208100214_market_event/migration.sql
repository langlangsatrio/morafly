-- CreateTable
CREATE TABLE "MarketEvent" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "flightKey" TEXT NOT NULL,
    "price" BIGINT NOT NULL,
    "payout" BIGINT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketEvent_flightKey_at_idx" ON "MarketEvent"("flightKey", "at");
