-- AlterTable
ALTER TABLE "Business" ADD COLUMN     "address" TEXT,
ADD COLUMN     "contactEmail" TEXT,
ADD COLUMN     "deactivatedAt" TIMESTAMP(3),
ADD COLUMN     "instagram" TEXT,
ADD COLUMN     "landingPage" TEXT NOT NULL DEFAULT 'overview',
ADD COLUMN     "location" TEXT,
ADD COLUMN     "measurementUnit" TEXT NOT NULL DEFAULT 'cm',
ADD COLUMN     "portalShowCollection" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "portalShowDesigns" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "portalShowFittings" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "portalShowMeasurements" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "portalShowPayments" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "portalShowProduction" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "portalWelcome" TEXT,
ADD COLUMN     "referencePrefix" TEXT NOT NULL DEFAULT 'ORD',
ADD COLUMN     "showAddress" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "showEmail" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "showInstagram" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "showPhone" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "showWebsite" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "timeFormat" TEXT NOT NULL DEFAULT '12h';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "showCollection" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "showDesigns" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "showFittings" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "showPayments" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "showProduction" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "avatar" BYTEA,
ADD COLUMN     "avatarMime" TEXT,
ADD COLUMN     "avatarUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "notificationPrefs" JSONB,
ADD COLUMN     "passwordChangedAt" TIMESTAMP(3),
ADD COLUMN     "pendingEmail" TEXT,
ADD COLUMN     "pendingEmailExpiresAt" TIMESTAMP(3),
ADD COLUMN     "pendingEmailTokenHash" TEXT,
ADD COLUMN     "phone" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_pendingEmailTokenHash_key" ON "User"("pendingEmailTokenHash");

