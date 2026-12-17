import assert from 'node:assert/strict';
import test from 'node:test';

const { adminPasswordProblem, MIN_ADMIN_PASSWORD_LENGTH } = await import('../server-dist/server/src/adminBootstrap.js');

test('Admin bootstrap: no admin is created without ADMIN_PASSWORD', () => {
  assert.match(adminPasswordProblem(undefined), /not set/);
  assert.match(adminPasswordProblem(''), /not set/);
});

test('Admin bootstrap: the old default password is refused', () => {
  assert.match(adminPasswordProblem('Tawhid'), /at least 12/);
});

test('Admin bootstrap: short passwords are refused, 12+ characters accepted', () => {
  assert.equal(MIN_ADMIN_PASSWORD_LENGTH, 12);
  assert.notEqual(adminPasswordProblem('a'.repeat(11)), null);
  assert.equal(adminPasswordProblem('a'.repeat(12)), null);
});

test('Config: ADMIN_PASSWORD has no built-in default', async () => {
  process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/aurastore_test';
  process.env.JWT_ACCESS_SECRET = 'test-access-secret-with-at-least-32-characters';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-with-at-least-32-characters';
  delete process.env.ADMIN_PASSWORD;
  const { env } = await import('../server-dist/server/src/config.js');
  assert.equal(env.ADMIN_PASSWORD, undefined);
});
