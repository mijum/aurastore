import { DEFAULT_CHROME, SECTION_DEFAULTS, type HookType, type SectionSettings, type SectionType, type StorefrontItem, type StorefrontPayload } from './storefront.js';

export interface CatalogEntry {
  id: string;
  slug: string;
  category: string;
  /** On sale and in stock right now. */
  available: boolean;
}

export interface LegacyLook {
  id: string;
  title: string;
  image: string;
  aspect: number;
  pieces: { slug: string; x: number; y: number }[];
}

/**
 * The homepage as it was before the CMS, expressed as CMS data: the same sections, copy, rail picks (by
 * category, in catalogue order) and looks. Used by the backfill, and by the storefront when the CMS can't
 * be reached. Unavailable products are kept; the storefront hides them until they are back.
 */
export function defaultHomepage(catalog: CatalogEntry[], looks: LegacyLook[], bundlePercent: number): StorefrontPayload {
  const inCategories = (categories: string[]) => categories.flatMap((c) => catalog.filter((p) => p.category === c));
  const available = (list: CatalogEntry[]) => list.filter((p) => p.available);

  const apparel = inCategories(['Clothing']);
  const hero = available(apparel).length >= 3 ? apparel : [...apparel, ...inCategories(['Accessories'])];
  const carry = inCategories(['Bags', 'Accessories']);
  const shoesAndWatches = inCategories(['Shoes', 'Watches']);
  const orbit = available(shoesAndWatches).length >= 5 ? shoesAndWatches : [...shoesAndWatches, ...inCategories(['Electronics'])];

  // Trousers hang from a clip bar, other clothes from a hanger, everything else from a ring hook.
  const railHook = (p: CatalogEntry): HookType =>
    p.category !== 'Clothing' ? 'RING' : /trouser|pant|jean|chino|short/i.test(p.slug) ? 'CLIP' : 'HANGER';
  const items = (list: CatalogEntry[], hook: (p: CatalogEntry) => HookType): StorefrontItem[] =>
    list.map((p) => ({
      productId: p.id,
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      rotationDeg: 0,
      hookType: hook(p),
      tagAngleDeg: null,
      showPriceTag: true,
      restViewRole: 'SIDE',
      hoverViewRole: 'FRONT',
    }));

  const section = (slug: string, type: SectionType, settings: SectionSettings = {}) => ({
    id: slug,
    slug,
    type,
    isActive: true,
    startsAt: null,
    endsAt: null,
    settings: { ...SECTION_DEFAULTS[type], ...settings },
    items: [] as StorefrontItem[],
    looks: [] as StorefrontPayload['sections'][number]['looks'],
  });

  const bySlug = new Map(catalog.map((p) => [p.slug, p]));
  return {
    chrome: DEFAULT_CHROME,
    sections: [
      { ...section('rail', 'CURVED_HERO_RAIL'), items: items(hero, () => 'HANGER') },
      {
        ...section('runway', 'RUNWAY_LOOKS'),
        looks: looks.map((look) => ({
          id: look.id,
          title: look.title,
          imageUrl: look.image,
          imageAspect: look.aspect,
          isActive: true,
          discountType: 'PERCENT' as const,
          discountValue: bundlePercent,
          pins: look.pieces.flatMap((piece) => {
            const product = bySlug.get(piece.slug);
            return product ? [{ productId: product.id, xPct: piece.x, yPct: piece.y }] : [];
          }),
        })),
      },
      { ...section('apparel', 'STRAIGHT_RAIL'), items: items(apparel, railHook) },
      {
        ...section('carry', 'STRAIGHT_RAIL', {
          eyebrow: 'Bags',
          eyebrowMuted: 'Hang on the rail',
          body: 'Canvas, leather and titanium, made to be carried every day.',
          ctaHref: '/shop?category=Bags',
          variant: 'bags',
          tone: 'mist',
          itemCount: 9,
        }),
        items: items(carry, railHook),
      },
      { ...section('orbit', 'ORBIT'), items: items(orbit, () => 'NONE') },
      section('edit', 'PRODUCTS_GRID'),
    ],
  };
}
