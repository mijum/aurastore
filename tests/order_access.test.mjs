import assert from 'node:assert/strict';
import test from 'node:test';

const { accountOrdersWhere, isAccountOrder } = await import('../server-dist/server/src/orderAccess.js');

const me = { sub: 'cust-me', email: 'guest@example.com' };

test('Order history: selects only orders placed from the signed-in account', () => {
  assert.deepEqual(accountOrdersWhere(me), { accountId: 'cust-me' });
});

test('Order history: no email matching, so registering with a guest email reveals nothing', () => {
  const where = JSON.stringify(accountOrdersWhere(me));
  assert.ok(!where.includes('guest@example.com'), 'history filter must not match on email');
  assert.ok(!where.includes('customerEmail') && !where.includes('accountEmail'));
});

test('Order details: the account that placed the order can open it', () => {
  assert.equal(isAccountOrder({ accountId: 'cust-me' }, me), true);
});

test('Order details: a guest order with the same email is not visible to a new account', () => {
  // As stored for a guest checkout. Signing up with that email reuses the same customer record.
  const guestOrder = { accountId: null, customerId: 'cust-me', customerEmail: 'guest@example.com', accountEmail: null };
  assert.equal(isAccountOrder(guestOrder, me), false);
});

test("Order details: another account's order is refused", () => {
  assert.equal(isAccountOrder({ accountId: 'cust-other' }, me), false);
});

test('Order details: refused without a signed-in customer', () => {
  assert.equal(isAccountOrder({ accountId: 'cust-me' }, undefined), false);
});
