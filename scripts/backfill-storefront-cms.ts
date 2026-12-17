/*
 * Moves the hard-coded homepage into the Storefront CMS, so the store looks the same right after upgrading.
 * Safe to run again:
 *   - product views (public/showcase/*.webp) are added only where a product has no photo for that view yet,
 *     so photos uploaded in the Studio are never replaced;
 *   - sections, items and looks are only created when there are no sections yet, so edits made in the
 *     Studio are never overwritten;
 *   - the draft is published only when nothing is live yet.
 * Run: npm run cms:backfill
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, ProductStatus, ViewRole, type Product } from '../generated/prisma/client.js';
import { defaultHomepage } from '../shared/defaultHomepage.js';
import { liveSnapshot, publishDraft, writeDraft } from '../server/src/storefront.js';
import { BUNDLE_DISCOUNT, LOOKS } from '../src/components/showcase/showcaseUtils.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const publicDir = path.resolve('public');

/** Pixel size of a WebP file (lossy, lossless or extended), read from its header. */
function webpSize(file: string): { width: number; height: number } | null {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = b.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (chunk === 'VP8L') {
    const bits = b.readUInt32LE(21);
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
  }
  if (chunk === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  return null;
}

const VIEW_FILES: [ViewRole, string][] = [
  [ViewRole.FRONT, 'showcase/%s.webp'],
  [ViewRole.SIDE, 'showcase/side/%s.webp'],
  [ViewRole.BACK, 'showcase/back/%s.webp'],
];

async function backfillAssets(products: Product[]) {
  let count = 0;
  for (const product of products) {
    for (const [role, pattern] of VIEW_FILES) {
      const rel = pattern.replace('%s', product.slug);
      const file = path.join(publicDir, rel);
      if (!fs.existsSync(file)) continue;
      const existing = await prisma.productAsset.findUnique({ where: { productId_role: { productId: product.id, role } } });
      if (existing) continue;
      const size = webpSize(file);
      if (!size) throw new Error(`Could not read the size of ${rel}`);
      await prisma.productAsset.create({ data: { productId: product.id, role, url: `/${rel}`, ...size } });
      count += 1;
    }
  }
  return count;
}

async function backfillSections() {
  if ((await prisma.storefrontSection.count()) > 0) return false;
  // Same picks, in the same order, as the old homepage made from GET /api/products.
  const products = await prisma.product.findMany({ include: { category: true, inventory: true }, orderBy: { featured: 'desc' } });
  const catalog = products.map((p) => ({
    id: p.id,
    slug: p.slug,
    category: p.category.name,
    available: p.status === ProductStatus.ACTIVE && (p.inventory?.stockQuantity ?? 0) > 0,
  }));
  await prisma.$transaction((tx) => writeDraft(tx, defaultHomepage(catalog, LOOKS, Math.round(BUNDLE_DISCOUNT * 100))));
  return true;
}

async function main() {
  const products = await prisma.product.findMany();
  const assets = await backfillAssets(products);
  const createdSections = await backfillSections();
  const published = (await liveSnapshot(prisma)) ? null : await publishDraft(prisma, null);
  console.log(
    `[cms:backfill] product views added: ${assets}; sections ${createdSections ? 'created' : 'already present, left as they are'}; ` +
      (published ? `published snapshot ${published.id}` : 'a live version already exists, nothing published'),
  );
}

main()
  .catch((error) => {
    console.error('[cms:backfill] failed:', error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
