-- AlterTable
ALTER TABLE "OrderFile" ADD COLUMN "designerNote" TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN "reference" TEXT;

-- AlterTable
ALTER TABLE "ProductionStage" ADD COLUMN "customerUpdate" TEXT;

-- CreateTable
CREATE TABLE "DesignResponse" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "body" TEXT,
    "affectedArea" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "orderId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    CONSTRAINT "DesignResponse_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DesignResponse_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "OrderFile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "senderType" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "clientKey" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "orderId" TEXT NOT NULL,
    CONSTRAINT "Message_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Attachment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "uploadedBy" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "orderId" TEXT NOT NULL,
    "messageId" TEXT,
    "designResponseId" TEXT,
    "adjustmentId" TEXT,
    "issueId" TEXT,
    "feedbackId" TEXT,
    CONSTRAINT "Attachment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Attachment_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Attachment_designResponseId_fkey" FOREIGN KEY ("designResponseId") REFERENCES "DesignResponse" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Attachment_adjustmentId_fkey" FOREIGN KEY ("adjustmentId") REFERENCES "Adjustment" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Attachment_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "FulfillmentIssue" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Attachment_feedbackId_fkey" FOREIGN KEY ("feedbackId") REFERENCES "Feedback" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Adjustment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "orderId" TEXT NOT NULL,
    "garmentId" TEXT,
    "fittingId" TEXT,
    CONSTRAINT "Adjustment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Adjustment_garmentId_fkey" FOREIGN KEY ("garmentId") REFERENCES "Garment" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Adjustment_fittingId_fkey" FOREIGN KEY ("fittingId") REFERENCES "Fitting" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AdjustmentNote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "authorType" TEXT NOT NULL,
    "body" TEXT,
    "status" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "adjustmentId" TEXT NOT NULL,
    CONSTRAINT "AdjustmentNote_adjustmentId_fkey" FOREIGN KEY ("adjustmentId") REFERENCES "Adjustment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Fitting" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "startsAt" DATETIME NOT NULL,
    "location" TEXT,
    "instructions" TEXT,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "orderId" TEXT NOT NULL,
    CONSTRAINT "Fitting_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "FulfillmentIssue" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "orderId" TEXT NOT NULL,
    CONSTRAINT "FulfillmentIssue_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Feedback" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rating" INTEGER NOT NULL,
    "garmentRating" TEXT,
    "communicationRating" TEXT,
    "timelinessRating" TEXT,
    "orderAgain" TEXT,
    "comment" TEXT,
    "testimonialConsent" BOOLEAN NOT NULL DEFAULT false,
    "marketingConsent" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "orderId" TEXT NOT NULL,
    CONSTRAINT "Feedback_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Order" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reference" TEXT NOT NULL,
    "title" TEXT,
    "occasion" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "stepsDone" INTEGER NOT NULL DEFAULT 0,
    "measurementMode" TEXT,
    "measurementProfileId" TEXT,
    "measurementsVisible" BOOLEAN NOT NULL DEFAULT false,
    "fabricSource" TEXT,
    "fabricType" TEXT,
    "fabricColour" TEXT,
    "fabricPattern" TEXT,
    "fabricQuantity" TEXT,
    "fabricStatus" TEXT,
    "fabricNotes" TEXT,
    "productionStart" DATETIME,
    "firstFitting" DATETIME,
    "finalFitting" DATETIME,
    "expectedCompletion" DATETIME,
    "collectionDate" DATETIME,
    "currency" TEXT,
    "totalPrice" INTEGER,
    "depositRequired" INTEGER,
    "depositDueDate" DATETIME,
    "fulfillmentMethod" TEXT,
    "fulfillmentStatus" TEXT NOT NULL DEFAULT 'not_ready',
    "fulfillmentDate" DATETIME,
    "fulfillmentWindow" TEXT,
    "fulfillmentAddress" TEXT,
    "fulfillmentInstructions" TEXT,
    "trackingReference" TEXT,
    "receiptConfirmedAt" DATETIME,
    "customerReadMessagesAt" DATETIME,
    "publishedAt" DATETIME,
    "invitationStatus" TEXT NOT NULL DEFAULT 'not_sent',
    "invitationSentAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    CONSTRAINT "Order_measurementProfileId_fkey" FOREIGN KEY ("measurementProfileId") REFERENCES "MeasurementProfile" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Order_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Order_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Order" ("businessId", "collectionDate", "createdAt", "currency", "customerId", "depositDueDate", "depositRequired", "expectedCompletion", "fabricColour", "fabricNotes", "fabricPattern", "fabricQuantity", "fabricSource", "fabricStatus", "fabricType", "finalFitting", "firstFitting", "id", "invitationSentAt", "invitationStatus", "measurementMode", "measurementProfileId", "measurementsVisible", "occasion", "productionStart", "publishedAt", "reference", "status", "stepsDone", "title", "totalPrice", "updatedAt") SELECT "businessId", "collectionDate", "createdAt", "currency", "customerId", "depositDueDate", "depositRequired", "expectedCompletion", "fabricColour", "fabricNotes", "fabricPattern", "fabricQuantity", "fabricSource", "fabricStatus", "fabricType", "finalFitting", "firstFitting", "id", "invitationSentAt", "invitationStatus", "measurementMode", "measurementProfileId", "measurementsVisible", "occasion", "productionStart", "publishedAt", "reference", "status", "stepsDone", "title", "totalPrice", "updatedAt" FROM "Order";
DROP TABLE "Order";
ALTER TABLE "new_Order" RENAME TO "Order";
CREATE INDEX "Order_businessId_idx" ON "Order"("businessId");
CREATE INDEX "Order_customerId_idx" ON "Order"("customerId");
CREATE INDEX "Order_businessId_status_updatedAt_idx" ON "Order"("businessId", "status", "updatedAt");
CREATE UNIQUE INDEX "Order_businessId_reference_key" ON "Order"("businessId", "reference");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "DesignResponse_fileId_version_idx" ON "DesignResponse"("fileId", "version");

-- CreateIndex
CREATE INDEX "Message_orderId_createdAt_idx" ON "Message"("orderId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Message_orderId_clientKey_key" ON "Message"("orderId", "clientKey");

-- CreateIndex
CREATE INDEX "Attachment_orderId_idx" ON "Attachment"("orderId");

-- CreateIndex
CREATE INDEX "Adjustment_orderId_idx" ON "Adjustment"("orderId");

-- CreateIndex
CREATE INDEX "AdjustmentNote_adjustmentId_idx" ON "AdjustmentNote"("adjustmentId");

-- CreateIndex
CREATE INDEX "Fitting_orderId_startsAt_idx" ON "Fitting"("orderId", "startsAt");

-- CreateIndex
CREATE INDEX "FulfillmentIssue_orderId_idx" ON "FulfillmentIssue"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "Feedback_orderId_key" ON "Feedback"("orderId");
