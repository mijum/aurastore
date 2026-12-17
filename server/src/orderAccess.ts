import type { CustomerClaims } from './types.js';

/*
 * Which orders a signed-in customer may see: only those placed while signed in to that account.
 *
 * Matching on email is not enough. Sign-up does not prove the address belongs to the person, so
 * anyone could register with a guest's email and read that guest's orders (name, phone, address).
 * Guests look an order up with its number and email instead (POST /api/orders/track).
 */

type Viewer = Pick<CustomerClaims, 'sub'>;

/** Prisma `where` for the signed-in customer's order history. */
export const accountOrdersWhere = (customer: Viewer) => ({ accountId: customer.sub });

/** Whether the signed-in customer placed this order from their account. */
export const isAccountOrder = (order: { accountId: string | null }, customer?: Viewer): boolean =>
  Boolean(customer && order.accountId && order.accountId === customer.sub);
