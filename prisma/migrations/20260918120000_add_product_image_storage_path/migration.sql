-- AlterTable
ALTER TABLE "ProductImage" ADD COLUMN "storagePath" TEXT;

-- CreateIndex
CREATE INDEX "ProductImage_storagePath_idx" ON "ProductImage"("storagePath");
