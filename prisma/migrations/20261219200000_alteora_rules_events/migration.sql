-- CreateTable
CREATE TABLE "SearchRule" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "shop" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "synonyms" TEXT NOT NULL DEFAULT '',
    "pinned" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "SearchEvent" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "shop" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "value" REAL NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "SearchRule_shop_query_key" ON "SearchRule"("shop", "query");

-- CreateIndex
CREATE INDEX "SearchEvent_shop_createdAt_idx" ON "SearchEvent"("shop", "createdAt");
