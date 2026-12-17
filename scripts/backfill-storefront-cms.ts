/*
 * Moves the hard-coded homepage into the Storefront CMS, so the store looks the same right after upgrading.
 * Safe to run again:
 *   - product views (public/showcase/*.webp) are upserted per product and view;
 *   - sections, items and looks are only created when there are no sections yet, so edits made in the
 *     Studio are never overwritten;
 *   - the draft is published only when nothing is live yet.
 * Run: npm run cms:backfill
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, ProductStatus, ViewRole, type HookType, type Product, type StorefrontSectionType } from '../generated/prisma/client.js';
import { SECTION_DEFAULTS, type SectionSettings } from '../shared/storefront.js';
import { liveSnapshot, publishDraft } from '../server/src/storefront.js';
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
      const size = webpSize(file);
      if (!size) throw new Error(`Could not read the size of ${rel}`);
      const data = { url: `/${rel}`, ...size };
      await prisma.productAsset.upsert({
        where: { productId_role: { productId: product.id, role } },
        update: data,
        create: { productId: product.id, role, ...data },
      });
      count += 1;
    }
  }
  return count;
}

/** Trousers hang from a clip bar, other clothes from a hanger, everything else from a ring hook. */
const railHook = (product: Product, category: string): HookType =>
  category !== 'Clothing' ? 'RING' : /trouser|pant|jean|chino|short/i.test(product.slug) ? 'CLIP' : 'HANGER';

async function backfillSections() {
  if ((await prisma.storefrontSection.count()) > 0) return false;

  // Same picks, in the same order, as the old homepage made from GET /api/products. Products that are not
  // on sale right now are kept too: the storefront hides them until they are, as the old homepage did.
  const products = await prisma.product.findMany({
    include: { category: true, inventory: true },
    orderBy: { featured: 'desc' },
  });
  const inCategories = (categories: string[]) => categories.flatMap((c) => products.filter((p) => p.category.name === c));
  const inStock = (list: typeof products) =>
    list.filter((p) => p.status === ProductStatus.ACTIVE && (p.inventory?.stockQuantity ?? 0) > 0);

  const apparel = inCategories(['Clothing']);
  const hero = inStock(apparel).length >= 3 ? apparel : [...apparel, ...inCategories(['Accessories'])];
  const carry = inCategories(['Bags', 'Accessories']);
  const shoesAndWatches = inCategories(['Shoes', 'Watches']);
  const orbit = inStock(shoesAndWatches).length >= 5 ? shoesAndWatches : [...shoesAndWatches, ...inCategories(['Electronics'])];

  const items = (list: typeof products, hook: (p: (typeof products)[number]) => HookType) =>
    list.map((p, sortOrder) => ({ productId: p.id, sortOrder, hookType: hook(p) }));

  const section = (slug: string, type: StorefrontSectionType, sortOrder: number, settings: SectionSettings = {}) => ({
    slug,
    type,
    sortOrder,
    settings: { ...SECTION_DEFAULTS[type], ...settings },
  });

  await prisma.$transaction(async (tx) => {
    await tx.storefrontSection.create({
      data: { ...section('rail', 'CURVED_HERO_RAIL', 0), items: { create: items(hero, () => 'HANGER') } },
    });
    const bySlug = new Map(products.map((p) => [p.slug, p]));
    await tx.storefrontSection.create({
      data: {
        ...section('runway', 'RUNWAY_LOOKS', 1),
        looks: {
          create: LOOKS.map((look, sortOrder) => ({
            title: look.title,
            imageUrl: look.image,
            imageAspect: look.aspect,
            sortOrder,
            discountType: 'PERCENT' as const,
            discountValue: Math.round(BUNDLE_DISCOUNT * 100),
            pins: {
              create: look.pieces.flatMap((piece, i) => {
                const product = bySlug.get(piece.slug);
                return product ? [{ productId: product.id, sortOrder: i, xPct: piece.x, yPct: piece.y }] : [];
              }),
            },
          })),
        },
      },
    });
    await tx.storefrontSection.create({
      data: { ...section('apparel', 'STRAIGHT_RAIL', 2), items: { create: items(apparel, (p) => railHook(p, p.category.name)) } },
    });
    await tx.storefrontSection.create({
      data: {
        ...section('carry', 'STRAIGHT_RAIL', 3, {
          eyebrow: 'Bags',
          eyebrowMuted: 'Hang on the rail',
          body: 'Canvas, leather and titanium, made to be carried every day.',
          ctaHref: '/shop?category=Bags',
          variant: 'bags',
          tone: 'mist',
          itemCount: 9,
        }),
        items: { create: items(carry, (p) => railHook(p, p.category.name)) },
      },
    });
    await tx.storefrontSection.create({
      data: { ...section('orbit', 'ORBIT', 4), items: { create: items(orbit, () => 'NONE') } },
    });
    await tx.storefrontSection.create({ data: section('edit', 'PRODUCTS_GRID', 5) });
  });
  return true;
}

async function main() {
  const products = await prisma.product.findMany();
  const assets = await backfillAssets(products);
  const createdSections = await backfillSections();
  const published = (await liveSnapshot(prisma)) ? null : await publishDraft(prisma, null);
  console.log(
    `[cms:backfill] product views upserted: ${assets}; sections ${createdSections ? 'created' : 'already present, left as they are'}; ` +
      (published ? `published snapshot ${published.id}` : 'a live version already exists, nothing published'),
  );
}

main()
  .catch((error) => {
    console.error('[cms:backfill] failed:', error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
