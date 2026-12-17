import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '../../../generated/prisma/client.js';
import { prisma } from '../db.js';
import { optionalAdmin } from '../middleware/auth.js';
import { fail, ok } from '../utils.js';
import { liveSnapshot, publicView, publishDraft, readDraft, writeDraft } from '../storefront.js';
import {
  SECTION_DEFAULTS,
  SECTION_TYPES,
  checkSectionSettings,
  isSafeHref,
  type SectionType,
  type StorefrontPayload,
} from '../../../shared/storefront.js';

/* ---------------- Public: GET /api/storefront ---------------- */

export const storefrontPublicRouter = Router();

// Shoppers get the live version. Signed-in staff can add ?preview=draft to see unpublished changes.
storefrontPublicRouter.get('/storefront', optionalAdmin, async (req, res) => {
  if (req.query.preview === 'draft') {
    if (!req.admin) return fail(res, 'Sign in to the admin to preview drafts', 401);
    res.setHeader('Cache-Control', 'no-store');
    return ok(res, publicView(await readDraft(prisma)));
  }
  const live = await liveSnapshot(prisma);
  if (!live) return fail(res, 'The storefront has not been published yet', 404);
  return ok(res, publicView(live.payload as unknown as StorefrontPayload));
});

/* ---------------- Admin: mounted on /api/admin (managers are read-only there) ---------------- */

export const storefrontAdminRouter = Router();

const href = z.string().trim().max(300).refine(isSafeHref, 'Links must start with / or https://');
const imageUrl = z.string().trim().max(500).refine((u) => u.startsWith('/') && !u.startsWith('//') || u.startsWith('https://'), 'Images must be site paths or https');
const slug = z.string().trim().regex(/^[a-z0-9][a-z0-9-]{1,39}$/, 'Use 2-40 lowercase letters, digits and dashes');
const productId = z.string().min(1).max(64);
const roles = z.enum(['FRONT', 'SIDE', 'BACK']);

const chromeSchema = z.object({
  announcement: z.object({
    enabled: z.boolean(),
    text: z.string().max(200),
    code: z.string().max(40),
    secondary: z.string().max(200),
    linkLabel: z.string().max(60),
    linkHref: href,
  }).strict(),
  // Header links are router links, so site paths only.
  navLinks: z.array(z.object({ label: z.string().trim().min(1).max(40), href: href.refine((h) => h.startsWith('/'), 'Header links must be site paths like /shop or /#runway') }).strict()).max(10),
  cursor: z.enum(['ring', 'default']),
}).strict();

const sectionPatchSchema = z.object({
  slug: slug.optional(),
  isActive: z.boolean().optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  settings: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
}).strict();

const itemsSchema = z.object({
  items: z.array(z.object({
    productId,
    scale: z.number().min(0.2).max(3),
    offsetX: z.number().int().min(-400).max(400),
    offsetY: z.number().int().min(-400).max(400),
    rotationDeg: z.number().min(-180).max(180),
    hookType: z.enum(['HANGER', 'CLIP', 'RING', 'NONE']),
    tagAngleDeg: z.number().min(-45).max(45).nullable(),
    showPriceTag: z.boolean(),
    restViewRole: roles,
    hoverViewRole: roles,
  }).strict()).max(40),
}).strict();

const lookSchema = z.object({
  title: z.string().trim().min(1).max(80),
  imageUrl,
  imageAspect: z.number().min(0.1).max(3),
  isActive: z.boolean(),
  discountType: z.enum(['PERCENT', 'FIXED']),
  discountValue: z.number().min(0).max(1_000_000),
}).strict().refine((l) => l.discountType !== 'PERCENT' || l.discountValue <= 90, { message: 'A bundle can take at most 90% off', path: ['discountValue'] });

const pinsSchema = z.object({
  pins: z.array(z.object({ productId, xPct: z.number().min(0).max(100), yPct: z.number().min(0).max(100) }).strict()).max(12),
}).strict();

