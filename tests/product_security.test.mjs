import assert from 'node:assert/strict';
import test from 'node:test';

// The server modules read these settings when they load.
process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:5432/aurastore_test";
process.env.JWT_ACCESS_SECRET ??= "test-access-secret-with-at-least-32-characters";
process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-with-at-least-32-characters";


const { publicProductDto, adminProductDto } = await import('../server-dist/server/src/utils.js');

const mockProduct = {
  id: 'prod-123',
  slug: 'premium-hoodie',
  name: 'Premium Hoodie',
  sku: 'AURA-0001',
  description: 'A heavyweight organic hoodie.',
  shortDescription: 'Organic hoodie',
  price: 2500,
  compareAtPrice: 3000,
  costPrice: 1200, // Sensitive internal wholesale purchase price
  brand: 'AuraStore',
  status: 'ACTIVE',
  featured: true,
  isNew: false,
  isBestSeller: true,
  rating: 4.9,
  reviewCount: 25,
  details: ['100% French Terry Cotton', 'Heavyweight 480 GSM'],
  specifications: { Material: 'Cotton', Origin: 'Bangladesh' },
  sizes: ['S', 'M', 'L'],
  colors: [{ name: 'Onyx Black', hex: '#111827' }],
  tags: ['hoodie', 'organic'],
  category: { id: 'cat-1', name: 'Clothing', slug: 'clothing' },
  images: [{ id: 'img-1', url: 'https://example.com/1.jpg', altText: 'Front', position: 0, isPrimary: true }],
  inventory: { stockQuantity: 20, reservedQuantity: 2, lowStockThreshold: 5 },
  createdAt: new Date(),
  updatedAt: new Date(),
};

test('publicProductDto strictly omits costPrice and internal inventory thresholds', () => {
  const publicData = publicProductDto(mockProduct);
  assert.equal('costPrice' in publicData, false);
  assert.equal(publicData.costPrice, undefined);
  assert.equal('stockQuantity' in publicData, false);
  assert.equal('reservedQuantity' in publicData, false);
  assert.equal('lowStockThreshold' in publicData, false);
  assert.equal(publicData.stock, 18); // Available stock = 20 - 2
  assert.equal(publicData.price, 3000);
  assert.equal(publicData.discountPrice, 2500);
});

test('adminProductDto preserves costPrice and operational inventory figures for authorized staff', () => {
  const adminData = adminProductDto(mockProduct);
  assert.equal(adminData.costPrice, 1200);
  assert.equal(adminData.stockQuantity, 20);
  assert.equal(adminData.reservedQuantity, 2);
  assert.equal(adminData.lowStockThreshold, 5);
  assert.equal(adminData.stock, 18);
});
