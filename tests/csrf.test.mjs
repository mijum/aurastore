import assert from 'node:assert/strict';
import test from 'node:test';

process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/aurastore_test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-with-at-least-32-characters';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-with-at-least-32-characters';

const { csrfProtection, generateCsrfToken } = await import('../server-dist/server/src/middleware/csrf.js');

const createMockResponse = () => {
  const cookies = {};
  const state = { cookies };
  const res = {
    cookie(name, value, options) {
      cookies[name] = { value, options };
      return res;
    },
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

test('CSRF: safe methods (GET) pass through and issue token cookie if absent', () => {
  const { res, state } = createMockResponse();
  let nextCalled = false;
  const req = {
    method: 'GET',
    path: '/api/products',
    cookies: {},
    headers: {},
  };

  csrfProtection(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.ok(state.cookies['aura_csrf_token']);
  assert.ok(state.cookies['aura_csrf_token'].value.length > 20);
});

test('CSRF: mutating request with auth cookie but missing x-csrf-token is rejected with 403', () => {
  const { res, state } = createMockResponse();
  let nextCalled = false;
  const req = {
    method: 'POST',
    path: '/api/admin/products',
    cookies: {
      aura_admin_access: 'some-access-token',
      aura_csrf_token: 'secret-csrf-token-value',
    },
    headers: {},
  };

  csrfProtection(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(state.status, 403);
  assert.match(state.body.message, /CSRF token/i);
});

test('CSRF: mutating request with mismatched x-csrf-token is rejected with 403', () => {
  const { res, state } = createMockResponse();
  let nextCalled = false;
  const req = {
    method: 'POST',
    path: '/api/admin/products',
    cookies: {
      aura_admin_access: 'some-access-token',
      aura_csrf_token: 'correct-token',
    },
    headers: {
      'x-csrf-token': 'attacker-forged-token',
    },
  };

  csrfProtection(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(state.status, 403);
});

test('CSRF: mutating request with matching x-csrf-token passes to next handler', () => {
  const token = generateCsrfToken();
  const { res } = createMockResponse();
  let nextCalled = false;
  const req = {
    method: 'POST',
    path: '/api/orders',
    cookies: {
      aura_csrf_token: token,
    },
    headers: {
      'x-csrf-token': token,
    },
  };

  csrfProtection(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
});

test('CSRF: customer auth mutations require matching CSRF token', () => {
  const { res, state } = createMockResponse();
  let nextCalled = false;
  const req = {
    method: 'POST',
    path: '/api/auth/login',
    cookies: {
      aura_csrf_token: 'valid-cookie-token',
    },
    headers: {
      'x-csrf-token': 'wrong-header-token',
    },
  };

  csrfProtection(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(state.status, 403);
});

test('CSRF: guest order mutation with valid x-csrf-token header passes without ambient cookies', () => {
  const { res } = createMockResponse();
  let nextCalled = false;
  const req = {
    method: 'POST',
    path: '/api/orders',
    cookies: {},
    headers: {
      'x-csrf-token': 'frontend-spa-obtained-token',
    },
  };

  csrfProtection(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
});

test('CSRF: guest order mutation without any token is rejected with 403', () => {
  const { res, state } = createMockResponse();
  let nextCalled = false;
  const req = {
    method: 'POST',
    path: '/api/orders',
    cookies: {},
    headers: {},
  };

  csrfProtection(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(state.status, 403);
});

test('CSRF: mutating request with Bearer authorization token passes without CSRF cookie', () => {
  const { res } = createMockResponse();
  let nextCalled = false;
  const req = {
    method: 'POST',
    path: '/api/admin/products',
    cookies: {},
    headers: {
      authorization: 'Bearer admin-jwt-token',
    },
  };

  csrfProtection(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
});