const assetsSchema = z.object({
  assets: z.array(z.object({
    role: roles,
    // Only files that went through the upload endpoint's checks, or the bundled showcase images.
    url: z.string().regex(/^\/(uploads|showcase)\/[A-Za-z0-9._/-]+\.(webp|png)$/, 'Upload the image first').refine((u) => !u.includes('..')),
    width: z.number().int().min(1).max(8000),
    height: z.number().int().min(1).max(8000),
  }).strict()).max(3),
}).strict();

/** JSON with sorted keys, so a draft can be compared with the stored (jsonb, key-reordered) live payload. */
const stableJson = (value: unknown): string =>
  JSON.stringify(value, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));

async function assertProducts(ids: string[]) {
  const unique = [...new Set(ids)];
  const found = await prisma.product.count({ where: { id: { in: unique } } });
  if (found !== unique.length) throw new HttpError(422, 'One or more products no longer exist');
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Turns HttpError and unique-slug clashes into proper responses; everything else goes to the app's handler. */
const handle = (fn: (req: any, res: any) => Promise<unknown>) => async (req: any, res: any, next: any) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error instanceof HttpError) return fail(res, error.message, error.status);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return fail(res, 'That anchor is already used by another section', 409);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') return fail(res, 'Not found', 404);
    next(error);
  }
};

const draftState = async () => {
  const [draft, live] = await Promise.all([readDraft(prisma), liveSnapshot(prisma)]);
  return {
    draft,
    liveSnapshotId: live?.id ?? null,
    publishedAt: live?.createdAt ?? null,
    hasUnpublishedChanges: !live || stableJson(draft) !== stableJson(live.payload),
  };
};

storefrontAdminRouter.get('/storefront/draft', handle(async (_req, res) => ok(res, await draftState())));

storefrontAdminRouter.put('/storefront/settings', handle(async (req, res) => {
  const chrome = chromeSchema.parse(req.body);
  await prisma.storefrontSettings.upsert({ where: { id: 'default' }, update: { draft: chrome }, create: { id: 'default', draft: chrome } });
  return ok(res, await draftState(), 'Store settings saved to the draft');
}));

storefrontAdminRouter.post('/storefront/sections', handle(async (req, res) => {
  const input = z.object({ type: z.enum(SECTION_TYPES), slug: slug.optional() }).strict().parse(req.body);
  const last = await prisma.storefrontSection.findFirst({ orderBy: { sortOrder: 'desc' } });
  const section = await prisma.storefrontSection.create({
    data: {
      type: input.type,
      slug: input.slug ?? `${input.type.toLowerCase().replace(/_/g, '-')}-${Date.now().toString(36)}`,
      sortOrder: (last?.sortOrder ?? -1) + 1,
      settings: SECTION_DEFAULTS[input.type],
    },
  });
  return ok(res, { id: section.id, ...(await draftState()) }, 'Section added', 201);
}));

storefrontAdminRouter.patch('/storefront/sections/:id', handle(async (req, res) => {
  const input = sectionPatchSchema.parse(req.body);
  const section = await prisma.storefrontSection.findUnique({ where: { id: req.params.id } });
  if (!section) throw new HttpError(404, 'Section not found');
  let settings: Prisma.InputJsonValue | undefined;
  if (input.settings) {
    const checked = checkSectionSettings(section.type as SectionType, { ...(section.settings as object), ...input.settings });
    if ('error' in checked) throw new HttpError(422, checked.error);
    settings = checked.settings;
  }
  const startsAt = input.startsAt === undefined ? section.startsAt : input.startsAt && new Date(input.startsAt);
  const endsAt = input.endsAt === undefined ? section.endsAt : input.endsAt && new Date(input.endsAt);
  if (startsAt && endsAt && endsAt <= startsAt) throw new HttpError(422, 'The end of the schedule must come after its start');
  await prisma.storefrontSection.update({
    where: { id: section.id },
    data: { slug: input.slug, isActive: input.isActive, startsAt, endsAt, settings },
  });
  return ok(res, await draftState(), 'Section saved to the draft');
}));

