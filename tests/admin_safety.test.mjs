import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/aurastore_test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-with-at-least-32-characters';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-with-at-least-32-characters';

const { requireRole } = await import('../server-dist/server/src/middleware/auth.js');
const { verifyImageMagicBytes } = await import('../server-dist/server/src/routes/admin.js');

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

test('Admin RBAC: Super Admin route rejects ADMIN and MANAGER with 403', () => {
  const superAdminOnly = requireRole('SUPER_ADMIN');

  // Test with MANAGER
  const { res: resMgr, state: stateMgr } = createMockResponse();
  let nextMgr = false;
  superAdminOnly({ admin: { role: 'MANAGER', sub: 'm-1' } }, resMgr, () => {
    nextMgr = true;
  });
  assert.equal(nextMgr, false);
  assert.equal(stateMgr.status, 403);

  // Test with ADMIN
  const { res: resAdmin, state: stateAdmin } = createMockResponse();
  let nextAdmin = false;
  superAdminOnly({ admin: { role: 'ADMIN', sub: 'a-1' } }, resAdmin, () => {
    nextAdmin = true;
  });
  assert.equal(nextAdmin, false);
  assert.equal(stateAdmin.status, 403);
});

test('Admin RBAC: Super Admin route permits SUPER_ADMIN', () => {
  const superAdminOnly = requireRole('SUPER_ADMIN');
  const { res } = createMockResponse();
  let next = false;
  superAdminOnly({ admin: { role: 'SUPER_ADMIN', sub: 'sa-1' } }, res, () => {
    next = true;
  });
  assert.equal(next, true);
});

test('Upload security: verifyImageMagicBytes correctly validates JPEG, PNG, WEBP and rejects fake files', () => {
  const tempDir = path.resolve('scratch');
  fs.mkdirSync(tempDir, { recursive: true });

  // Valid JPEG header: FF D8 FF
  const jpegPath = path.join(tempDir, 'test.jpg');
  fs.writeFileSync(jpegPath, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]));
  assert.equal(verifyImageMagicBytes(jpegPath), true);
  fs.unlinkSync(jpegPath);

  // Valid PNG header: 89 50 4E 47
  const pngPath = path.join(tempDir, 'test.png');
  fs.writeFileSync(pngPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]));
  assert.equal(verifyImageMagicBytes(pngPath), true);
  fs.unlinkSync(pngPath);

  // Valid WEBP header: RIFF....WEBP
  const webpPath = path.join(tempDir, 'test.webp');
  fs.writeFileSync(webpPath, Buffer.from([0x52, 0x49, 0x46, 0x46, 0x20, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]));
  assert.equal(verifyImageMagicBytes(webpPath), true);
  fs.unlinkSync(webpPath);

  // Malicious/executable header (e.g. MZ or shell script) disguised with .jpg extension
  const fakeJpgPath = path.join(tempDir, 'fake.jpg');
  fs.writeFileSync(fakeJpgPath, Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00'));
  assert.equal(verifyImageMagicBytes(fakeJpgPath), false);
  fs.unlinkSync(fakeJpgPath);

  // Fake SVG/HTML disguised with .png
  const fakePngPath = path.join(tempDir, 'fake.png');
  fs.writeFileSync(fakePngPath, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">'));
  assert.equal(verifyImageMagicBytes(fakePngPath), false);
  fs.unlinkSync(fakePngPath);
});

test('Admin API Contract: deleteOrder and deleteCustomer exist in admin service definition', async () => {
  const apiFile = fs.readFileSync(path.resolve('src/services/api.ts'), 'utf8');
  assert.match(apiFile, /deleteOrder:\s*\(id:\s*string\)\s*=>/);
  assert.match(apiFile, /deleteCustomer:\s*\(id:\s*string\)\s*=>/);
});

test('Admin Routes Contract: DELETE /orders/:id and DELETE /customers/:id are registered', async () => {
  const adminRoutesFile = fs.readFileSync(path.resolve('server/src/routes/admin.ts'), 'utf8');
  assert.match(adminRoutesFile, /adminRouter\.delete\('\/orders\/:id'/);
  assert.match(adminRoutesFile, /adminRouter\.delete\('\/customers\/:id'/);
});

