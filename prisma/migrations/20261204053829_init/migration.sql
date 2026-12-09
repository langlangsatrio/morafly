-- CreateTable
CREATE TABLE "RouteStat" (
    "route" TEXT NOT NULL,
    "pTriggerBps" INTEGER NOT NULL,
    "sampleSize" INTEGER NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RouteStat_pkey" PRIMARY KEY ("route")
);

-- CreateTable
CREATE TABLE "Ticket" (
    "ticketHash" TEXT NOT NULL,
    "flightKey" TEXT NOT NULL,
    "issuer" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Ticket_pkey" PRIMARY KEY ("ticketHash")
);

-- CreateTable
CREATE TABLE "Quote" (
    "id" TEXT NOT NULL,
    "wallet" TEXT NOT NULL,
    "flightKey" TEXT NOT NULL,
    "ticketHash" TEXT NOT NULL,
    "scheduledDep" TIMESTAMP(3) NOT NULL,
    "multiplierBps" INTEGER NOT NULL,
    "premium" BIGINT NOT NULL,
    "payout" BIGINT NOT NULL,
    "payToken" TEXT NOT NULL,
    "payTokenAmt" TEXT NOT NULL,
    "payoutMint" TEXT NOT NULL,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "message" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Quote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FlightCache" (
    "flightKey" TEXT NOT NULL,
    "flightNumber" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "scheduledDep" TIMESTAMP(3) NOT NULL,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FlightCache_pkey" PRIMARY KEY ("flightKey")
);

-- CreateTable
CREATE TABLE "TestFlight" (
    "flightKey" TEXT NOT NULL,
    "flightNumber" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "scheduledDep" TIMESTAMP(3) NOT NULL,
    "delayMinutes" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TestFlight_pkey" PRIMARY KEY ("flightKey")
);

-- CreateTable
CREATE TABLE "FlightObservation" (
    "id" TEXT NOT NULL,
    "flightKey" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "delayMinutes" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FlightObservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FlightReview" (
    "id" TEXT NOT NULL,
    "flightKey" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FlightReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayoutLog" (
    "id" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "flightKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "tx" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayoutLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SimPool" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "totalAssets" BIGINT NOT NULL DEFAULT 0,
    "locked" BIGINT NOT NULL DEFAULT 0,
    "totalShares" BIGINT NOT NULL DEFAULT 0,
    "feesTotal" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "SimPool_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SimLp" (
    "owner" TEXT NOT NULL,
    "shares" BIGINT NOT NULL DEFAULT 0,
    "pendingShares" BIGINT NOT NULL DEFAULT 0,
    "unlockAt" TIMESTAMP(3),

    CONSTRAINT "SimLp_pkey" PRIMARY KEY ("owner")
);

-- CreateTable
CREATE TABLE "SimFlight" (
    "flightKey" TEXT NOT NULL,
    "scheduledDep" TIMESTAMP(3) NOT NULL,
    "delayMinutes" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "triggered" BOOLEAN NOT NULL DEFAULT false,
    "cancelledAt" TIMESTAMP(3),
    "isFinal" BOOLEAN NOT NULL DEFAULT false,
    "totalLocked" BIGINT NOT NULL DEFAULT 0,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "lastUpdate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SimFlight_pkey" PRIMARY KEY ("flightKey")
);

-- CreateTable
CREATE TABLE "SimPolicy" (
    "id" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "flightKey" TEXT NOT NULL,
    "premium" BIGINT NOT NULL,
    "payout" BIGINT NOT NULL,
    "payoutMint" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "SimPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SimTx" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "wallet" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "ref" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SimTx_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Quote_wallet_idx" ON "Quote"("wallet");

-- CreateIndex
CREATE INDEX "FlightObservation_flightKey_source_createdAt_idx" ON "FlightObservation"("flightKey", "source", "createdAt");

-- CreateIndex
CREATE INDEX "PayoutLog_policyId_idx" ON "PayoutLog"("policyId");

-- CreateIndex
CREATE INDEX "SimPolicy_owner_idx" ON "SimPolicy"("owner");

-- CreateIndex
CREATE INDEX "SimPolicy_flightKey_status_idx" ON "SimPolicy"("flightKey", "status");