storefrontAdminRouter.delete('/storefront/sections/:id', handle(async (req, res) => {
  await prisma.storefrontSection.delete({ where: { id: req.params.id } });
  return ok(res, await draftState(), 'Section removed from the draft');
}));

storefrontAdminRouter.post('/storefront/sections/:id/duplicate', handle(async (req, res) => {
  const draft = await readDraft(prisma);
  const index = draft.sections.findIndex((s) => s.id === req.params.id);
  if (index < 0) throw new HttpError(404, 'Section not found');
  const source = draft.sections[index];
  const taken = new Set(draft.sections.map((s) => s.slug));
  let copySlug = `${source.slug}-copy`.slice(0, 40);
  for (let n = 2; taken.has(copySlug); n += 1) copySlug = `${source.slug.slice(0, 33)}-copy-${n}`;

  await prisma.$transaction(async (tx) => {
    // Make room right after the original.
    await tx.storefrontSection.updateMany({ where: { sortOrder: { gt: index } }, data: { sortOrder: { increment: 1 } } });
    await tx.storefrontSection.create({
      data: {
        slug: copySlug,
        type: source.type,
        sortOrder: index + 1,
        isActive: false, // a copy starts hidden, so it never doubles up on the live page by accident
        startsAt: source.startsAt,
        endsAt: source.endsAt,
        settings: source.settings,
        items: { create: source.items.map((item, i) => ({ ...item, sortOrder: i })) },
        looks: {
          create: source.looks.map(({ id: _id, pins, ...look }, i) => ({
            ...look,
            sortOrder: i,
            pins: { create: pins.map((pin, j) => ({ ...pin, sortOrder: j })) },
          })),
        },
      },
    });
  });
  return ok(res, await draftState(), 'Section duplicated (hidden until you switch it on)', 201);
}));

storefrontAdminRouter.put('/storefront/sections/order', handle(async (req, res) => {
  const { ids } = z.object({ ids: z.array(z.string()).max(50) }).strict().parse(req.body);
  const current = await prisma.storefrontSection.findMany({ select: { id: true } });
  if (ids.length !== current.length || new Set(ids).size !== ids.length || !current.every((s) => ids.includes(s.id))) {
    throw new HttpError(422, 'The order must list every section exactly once');
  }
  await prisma.$transaction(ids.map((id, sortOrder) => prisma.storefrontSection.update({ where: { id }, data: { sortOrder } })));
  return ok(res, await draftState(), 'Section order saved to the draft');
}));

storefrontAdminRouter.put('/storefront/sections/:id/items', handle(async (req, res) => {
  const { items } = itemsSchema.parse(req.body);
  const section = await prisma.storefrontSection.findUnique({ where: { id: req.params.id } });
  if (!section) throw new HttpError(404, 'Section not found');
  await assertProducts(items.map((i) => i.productId));
  await prisma.$transaction([
    prisma.sectionItem.deleteMany({ where: { sectionId: section.id } }),
    prisma.sectionItem.createMany({ data: items.map((item, sortOrder) => ({ ...item, sortOrder, sectionId: section.id })) }),
  ]);
  return ok(res, await draftState(), 'Items saved to the draft');
}));

storefrontAdminRouter.post('/storefront/sections/:id/looks', handle(async (req, res) => {
  const input = lookSchema.parse(req.body);
  const section = await prisma.storefrontSection.findUnique({ where: { id: req.params.id } });
  if (!section || section.type !== 'RUNWAY_LOOKS') throw new HttpError(404, 'Try the Look section not found');
  const last = await prisma.editorialLook.findFirst({ where: { sectionId: section.id }, orderBy: { sortOrder: 'desc' } });
  const look = await prisma.editorialLook.create({ data: { ...input, sectionId: section.id, sortOrder: (last?.sortOrder ?? -1) + 1 } });
  return ok(res, { id: look.id, ...(await draftState()) }, 'Look added to the draft', 201);
}));

