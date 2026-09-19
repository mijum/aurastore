import assert from 'node:assert/strict';
import test from 'node:test';
import jwt from 'jsonwebtoken';

process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/aurastore_test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-with-at-least-32-characters';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-with-at-least-32-characters';

const { requireCustomer, optionalCustomer } = await import('../server-dist/server/src/middleware/auth.js');
const { createCustomerAccessToken, createCustomerRefreshToken, hashToken } = await import('../server-dist/server/src/utils.js');

const createMockResponse = () => {
  const state = {};
  const res = {
    status(code) {
      state.status = code;
      return res;
    },
    json(body) {
      state.body = body;
      return res;
    },
  };
  return { res, state };
};

test('requireCustomer: rejects request with no credentials with 401', () => {
  const { res, state } = createMockResponse();
  let nextCalled = false;
  requireCustomer({ cookies: {}, headers: {} }, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(state.status, 401);
  assert.equal(state.body.success, false);
});

test('requireCustomer: rejects admin token as customer session with 401', () => {
  const adminToken = jwt.sign(
    { sub: 'admin-1', email: 'admin@aurastore.com', role: 'ADMIN', type: 'access' },
    process.env.JWT_ACCESS_SECRET
  );
  const { res, state } = createMockResponse();
  let nextCalled = false;
  requireCustomer({ cookies: { aura_customer_access: adminToken }, headers: {} }, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(state.status, 401);
});

test('requireCustomer: accepts valid customer access token', () => {
  const customer = { id: 'cust-123', email: 'customer@example.com' };
  const token = createCustomerAccessToken(customer);
  const { res } = createMockResponse();
  let nextCalled = false;
  const req = { cookies: { aura_customer_access: token }, headers: {} };

  requireCustomer(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(req.customer.sub, 'cust-123');
  assert.equal(req.customer.email, 'customer@example.com');
  assert.equal(req.customer.type, 'customer_access');
});

test('optionalCustomer: populates req.customer when valid token is present', () => {
  const customer = { id: 'cust-456', email: 'guest-turned-user@example.com' };
  const token = createCustomerAccessToken(customer);
  const { res } = createMockResponse();
  let nextCalled = false;
  const req = { cookies: { aura_customer_access: token }, headers: {} };

  optionalCustomer(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(req.customer.sub, 'cust-456');
});

test('optionalCustomer: passes through without error when no credentials provided', () => {
  const { res } = createMockResponse();
  let nextCalled = false;
  const req = { cookies: {}, headers: {} };

  optionalCustomer(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(req.customer, undefined);
});

test('token hashing: produces deterministic SHA-256 hex digest', () => {
  const token = 'sample-refresh-token-xyz';
  const hash1 = hashToken(token);
  const hash2 = hashToken(token);
  assert.equal(hash1, hash2);
  assert.equal(hash1.length, 64);
  assert.notEqual(hash1, token);
});

test('createCustomerRefreshToken: signs with refresh secret and embeds sessionId', () => {
  const customer = { id: 'cust-789', email: 'token@test.com' };
  const refreshToken = createCustomerRefreshToken(customer, 'sess-abc-123');
  const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
  assert.equal(decoded.sub, 'cust-789');
  assert.equal(decoded.sessionId, 'sess-abc-123');
  assert.equal(decoded.type, 'customer_refresh');
});
