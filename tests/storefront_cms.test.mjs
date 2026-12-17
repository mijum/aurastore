import assert from 'node:assert/strict';
import test from 'node:test';

process.env.DATABASE_URL ??= 'postgresql://test:test@127.0.0.1:5432/aurastore_test';
process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-with-at-least-32-characters';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret-with-at-least-32-characters';

const { lookBundleDiscount } = await import('../server-dist/shared/lookBundle.js');
const { SECTION_DEFAULTS, checkSectionSettings, isSafeHref } = await import('../server-dist/shared/storefront.js');
const { publicView } = await import('../server-dist/server/src/storefront.js');

const rule = { productIds: ['hoodie', 'cargo', 'beanie'], discountType: 'PERCENT', discountValue: 10 };
const line = (productId, quantity, unitPrice) => ({ productId, quantity, unitPrice });

test('bundle: a complete look gets the percentage off the look only', () => {
  const result = lookBundleDiscount(rule, [line('hoodie', 1, 4000), line('cargo', 1, 3000), line('beanie', 1, 1000), line('socks', 2, 500)]);
  assert.deepEqual(result, { sets: 1, base: 8000, discount: 800 });
});

test('bundle: an incomplete look gets nothing', () => {
  assert.equal(lookBundleDiscount(rule, [line('hoodie', 1, 4000), line('cargo', 1, 3000)]).discount, 0);
});

test('bundle: only complete sets count, extra pieces pay full price', () => {
  const result = lookBundleDiscount(rule, [line('hoodie', 2, 4000), line('cargo', 3, 3000), line('beanie', 2, 1000)]);
  assert.deepEqual(result, { sets: 2, base: 16000, discount: 1600 });
});

test('bundle: a fixed amount per set never exceeds what the set costs', () => {
  const fixed = { ...rule, discountType: 'FIXED', discountValue: 50000 };
  assert.equal(lookBundleDiscount(fixed, [line('hoodie', 1, 4000), line('cargo', 1, 3000), line('beanie', 1, 1000)]).discount, 8000);
});

test('bundle: a look with fewer than two distinct pieces is not a bundle', () => {
  assert.equal(lookBundleDiscount({ ...rule, productIds: ['hoodie', 'hoodie'] }, [line('hoodie', 2, 4000)]).discount, 0);
});

test('section settings: defaults pass and come back unchanged', () => {
  for (const [type, defaults] of Object.entries(SECTION_DEFAULTS)) {
    assert.deepEqual(checkSectionSettings(type, defaults), { settings: defaults }, type);
  }
});

test('section settings: unknown keys, out-of-range numbers, bad options and unsafe links are refused', () => {
  assert.match(checkSectionSettings('ORBIT', { colour: 'red' }).error, /Unknown setting/);
  assert.match(checkSectionSettings('ORBIT', { orbitRadius: 5000 }).error, /from 250 to 700/);
  assert.match(checkSectionSettings('STRAIGHT_RAIL', { tone: 'neon' }).error, /one of/);
  assert.match(checkSectionSettings('STRAIGHT_RAIL', { ctaHref: 'javascript:alert(1)' }).error, /Links must start/);
  assert.match(checkSectionSettings('RUNWAY_LOOKS', { mobileHidden: 'yes' }).error, /on or off/);
});

test('links: site paths and https only', () => {
  assert.equal(isSafeHref('/shop?category=Bags'), true);
  assert.equal(isSafeHref('https://example.com'), true);
  assert.equal(isSafeHref('//evil.example'), false);
  assert.equal(isSafeHref('javascript:alert(1)'), false);
  assert.equal(isSafeHref('http://example.com'), false);
});

test('public view: hidden, not-yet-started and ended sections and inactive looks are left out', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  const section = (slug, extra = {}) => ({ id: slug, slug, type: 'RUNWAY_LOOKS', isActive: true, startsAt: null, endsAt: null, settings: {}, items: [], looks: [], ...extra });
  const view = publicView({
    chrome: {},
    sections: [
      section('on', { looks: [{ id: 'a', isActive: true, pins: [] }, { id: 'b', isActive: false, pins: [] }] }),
      section('off', { isActive: false }),
      section('later', { startsAt: '2026-12-18T00:00:00Z' }),
      section('over', { endsAt: '2026-12-17T11:59:59Z' }),
      section('window', { startsAt: '2026-12-17T00:00:00Z', endsAt: '2026-12-18T00:00:00Z' }),
    ],
  }, now);
  assert.deepEqual(view.sections.map((s) => s.slug), ['on', 'window']);
  assert.deepEqual(view.sections[0].looks.map((l) => l.id), ['a']);
});
