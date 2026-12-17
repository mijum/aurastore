import { useCallback, useEffect, useRef, useState, type RefCallback } from 'react';
import { Product } from '../../types';
import { BACK_VIEWS, CUTOUT_ASPECT, CUTOUT_SLUGS, SIDE_VIEWS } from './cutouts';
import type { StorefrontItem } from '../../../shared/storefront';

/** Price the customer actually pays. */
export const priceOf = (product: Product): number => product.discountPrice ?? product.price;

/**
 * An image counts as a transparent "cutout" when it is a PNG/WebP file or is tagged `?cutout=1`.
 * Cutouts float freely on rails and in the orbit; ordinary photos are shown in soft shaped frames.
 * Upload a transparent PNG as one of a product's images in the admin to switch it to the cutout look.
 */
export const isCutoutUrl = (url: string): boolean =>
  /\.(png|webp)(\?|#|$)/i.test(url) || /[?&]cutout=1\b/.test(url);

/**
 * Studio cutout for a product: its saved front view, else a generated one in /public/showcase, else a cutout
 * among its own images.
 */
export const cutoutOf = (product: Product): string | undefined =>
  product.views?.FRONT?.url ??
  (CUTOUT_SLUGS.has(product.slug) ? `/showcase/${product.slug}.webp` : product.images.find(isCutoutUrl));

/** The photos a rail or the product stage can show for one product. */
export interface ProductViews {
  front: string;
  /** Real side-profile photo; without one the front is shown turned away. */
  side?: string;
  /** Real back photo; without one the front is shown mirrored. */
  back?: string;
  /** Width / height of the front image (and of the side image when there is one). */
  aspect: number;
  sideAspect: number;
  /** Transparent studio cutout (floats freely) rather than an ordinary photo (shown in a frame). */
  cutout: boolean;
}

export const viewsOf = (product: Product, fallbackAspect = 0.78): ProductViews => {
  // Views saved in the Media Studio come first; the bundled showcase images are the fallback.
  const saved = product.views ?? {};
  const cutout = cutoutOf(product);
  const front = cutout ?? sized(product.images[0], 700);
  const aspect = saved.FRONT?.aspect ?? CUTOUT_ASPECT[product.slug] ?? fallbackAspect;
  const side = saved.SIDE?.url ?? (SIDE_VIEWS.has(product.slug) ? `/showcase/side/${product.slug}.webp` : undefined);
  const back = saved.BACK?.url ?? (BACK_VIEWS.has(product.slug) ? `/showcase/back/${product.slug}.webp` : undefined);
  return {
    front,
    side,
    back,
    aspect,
    sideAspect: saved.SIDE?.aspect ?? CUTOUT_ASPECT[`${product.slug}:side`] ?? aspect,
    cutout: Boolean(cutout),
  };
};

/** One product on a rail or in the orbit, with its calibration from the Storefront Studio. */
export interface ShelfPiece {
  product: Product;
  item: StorefrontItem;
}

/** The Studio's per-item nudge (offset, rotation, scale) as a CSS transform; none when nothing was changed. */
export const itemTransform = ({ scale, offsetX, offsetY, rotationDeg }: StorefrontItem): string | undefined =>
  scale === 1 && offsetX === 0 && offsetY === 0 && rotationDeg === 0
    ? undefined
    : `translate(${offsetX}px, ${offsetY}px) rotate(${rotationDeg}deg) scale(${scale})`;

/** Fit an image of the given aspect inside a box, returning its rendered size. */
export const fitBox = (aspect: number, maxW: number, maxH: number): { w: number; h: number } => {
  const w = Math.min(maxW, maxH * aspect);
  return { w, h: w / aspect };
};

/** Trousers hang from a straight clip bar; everything else on a shaped hanger. */
export const hangsOnBar = (product: Product): boolean => /trouser|pant|jean|chino|short/i.test(product.slug);

/** Ask Unsplash for a size close to what is rendered; leave other hosts untouched. */
export const sized = (url: string | undefined, width: number): string => {
  if (!url) return '';
  if (!url.includes('images.unsplash.com')) return url;
  return /[?&]w=\d+/.test(url) ? url.replace(/([?&])w=\d+/, `$1w=${width}`) : `${url}${url.includes('?') ? '&' : '?'}w=${width}`;
};

/** Repeat a list until it has `count` entries (rails look best full). */
export const fillTo = <T,>(list: T[], count: number): T[] => {
  if (list.length === 0) return [];
  return Array.from({ length: count }, (_, i) => list[i % list.length]);
};

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const pad2 = (n: number) => String(n).padStart(2, '0');

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Width of an element, kept current with a ResizeObserver. */
export function useElementWidth<T extends HTMLElement>(): [RefCallback<T>, number] {
  const [width, setWidth] = useState(0);
  const node = useRef<T | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const watch = useCallback((el: T) => {
    observer.current?.disconnect();
    setWidth(el.getBoundingClientRect().width);
    observer.current = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.current.observe(el);
  }, []);
  const ref = useCallback(
    (el: T | null) => {
      node.current = el;
      if (el) watch(el);
      else {
        observer.current?.disconnect();
        observer.current = null;
      }
    },
    [watch],
  );
  useEffect(() => {
    // React's StrictMode runs this cleanup once on mount without detaching the ref, so watch again here.
    if (node.current && !observer.current) watch(node.current);
    return () => {
      observer.current?.disconnect();
      observer.current = null;
    };
  }, [watch]);
  return [ref, width];
}

/** Eases a number toward `target` every animation frame (exponential approach). */
export function useEased(target: number, rate = 0.14): number {
  const [value, setValue] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    if (prefersReducedMotion()) {
      current.current = target;
      setValue(target);
      return;
    }
    let frame = 0;
    const step = () => {
      const diff = target - current.current;
      if (Math.abs(diff) < 0.0015) {
        current.current = target;
        setValue(target);
        return;
      }
      current.current += diff * rate;
      setValue(current.current);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, rate]);
  return value;
}

