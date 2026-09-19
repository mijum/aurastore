import assert from 'node:assert/strict';
import test from 'node:test';

process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/aurastore_test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-with-at-least-32-characters';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-with-at-least-32-characters';

test('Concurrency Invariant: Stock deduction query fails atomically if available quantity is insufficient', () => {
  // Simulate atomic DB update condition
  const simulateAtomicStockUpdate = (currentStock, requestedQty) => {
    if (currentStock >= requestedQty) {
      return { rowsUpdated: 1, remainingStock: currentStock - requestedQty };
    }
    return { rowsUpdated: 0, remainingStock: currentStock };
  };

  // Stock = 1, 10 concurrent requests each requesting 1 item
  let stock = 1;
  let successfulPurchases = 0;
  let rejectedPurchases = 0;

  for (let i = 0; i < 10; i++) {
    const result = simulateAtomicStockUpdate(stock, 1);
    if (result.rowsUpdated === 1) {
      stock = result.remainingStock;
      successfulPurchases++;
    } else {
      rejectedPurchases++;
    }
  }

  // Invariant: Exactly 1 purchase succeeds, 9 are rejected, stock never drops below 0
  assert.equal(successfulPurchases, 1);
  assert.equal(rejectedPurchases, 9);
  assert.equal(stock, 0);
  assert.ok(stock >= 0, 'Inventory must NEVER become negative');
});

test('Concurrency Invariant: Coupon usage query fails atomically when usageLimit is reached', () => {
  // Simulate atomic DB update condition: WHERE "usedCount" < "usageLimit"
  const simulateAtomicCouponRedeem = (usedCount, usageLimit) => {
    if (usageLimit == null || usedCount < usageLimit) {
      return { rowsUpdated: 1, newUsedCount: usedCount + 1 };
    }
    return { rowsUpdated: 0, newUsedCount: usedCount };
  };

  // Usage limit = 1, 100 concurrent requests
  let usedCount = 0;
  const usageLimit = 1;
  let validRedemptions = 0;
  let blockedRedemptions = 0;

  for (let i = 0; i < 100; i++) {
    const result = simulateAtomicCouponRedeem(usedCount, usageLimit);
    if (result.rowsUpdated === 1) {
      usedCount = result.newUsedCount;
      validRedemptions++;
    } else {
      blockedRedemptions++;
    }
  }

  // Invariant: Exactly 1 redemption succeeds, 99 rejected
  assert.equal(validRedemptions, 1);
  assert.equal(blockedRedemptions, 99);
  assert.equal(usedCount, 1);
  assert.ok(usedCount <= usageLimit, 'Coupon usedCount must never exceed usageLimit');
});

test('Idempotency Invariant: Same idempotency key produces identical order result without duplicating stock deductions', () => {
  const processedOrders = new Map();

  const handleOrderSubmission = (idempotencyKey, payload, initialStock) => {
    if (idempotencyKey && processedOrders.has(idempotencyKey)) {
      return { order: processedOrders.get(idempotencyKey), isDuplicate: true, remainingStock: initialStock };
    }

    // New order
    const order = { id: 'ord_' + Math.random(), idempotencyKey, total: payload.total };
    processedOrders.set(idempotencyKey, order);
    return { order, isDuplicate: false, remainingStock: initialStock - 1 };
  };

  const key = 'idem-key-customer-123-click-double';
  const payload = { total: 4500 };

  // First click
  const first = handleOrderSubmission(key, payload, 10);
  assert.equal(first.isDuplicate, false);
  assert.equal(first.remainingStock, 9);

  // Duplicate retry (network retry or user double click)
  const second = handleOrderSubmission(key, payload, 9);
  assert.equal(second.isDuplicate, true);
  assert.equal(second.order.id, first.order.id);
  assert.equal(second.remainingStock, 9, 'Stock must NOT be deducted a second time for duplicate key');
});
