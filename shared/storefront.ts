/*
 * Storefront CMS shapes shared by the API, the storefront and the admin Studio.
 * Every default below equals what the homepage hard-coded before the CMS, so an empty or
 * missing setting renders exactly as before.
 */

/** Sent by the Storefront Studio to its preview frame after every saved change. */
export const PREVIEW_RELOAD_MESSAGE = 'aura:storefront-reload';
/** Sent by the Studio after a product photo changes: the preview reloads its products. */
export const PREVIEW_PRODUCTS_MESSAGE = 'aura:products-reload';
/** Sent by the preview to the Studio when a product is clicked: { productId, sectionSlug }. */
export const PREVIEW_PICK_MESSAGE = 'aura:studio-pick';

export const SECTION_TYPES = ['CURVED_HERO_RAIL', 'RUNWAY_LOOKS', 'STRAIGHT_RAIL', 'ORBIT', 'PRODUCTS_GRID'] as const;
export type SectionType = (typeof SECTION_TYPES)[number];
export type ViewRole = 'FRONT' | 'SIDE' | 'BACK';
export type HookType = 'HANGER' | 'CLIP' | 'RING' | 'NONE';
export type BundleDiscountType = 'PERCENT' | 'FIXED';

export const SECTION_LABELS: Record<SectionType, string> = {
  CURVED_HERO_RAIL: 'Curved hero rail',
  RUNWAY_LOOKS: 'Try the Look',
  STRAIGHT_RAIL: 'Straight rail',
  ORBIT: 'Orbit',
  PRODUCTS_GRID: 'Products grid',
};

/** Global chrome: the announcement bar, the header links and the showcase cursor. */
export interface StoreChrome {
  announcement: {
    enabled: boolean;
    text: string;
    code: string;
    secondary: string;
    linkLabel: string;
    linkHref: string;
  };
  navLinks: { label: string; href: string }[];
  /** Cursor over the orbit's wheel: the small ring, or the browser's own. */
  cursor: 'ring' | 'default';
}

export const DEFAULT_CHROME: StoreChrome = {
  announcement: {
    enabled: true,
    text: '20% off your first order with',
    code: 'AURA20',
    secondary: 'Free express shipping over ৳5,000.',
    linkLabel: 'Shop now',
    linkHref: '/shop',
  },
  navLinks: [
    { label: 'Home', href: '/' },
    { label: 'Runway', href: '/#runway' },
    { label: 'Hand Rail', href: '/#apparel' },
    { label: 'Aura Orbit', href: '/#orbit' },
    { label: 'Products', href: '/shop' },
  ],
  cursor: 'ring',
};

export type SettingValue = string | number | boolean;
export type SectionSettings = Record<string, SettingValue>;

export interface SettingField {
  key: string;
  label: string;
  group: 'Copy' | 'Motion' | 'Behaviour' | 'Mobile';
  kind: 'text' | 'number' | 'toggle' | 'select';
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
}

const text = (key: string, label: string): SettingField => ({ key, label, group: 'Copy', kind: 'text' });
const num = (key: string, label: string, group: SettingField['group'], min: number, max: number, step: number): SettingField => ({
  key, label, group, kind: 'number', min, max, step,
});
const select = (key: string, label: string, options: string[]): SettingField => ({ key, label, group: 'Behaviour', kind: 'select', options });
const hideOnMobile: SettingField = { key: 'mobileHidden', label: 'Hide on phones', group: 'Mobile', kind: 'toggle' };

/** What can be set on each section type. Drives defaults, server validation and the Studio form. */
export const SECTION_FIELDS: Record<SectionType, SettingField[]> = {
  CURVED_HERO_RAIL: [
    text('eyebrow', 'Label'),
    text('eyebrowMuted', 'Label (grey part)'),
    text('body', 'Headline'),
    text('ctaLabel', 'Button text'),
    text('ctaHref', 'Button link'),
    select('hoverPreset', 'On hover', ['turn', 'none']),
    select('clickBehavior', 'On click', ['stage', 'product_page', 'none']),
    num('curveIntensity', 'Curve depth (px)', 'Motion', 0, 80, 1),
    num('turnDeg', 'Turn angle (deg)', 'Motion', 0, 90, 1),
    num('hoverScale', 'Grow on hover', 'Motion', 0, 1, 0.05),
    num('followSpeed', 'Follow speed', 'Motion', 0.04, 0.5, 0.01),
    hideOnMobile,
    num('mobileCurveIntensity', 'Curve depth on phones (px)', 'Mobile', 0, 60, 1),
  ],
  RUNWAY_LOOKS: [
    select('clickBehavior', 'Pin click', ['product_page', 'none']),
    num('autoplayMs', 'Time per look (ms)', 'Motion', 2000, 15000, 100),
    num('zoomScale', 'Zoom when opened', 'Motion', 1, 2, 0.01),
    num('pinDelayMs', 'Pins appear after (ms)', 'Motion', 0, 2000, 10),
    hideOnMobile,
  ],
  STRAIGHT_RAIL: [
    text('eyebrow', 'Label'),
    text('eyebrowMuted', 'Label (grey part)'),
    text('body', 'Tagline'),
    text('ctaLabel', 'Button text'),
    text('ctaHref', 'Button link'),
    select('variant', 'Rail style', ['apparel', 'bags']),
    select('tone', 'Background', ['white', 'mist']),
    select('hoverPreset', 'On hover', ['turn', 'none']),
    select('clickBehavior', 'On click', ['stage', 'product_page', 'none']),
    num('itemCount', 'Pieces on a wide screen', 'Motion', 3, 16, 1),
    num('pushSpeed', 'Part speed', 'Motion', 2, 16, 0.1),
    hideOnMobile,
  ],
  ORBIT: [
    select('clickBehavior', 'On click', ['stage', 'product_page', 'none']),
    num('orbitRadius', 'Orbit radius (px)', 'Motion', 250, 700, 1),
    num('stepDeg', 'Spacing (deg)', 'Motion', 10, 40, 0.5),
    hideOnMobile,
    num('mobileOrbitRadius', 'Orbit radius on phones (x width)', 'Mobile', 0.6, 1.4, 0.01),
  ],
  PRODUCTS_GRID: [
    text('eyebrow', 'Label'),
    text('ctaLabel', 'Button text'),
    text('ctaHref', 'Button link'),
    hideOnMobile,
  ],
};

