import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import {
  DEFAULT_CHROME,
  isSectionLive,
  withDefaults,
  type StoreChrome,
  type StorefrontPayload,
  type StorefrontSection,
} from '../../shared/storefront.js';

type Db = PrismaClient | Prisma.TransactionClient;

export const SNAPSHOTS_KEPT = 10;

const draftInclude = {
  items: { orderBy: { sortOrder: 'asc' } },
  looks: { orderBy: { sortOrder: 'asc' }, include: { pins: { orderBy: { sortOrder: 'asc' } } } },
} satisfies Prisma.StorefrontSectionInclude;

/** The draft storefront as it stands in the tables, in the published payload's shape. */
export async function readDraft(db: Db): Promise<StorefrontPayload> {
  const [settings, sections] = await Promise.all([
    db.storefrontSettings.findUnique({ where: { id: 'default' } }),
    db.storefrontSection.findMany({ orderBy: { sortOrder: 'asc' }, include: draftInclude }),
  ]);
  return {
    chrome: { ...DEFAULT_CHROME, ...((settings?.draft as Partial<StoreChrome> | undefined) ?? {}) },
    sections: sections.map((s): StorefrontSection => ({
      id: s.id,
      slug: s.slug,
      type: s.type,
      isActive: s.isActive,
      startsAt: s.startsAt?.toISOString() ?? null,
      endsAt: s.endsAt?.toISOString() ?? null,
      settings: withDefaults(s.type, s.settings),
      items: s.items.map(({ productId, scale, offsetX, offsetY, rotationDeg, hookType, tagAngleDeg, showPriceTag, restViewRole, hoverViewRole }) => ({
        productId, scale, offsetX, offsetY, rotationDeg, hookType, tagAngleDeg, showPriceTag, restViewRole, hoverViewRole,
      })),
      looks: s.looks.map((l) => ({
        id: l.id,
        title: l.title,
        imageUrl: l.imageUrl,
        imageAspect: l.imageAspect,
        isActive: l.isActive,
        discountType: l.discountType,
        discountValue: l.discountValue,
        pins: l.pins.map(({ productId, xPct, yPct }) => ({ productId, xPct, yPct })),
      })),
    })),
  };
}

export const liveSnapshot = (db: Db) => db.storefrontSnapshot.findFirst({ where: { isLive: true }, orderBy: { createdAt: 'desc' } });

/** Publish the draft: it becomes the live snapshot, and only the newest SNAPSHOTS_KEPT are kept. */
export async function publishDraft(db: PrismaClient, adminId: string | null) {
  return db.$transaction(async (tx) => {
    const payload = await readDraft(tx);
    await tx.storefrontSnapshot.updateMany({ where: { isLive: true }, data: { isLive: false } });
    const snapshot = await tx.storefrontSnapshot.create({
      data: { payload: payload as unknown as Prisma.InputJsonValue, isLive: true, createdById: adminId },
    });
    const old = await tx.storefrontSnapshot.findMany({ orderBy: { createdAt: 'desc' }, skip: SNAPSHOTS_KEPT, select: { id: true } });
    if (old.length) await tx.storefrontSnapshot.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
    return snapshot;
  });
}

/**
 * Replace the draft with a payload (for discard and restore). Items and pins of products deleted since
 * the payload was saved are dropped, since they can no longer be shown.
 */
export async function writeDraft(tx: Prisma.TransactionClient, payload: StorefrontPayload) {
  const productIds = [...new Set(payload.sections.flatMap((s) => [...s.items.map((i) => i.productId), ...s.looks.flatMap((l) => l.pins.map((p) => p.productId))]))];
  const existing = new Set((await tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true } })).map((p) => p.id));

  await tx.storefrontSection.deleteMany({});
  await tx.storefrontSettings.upsert({
    where: { id: 'default' },
    update: { draft: payload.chrome as unknown as Prisma.InputJsonValue },
    create: { id: 'default', draft: payload.chrome as unknown as Prisma.InputJsonValue },
  });
  for (const [sortOrder, s] of payload.sections.entries()) {
    await tx.storefrontSection.create({
      data: {
        id: s.id,
        slug: s.slug,
        type: s.type,
        sortOrder,
        isActive: s.isActive,
        startsAt: s.startsAt ? new Date(s.startsAt) : null,
        endsAt: s.endsAt ? new Date(s.endsAt) : null,
        settings: s.settings,
        items: { create: s.items.filter((i) => existing.has(i.productId)).map((item, i) => ({ ...item, sortOrder: i })) },
        looks: {
          create: s.looks.map(({ pins, ...look }, i) => ({
            ...look,
            sortOrder: i,
            pins: { create: pins.filter((p) => existing.has(p.productId)).map((pin, j) => ({ ...pin, sortOrder: j })) },
          })),
        },
      },
    });
  }
}

/** What shoppers get: only sections that are on and inside their schedule, and only active looks. */
export const publicView = (payload: StorefrontPayload, now = new Date()): StorefrontPayload => ({
  chrome: payload.chrome,
  sections: payload.sections
    .filter((s) => isSectionLive(s, now))
    .map((s) => ({ ...s, looks: s.looks.filter((l) => l.isActive) })),
});
