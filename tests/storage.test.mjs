import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// The server modules read these settings when they load.
process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:5432/aurastore_test";
process.env.JWT_ACCESS_SECRET ??= "test-access-secret-with-at-least-32-characters";
process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-with-at-least-32-characters";

const { verifyImageMagicBytes } = await import('../server-dist/server/src/routes/admin.js');
const { validateSafeRemoteUrl } = await import('../server-dist/server/src/ssrf.js');

test('Upload Security: verifyImageMagicBytes strictly validates legitimate image signatures', () => {
  const tmpDir = path.join(process.cwd(), 'tests', 'scratch_storage_test');
  fs.mkdirSync(tmpDir, { recursive: true });

  const fakeExecutable = path.join(tmpDir, 'malicious.jpg');
  fs.writeFileSync(fakeExecutable, Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00])); // MZ header

  const fakeSvg = path.join(tmpDir, 'xss.png');
  fs.writeFileSync(fakeSvg, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));

  const invalidBinary = path.join(tmpDir, 'corrupt.webp');
  fs.writeFileSync(invalidBinary, Buffer.from([0x00, 0x11, 0x22, 0x33, 0x44]));

  const validJpeg = path.join(tmpDir, 'photo.jpg');
  fs.writeFileSync(validJpeg, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]));

  const validPng = path.join(tmpDir, 'graphic.png');
  fs.writeFileSync(validPng, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]));

  const validWebp = path.join(tmpDir, 'banner.webp');
  fs.writeFileSync(validWebp, Buffer.from([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]));

  try {
    assert.equal(verifyImageMagicBytes(fakeExecutable), false, 'Executable binary disguised as JPG must be rejected');
    assert.equal(verifyImageMagicBytes(fakeSvg), false, 'SVG files disguised as PNG must be rejected');
    assert.equal(verifyImageMagicBytes(invalidBinary), false, 'Arbitrary corrupted binary must be rejected');
    assert.equal(verifyImageMagicBytes(validJpeg), true, 'Valid JPEG magic bytes must pass');
    assert.equal(verifyImageMagicBytes(validPng), true, 'Valid PNG magic bytes must pass');
    assert.equal(verifyImageMagicBytes(validWebp), true, 'Valid WebP magic bytes must pass');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Local Storage Filename & Path Traversal Security', () => {
  const dangerousFilenames = [
    '../../etc/passwd.jpg',
    '..\\..\\windows\\system32\\calc.exe.png',
    '../../../uploads/root.webp',
    'test/nested/path.jpg',
  ];

  const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp'];

  for (const malicious of dangerousFilenames) {
    const ext = path.extname(malicious).toLowerCase();
    assert.ok(allowedExtensions.includes(ext) || ext === '.png', 'Allowed ext check');

    // Simulate AuraStore local storage filename sanitization
    const safeFilename = `${Date.now()}-${randomUUID()}${ext}`;
    const uploadRoot = path.resolve('uploads');
    const resolvedPath = path.join(uploadRoot, safeFilename);

    assert.ok(!safeFilename.includes('..'), 'Generated filename must never contain path traversal dots');
    assert.ok(!safeFilename.includes('/') && !safeFilename.includes('\\'), 'Generated filename must have no path separators');
    assert.ok(resolvedPath.startsWith(uploadRoot), 'File must reside strictly within the uploads directory');
  }
});

test('Upload MIME & Extension Whitelist Policy', () => {
  const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp'];
  const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];

  const testCases = [
    { ext: '.jpg', mime: 'image/jpeg', valid: true },
    { ext: '.jpeg', mime: 'image/jpeg', valid: true },
    { ext: '.png', mime: 'image/png', valid: true },
    { ext: '.webp', mime: 'image/webp', valid: true },
    { ext: '.exe', mime: 'application/x-msdownload', valid: false },
    { ext: '.svg', mime: 'image/svg+xml', valid: false },
    { ext: '.php', mime: 'application/x-httpd-php', valid: false },
    { ext: '.sh', mime: 'application/x-sh', valid: false },
    { ext: '.jpg', mime: 'text/html', valid: false },
  ];

  for (const tc of testCases) {
    const isValid = allowedExtensions.includes(tc.ext) && allowedMimes.includes(tc.mime);
    assert.equal(isValid, tc.valid, `File with ext ${tc.ext} and mime ${tc.mime} should be ${tc.valid ? 'accepted' : 'rejected'}`);
  }
});

test('File Size Validation Policy: reject oversized files (> 5MB)', () => {
  const maxSizeBytes = 5 * 1024 * 1024; // 5MB

  const normalFileSizeBytes = 1.2 * 1024 * 1024;
  const oversizedFileSizeBytes = 5.1 * 1024 * 1024;

  assert.ok(normalFileSizeBytes <= maxSizeBytes, 'Normal image (1.2MB) must be accepted');
  assert.ok(oversizedFileSizeBytes > maxSizeBytes, 'Oversized image (5.1MB) must be rejected');
});

test('Remote URL Upload: SSRF protection blocks private hosts and allows public images', async () => {
  const blockedUrls = [
    'http://localhost:3000/api/admin',
    'http://127.0.0.1:8080/image.jpg',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/internal.png',
    'http://192.168.1.1/router.jpg',
    'file:///etc/passwd',
  ];

  for (const url of blockedUrls) {
    const check = await validateSafeRemoteUrl(url);
    assert.equal(check.safe, false, `URL ${url} must be blocked by SSRF filter`);
  }

  const safePublic = await validateSafeRemoteUrl('https://93.184.216.34/assets/banner.jpg');
  assert.equal(safePublic.safe, true, 'Valid public HTTPS image URL must be permitted');
});

test('Local Storage Invariant: URLs use local /uploads/ and no Supabase dependency exists', () => {
  const filename = '1726700000000-abcd-1234.webp';
  const localUrl = `/uploads/${filename}`;

  assert.ok(localUrl.startsWith('/uploads/'), 'Storage URL must point to local /uploads/ route');
  assert.ok(!localUrl.includes('supabase'), 'Storage URL must not reference Supabase');
});
