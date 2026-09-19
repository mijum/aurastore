import assert from 'node:assert/strict';
import test from 'node:test';

process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/aurastore_test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-with-at-least-32-characters';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-with-at-least-32-characters';

const { validateSafeRemoteUrl } = await import('../server-dist/server/src/ssrf.js');

test('SSRF: blocks localhost and 127.0.0.1', async () => {
  const res1 = await validateSafeRemoteUrl('http://localhost:5000/api');
  assert.equal(res1.safe, false);

  const res2 = await validateSafeRemoteUrl('http://127.0.0.1:8080/data');
  assert.equal(res2.safe, false);
});

test('SSRF: blocks AWS/GCP cloud metadata IP 169.254.169.254', async () => {
  const res = await validateSafeRemoteUrl('http://169.254.169.254/latest/meta-data/');
  assert.equal(res.safe, false);
});

test('SSRF: blocks RFC 1918 private subnets', async () => {
  const tenNet = await validateSafeRemoteUrl('http://10.10.1.5:3000/');
  assert.equal(tenNet.safe, false);

  const oneNineTwo = await validateSafeRemoteUrl('http://192.168.1.1/admin');
  assert.equal(oneNineTwo.safe, false);

  const oneSevenTwo = await validateSafeRemoteUrl('http://172.20.0.1:8000/');
  assert.equal(oneSevenTwo.safe, false);
});

test('SSRF: blocks IPv6 loopback ::1 and file protocols', async () => {
  const ipv6 = await validateSafeRemoteUrl('http://[::1]/');
  assert.equal(ipv6.safe, false);

  const file = await validateSafeRemoteUrl('file:///etc/passwd');
  assert.equal(file.safe, false);

  const js = await validateSafeRemoteUrl('javascript:alert(1)');
  assert.equal(js.safe, false);
});

test('SSRF: permits safe public IP addresses', async () => {
  const res = await validateSafeRemoteUrl('https://93.184.216.34/assets/logo.png');
  assert.equal(res.safe, true);
});