export interface LookPiece {
  slug: string;
  /** Pin position over the cut-out, in % of its width / height. */
  x: number;
  y: number;
}

export interface Look {
  id: string;
  title: string;
  /** Full-length model, cut out of the backdrop (scripts/cut-look-models.py), cropped head to toe. */
  image: string;
  /** Width / height of that image. */
  aspect: number;
  pieces: LookPiece[];
}

const look = (id: string, title: string, aspect: number, pieces: LookPiece[]): Look => ({
  id,
  title,
  image: `/showcase/looks/${id}.webp`,
  aspect,
  pieces,
});

/**
 * Lookbook for "Try the Look": six models styled head to toe in catalogue pieces. Pieces are matched to
 * the catalogue by slug, so live prices and stock are used; pins are numbered top to bottom.
 */
export const LOOKS: Look[] = [
  look('weekend-layers', 'Weekend Layers', 0.3407, [
    { slug: 'cashmere-ribbed-beanie', x: 49, y: 6 },
    { slug: 'oversized-heavyweight-hoodie', x: 52, y: 30 },
    { slug: 'relaxed-cargo-trousers', x: 33, y: 64 },
  ]),
  look('camel-studio', 'Camel Studio', 0.3693, [
    { slug: 'classic-wool-trench-coat', x: 27, y: 31 },
    { slug: 'heritage-leather-messenger-bag', x: 70, y: 47 },
    { slug: 'leather-chelsea-boots', x: 19, y: 93 },
  ]),
  look('linen-hours', 'Linen Hours', 0.3086, [
    { slug: 'minimalist-linen-shirt', x: 36, y: 28 },
    { slug: 'italian-full-grain-leather-belt', x: 48, y: 45 },
    { slug: 'aero-air-athletic-shoes', x: 28, y: 94 },
  ]),
  look('city-commute', 'City Commute', 0.3686, [
    { slug: 'tailored-oxford-cotton-shirt', x: 38, y: 28 },
    { slug: 'water-resistant-commuter-backpack', x: 21, y: 70 },
    { slug: 'urban-street-high-tops', x: 79, y: 93 },
  ]),
  look('sun-run', 'Sun Run', 0.2843, [
    { slug: 'polarized-aviator-sunglasses', x: 58, y: 8.5 },
    { slug: 'relaxed-cargo-trousers', x: 35, y: 62 },
    { slug: 'stealth-runner-sneakers', x: 70, y: 94 },
  ]),
  look('the-weekender', 'The Weekender', 0.4071, [
    { slug: 'chronograph-minimalist-watch', x: 9, y: 51 },
    { slug: 'canvas-weekend-duffle-bag', x: 74, y: 72 },
    { slug: 'leather-chelsea-boots', x: 19, y: 94 },
  ]),
];

export const BUNDLE_DISCOUNT = 0.1;
