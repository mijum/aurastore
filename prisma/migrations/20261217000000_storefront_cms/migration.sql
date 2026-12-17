-- Storefront CMS: product views, homepage sections and items, Try the Look looks and pins,
-- store chrome settings and published snapshots.

-- CreateEnum
CREATE TYPE "ViewRole" AS ENUM ('FRONT', 'SIDE', 'BACK');

-- CreateEnum
CREATE TYPE "StorefrontSectionType" AS ENUM ('CURVED_HERO_RAIL', 'RUNWAY_LOOKS', 'STRAIGHT_RAIL', 'ORBIT', 'PRODUCTS_GRID');

-- CreateEnum
CREATE TYPE "HookType" AS ENUM ('HANGER', 'CLIP', 'RING', 'NONE');

-- CreateEnum
CREATE TYPE "BundleDiscountType" AS ENUM ('PERCENT', 'FIXED');

-- CreateTable
CREATE TABLE "ProductAsset" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "role" "ViewRole" NOT NULL,
    "url" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorefrontSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "draft" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StorefrontSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorefrontSection" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "type" "StorefrontSectionType" NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "settings" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StorefrontSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SectionItem" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "scale" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "offsetX" INTEGER NOT NULL DEFAULT 0,
    "offsetY" INTEGER NOT NULL DEFAULT 0,
    "rotationDeg" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "hookType" "HookType" NOT NULL DEFAULT 'HANGER',
    "tagAngleDeg" DOUBLE PRECISION,
    "showPriceTag" BOOLEAN NOT NULL DEFAULT true,
    "restViewRole" "ViewRole" NOT NULL DEFAULT 'SIDE',
    "hoverViewRole" "ViewRole" NOT NULL DEFAULT 'FRONT',

    CONSTRAINT "SectionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EditorialLook" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "imageAspect" DOUBLE PRECISION NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "discountType" "BundleDiscountType" NOT NULL DEFAULT 'PERCENT',
    "discountValue" DOUBLE PRECISION NOT NULL DEFAULT 10,

    CONSTRAINT "EditorialLook_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LookPin" (
    "id" TEXT NOT NULL,
    "lookId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "xPct" DOUBLE PRECISION NOT NULL,
    "yPct" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "LookPin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorefrontSnapshot" (
    "id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "isLive" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StorefrontSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductAsset_productId_role_key" ON "ProductAsset"("productId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "StorefrontSection_slug_key" ON "StorefrontSection"("slug");

-- CreateIndex
CREATE INDEX "StorefrontSection_sortOrder_idx" ON "StorefrontSection"("sortOrder");

-- CreateIndex
CREATE INDEX "SectionItem_sectionId_sortOrder_idx" ON "SectionItem"("sectionId", "sortOrder");

-- CreateIndex
CREATE INDEX "SectionItem_productId_idx" ON "SectionItem"("productId");

-- CreateIndex
CREATE INDEX "EditorialLook_sectionId_sortOrder_idx" ON "EditorialLook"("sectionId", "sortOrder");

-- CreateIndex
CREATE INDEX "LookPin_lookId_idx" ON "LookPin"("lookId");

-- CreateIndex
CREATE INDEX "LookPin_productId_idx" ON "LookPin"("productId");

-- CreateIndex
CREATE INDEX "StorefrontSnapshot_isLive_idx" ON "StorefrontSnapshot"("isLive");

-- CreateIndex
CREATE INDEX "StorefrontSnapshot_createdAt_idx" ON "StorefrontSnapshot"("createdAt");

-- AddForeignKey
ALTER TABLE "ProductAsset" ADD CONSTRAINT "ProductAsset_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionItem" ADD CONSTRAINT "SectionItem_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "StorefrontSection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionItem" ADD CONSTRAINT "SectionItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EditorialLook" ADD CONSTRAINT "EditorialLook_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "StorefrontSection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LookPin" ADD CONSTRAINT "LookPin_lookId_fkey" FOREIGN KEY ("lookId") REFERENCES "EditorialLook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LookPin" ADD CONSTRAINT "LookPin_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorefrontSnapshot" ADD CONSTRAINT "StorefrontSnapshot_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

