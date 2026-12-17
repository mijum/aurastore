import type { BundleDiscountType } from './storefront.js';

export interface BundleRule {
  productIds: string[];
  discountType: BundleDiscountType;
  discountValue: number;
}

export interface BundleLine {
  productId: string;
  quantity: number;
  unitPrice: number;
}

/**
 * The look bundle in a cart: how many complete sets of the look it holds, what those sets cost at full
 * price (`base`), and the discount on them. A PERCENT rule takes that share off each set; a FIXED rule
 * takes that amount off each set, never more than the set costs.
 */
export function lookBundleDiscount(rule: BundleRule, lines: BundleLine[]): { sets: number; base: number; discount: number } {
  const ids = [...new Set(rule.productIds)];
  if (ids.length < 2) return { sets: 0, base: 0, discount: 0 };

  const quantity = new Map<string, number>();
  const price = new Map<string, number>();
  for (const line of lines) {
    quantity.set(line.productId, (quantity.get(line.productId) ?? 0) + line.quantity);
    price.set(line.productId, line.unitPrice);
  }
  const sets = Math.min(...ids.map((id) => quantity.get(id) ?? 0));
  if (sets <= 0) return { sets: 0, base: 0, discount: 0 };

  const base = sets * ids.reduce((sum, id) => sum + (price.get(id) ?? 0), 0);
  const raw = rule.discountType === 'PERCENT' ? (base * rule.discountValue) / 100 : rule.discountValue * sets;
  return { sets, base, discount: Math.max(0, Math.min(base, Math.round(raw))) };
}