export const SECTION_DEFAULTS: Record<SectionType, SectionSettings> = {
  CURVED_HERO_RAIL: {
    eyebrow: 'New Collection',
    eyebrowMuted: 'Premium Essentials',
    body: 'Crafted in heavyweight fabrics. Cut to move. Made to last.',
    ctaLabel: 'Shop the Collection',
    ctaHref: '/shop?category=Clothing',
    hoverPreset: 'turn',
    clickBehavior: 'stage',
    curveIntensity: 26,
    turnDeg: 66,
    hoverScale: 0.3,
    followSpeed: 0.16,
    mobileHidden: false,
    mobileCurveIntensity: 16,
  },
  RUNWAY_LOOKS: {
    clickBehavior: 'product_page',
    autoplayMs: 5000,
    zoomScale: 1.38,
    pinDelayMs: 560,
    mobileHidden: false,
  },
  STRAIGHT_RAIL: {
    eyebrow: 'Apparel',
    eyebrowMuted: 'New collection',
    body: 'Heavyweight cotton and wool. Cut oversized. Made to last.',
    ctaLabel: 'Shop the Collection',
    ctaHref: '/shop?category=Clothing',
    variant: 'apparel',
    tone: 'white',
    hoverPreset: 'turn',
    clickBehavior: 'stage',
    itemCount: 10,
    pushSpeed: 6.8,
    mobileHidden: false,
  },
  ORBIT: {
    clickBehavior: 'stage',
    orbitRadius: 441,
    stepDeg: 21.5,
    mobileHidden: false,
    mobileOrbitRadius: 0.95,
  },
  PRODUCTS_GRID: {
    eyebrow: 'The edit',
    ctaLabel: 'Shop everything',
    ctaHref: '/shop',
    mobileHidden: false,
  },
};

/** Defaults overlaid with saved values, so older rows pick up settings added later. */
export const withDefaults = (type: SectionType, saved: unknown): SectionSettings => ({
  ...SECTION_DEFAULTS[type],
  ...(saved && typeof saved === 'object' ? (saved as SectionSettings) : {}),
});

/** Checks settings for a section type. Returns the cleaned settings, or the first problem found. */
export function checkSectionSettings(type: SectionType, input: unknown): { settings: SectionSettings } | { error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Settings must be an object' };
  const fields = SECTION_FIELDS[type];
  const out: SectionSettings = { ...SECTION_DEFAULTS[type] };
  for (const [key, value] of Object.entries(input)) {
    const field = fields.find((f) => f.key === key);
    if (!field) return { error: `Unknown setting "${key}" for ${SECTION_LABELS[type]}` };
    if (field.kind === 'toggle' && typeof value !== 'boolean') return { error: `${field.label} must be on or off` };
    if (field.kind === 'text' && (typeof value !== 'string' || value.length > 200)) return { error: `${field.label} must be text up to 200 characters` };
    if (field.kind === 'select' && !field.options!.includes(value as string)) return { error: `${field.label} must be one of ${field.options!.join(', ')}` };
    if (field.kind === 'number' && (typeof value !== 'number' || !Number.isFinite(value) || value < field.min! || value > field.max!)) {
      return { error: `${field.label} must be a number from ${field.min} to ${field.max}` };
    }
    if (field.key === 'ctaHref' && !isSafeHref(value as string)) return { error: 'Links must start with / or https://' };
    out[key] = value as SettingValue;
  }
  return { settings: out };
}

/** Site links only, or https: no javascript: or protocol-relative URLs. */
export const isSafeHref = (href: string): boolean => (href.startsWith('/') && !href.startsWith('//')) || href.startsWith('https://');

/* ---------- Published payload, as served by GET /api/storefront ---------- */

export interface StorefrontItem {
  productId: string;
  scale: number;
  offsetX: number;
  offsetY: number;
  rotationDeg: number;
  hookType: HookType;
  tagAngleDeg: number | null;
  showPriceTag: boolean;
  restViewRole: ViewRole;
  hoverViewRole: ViewRole;
}

export interface StorefrontPin {
  productId: string;
  xPct: number;
  yPct: number;
}

export interface StorefrontLook {
  id: string;
  title: string;
  imageUrl: string;
  imageAspect: number;
  isActive: boolean;
  discountType: BundleDiscountType;
  discountValue: number;
  pins: StorefrontPin[];
}

export interface StorefrontSection {
  id: string;
  slug: string;
  type: SectionType;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  settings: SectionSettings;
  items: StorefrontItem[];
  looks: StorefrontLook[];
}

export interface StorefrontPayload {
  chrome: StoreChrome;
  sections: StorefrontSection[];
}

/** Whether a section shows at `now`: switched on and inside its schedule. */
export const isSectionLive = (s: Pick<StorefrontSection, 'isActive' | 'startsAt' | 'endsAt'>, now = new Date()): boolean =>
  s.isActive && (!s.startsAt || new Date(s.startsAt) <= now) && (!s.endsAt || new Date(s.endsAt) > now);
