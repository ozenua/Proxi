-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "commentId" TEXT;

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "replyToId" TEXT;

-- CreateTable
CREATE TABLE "Comment" (
    "id" TEXT NOT NULL,
    "contextType" TEXT NOT NULL,
    "contextId" TEXT NOT NULL,
    "designVersion" INTEGER,
    "authorType" TEXT NOT NULL,
    "authorId" TEXT,
    "authorName" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "visibility" TEXT NOT NULL DEFAULT 'customer',
    "clientKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "orderId" TEXT NOT NULL,
    "parentId" TEXT,

    CONSTRAINT "Comment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Comment_orderId_contextType_contextId_createdAt_idx" ON "Comment"("orderId", "contextType", "contextId", "createdAt");

-- CreateIndex
CREATE INDEX "Comment_parentId_idx" ON "Comment"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "Comment_orderId_clientKey_key" ON "Comment"("orderId", "clientKey");

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "Message"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Comment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "Comment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Data: customer design comments used to be DesignResponse rows of kind
-- 'feedback'. Move them into Comment (design context, same version, author,
-- time and attachments) so there is one comment system, then remove the old
-- rows. Approvals and change requests stay in DesignResponse.
INSERT INTO "Comment" ("id", "contextType", "contextId", "designVersion", "authorType", "authorId", "authorName", "body", "visibility", "createdAt", "updatedAt", "orderId")
SELECT 'cm_' || dr."id", 'design', dr."fileId", dr."version", 'customer', o."customerId", c."firstName", COALESCE(dr."body", ''), 'customer', dr."createdAt", dr."createdAt", dr."orderId"
FROM "DesignResponse" dr
JOIN "Order" o ON o."id" = dr."orderId"
JOIN "Customer" c ON c."id" = o."customerId"
WHERE dr."kind" = 'feedback';

UPDATE "Attachment" a SET "commentId" = 'cm_' || a."designResponseId", "designResponseId" = NULL
FROM "DesignResponse" dr
WHERE dr."id" = a."designResponseId" AND dr."kind" = 'feedback';

DELETE FROM "DesignResponse" WHERE "kind" = 'feedback';