storefrontAdminRouter.put('/storefront/looks/:id', handle(async (req, res) => {
  const input = lookSchema.parse(req.body);
  await prisma.editorialLook.update({ where: { id: req.params.id }, data: input });
  return ok(res, await draftState(), 'Look saved to the draft');
}));

storefrontAdminRouter.delete('/storefront/looks/:id', handle(async (req, res) => {
  await prisma.editorialLook.delete({ where: { id: req.params.id } });
  return ok(res, await draftState(), 'Look removed from the draft');
}));

storefrontAdminRouter.put('/storefront/looks/:id/pins', handle(async (req, res) => {
  const { pins } = pinsSchema.parse(req.body);
  const look = await prisma.editorialLook.findUnique({ where: { id: req.params.id } });
  if (!look) throw new HttpError(404, 'Look not found');
  await assertProducts(pins.map((p) => p.productId));
  await prisma.$transaction([
    prisma.lookPin.deleteMany({ where: { lookId: look.id } }),
    prisma.lookPin.createMany({ data: pins.map((pin, sortOrder) => ({ ...pin, sortOrder, lookId: look.id })) }),
  ]);
  return ok(res, await draftState(), 'Pins saved to the draft');
}));

storefrontAdminRouter.post('/storefront/publish', handle(async (req, res) => {
  const snapshot = await publishDraft(prisma, req.admin?.sub ?? null);
  return ok(res, { snapshotId: snapshot.id, ...(await draftState()) }, 'Published');
}));

storefrontAdminRouter.post('/storefront/discard', handle(async (_req, res) => {
  const live = await liveSnapshot(prisma);
  if (!live) throw new HttpError(409, 'Nothing has been published yet, so there is nothing to go back to');
  await prisma.$transaction((tx) => writeDraft(tx, live.payload as unknown as StorefrontPayload));
  return ok(res, await draftState(), 'Draft changes discarded');
}));

storefrontAdminRouter.get('/storefront/snapshots', handle(async (_req, res) => {
  const snapshots = await prisma.storefrontSnapshot.findMany({
    orderBy: { createdAt: 'desc' },
    select: { id: true, isLive: true, createdAt: true, createdBy: { select: { name: true } } },
  });
  return ok(res, snapshots.map((s) => ({ id: s.id, isLive: s.isLive, createdAt: s.createdAt, createdBy: s.createdBy?.name ?? 'System' })));
}));

// Rollback: the chosen version goes live again and becomes the draft.
storefrontAdminRouter.post('/storefront/snapshots/:id/restore', handle(async (req, res) => {
  const snapshot = await prisma.storefrontSnapshot.findUnique({ where: { id: req.params.id } });
  if (!snapshot) throw new HttpError(404, 'Version not found');
  await prisma.$transaction(async (tx) => {
    await writeDraft(tx, snapshot.payload as unknown as StorefrontPayload);
    await tx.storefrontSnapshot.updateMany({ where: { isLive: true }, data: { isLive: false } });
    await tx.storefrontSnapshot.update({ where: { id: snapshot.id }, data: { isLive: true } });
  });
  return ok(res, await draftState(), 'Version restored and live');
}));

/* Product views (cutouts) for the showcase. Saved live, like any other product edit. */
storefrontAdminRouter.put('/products/:id/assets', handle(async (req, res) => {
  const { assets } = assetsSchema.parse(req.body);
  if (new Set(assets.map((a) => a.role)).size !== assets.length) throw new HttpError(422, 'Give each view (front, side, back) at most once');
  const product = await prisma.product.findUnique({ where: { id: req.params.id } });
  if (!product) throw new HttpError(404, 'Product not found');
  await prisma.$transaction([
    prisma.productAsset.deleteMany({ where: { productId: product.id } }),
    prisma.productAsset.createMany({ data: assets.map((a) => ({ ...a, productId: product.id })) }),
  ]);
  return ok(res, await prisma.productAsset.findMany({ where: { productId: product.id } }), 'Product views saved');
}));

storefrontAdminRouter.get('/products/:id/assets', handle(async (req, res) =>
  ok(res, await prisma.productAsset.findMany({ where: { productId: req.params.id } }))));
