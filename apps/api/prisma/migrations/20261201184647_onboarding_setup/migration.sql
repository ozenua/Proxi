-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Business" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "setupStatus" TEXT NOT NULL DEFAULT 'pending',
    "setupFinishedAt" DATETIME,
    "businessProfileDoneAt" DATETIME,
    "brandIdentityDoneAt" DATETIME,
    "preferencesDoneAt" DATETIME,
    "category" TEXT,
    "description" TEXT,
    "phone" TEXT,
    "website" TEXT,
    "displayName" TEXT,
    "brandColor" TEXT,
    "logo" BLOB,
    "logoMime" TEXT,
    "logoName" TEXT,
    "logoSize" INTEGER,
    "logoUpdatedAt" DATETIME,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "timeZone" TEXT NOT NULL DEFAULT 'Africa/Lagos',
    "dateFormat" TEXT NOT NULL DEFAULT 'DD/MM/YYYY',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Business" ("createdAt", "id", "name", "updatedAt") SELECT "createdAt", "id", "name", "updatedAt" FROM "Business";
DROP TABLE "Business";
ALTER TABLE "new_Business" RENAME TO "Business";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
