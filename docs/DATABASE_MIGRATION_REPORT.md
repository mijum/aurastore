# AuraStore — Database Migration & PostgreSQL Schema Report

## 1. Overview
This document records the migration history, PostgreSQL constraints, index structures, data verification procedures, and database deployment steps for AuraStore PostgreSQL (Neon).

---

## 2. Migration History

### 2.1 Applied Versioned Migrations
1. `20260312000000_init`: Initial database models (`AdminUser`, `Product`, `Category`, `Inventory`, `Order`, `Coupon`, `ShippingSetting`).
2. `20260312010000_indexes`: Performance indexes on high-traffic columns (`slug`, `sku`, `status`, `createdAt`, `orderNumber`).
3. `20260312020000_seed_compat`: Compatibility constraints for catalog initial seeding.
4. `20260918000000_customer_auth_reviews_idempotency`: Customer authentication (`Customer.passwordHash`, `CustomerSession`), product reviews (`ProductReview`), and checkout idempotency (`Order.idempotencyKey`).
5. `20260918120000_add_product_image_storage_path`: Added canonical storage object identifier (`ProductImage.storagePath`) with index.

---

## 3. Schema Constraints & Invariants

- **Idempotency**: Unique constraint `Order.idempotencyKey` prevents duplicate orders under concurrent checkout or retry storms.
- **Session Tokens**: Unique constraint `CustomerSession.refreshTokenHash` prevents collisions and supports reuse detection.
- **Inventory Concurrency**: Atomic conditional decrement query ensures available stock cannot become negative:
  ```sql
  UPDATE "Inventory"
  SET "stockQuantity" = "stockQuantity" - $quantity
  WHERE "productId" = $productId AND "stockQuantity" >= $quantity;
  ```
- **Coupon Concurrency**: Atomic conditional increment query ensures usage limits are respected under concurrent redemptions:
  ```sql
  UPDATE "Coupon"
  SET "usedCount" = "usedCount" + 1
  WHERE "code" = $code AND "usedCount" < "usageLimit";
  ```
- **Cascade & Integrity Rules**:
  - `ProductImage` cascades deletion with `Product`.
  - `Inventory` cascades deletion with `Product`.
  - `CustomerSession` cascades deletion with `Customer`.
  - `OrderItem` restricts or retains historical records upon customer deletion to preserve financial audit logs.

---

## 4. Index Optimization Table

| Model | Indexed Columns | Query Purpose |
|---|---|---|
| `Product` | `slug`, `sku`, `categoryId`, `status`, `featured`, `createdAt` | Catalog browsing, filtering, search, and admin listings. |
| `ProductImage` | `[productId, position]`, `storagePath` | Sorted product gallery fetching. |
| `Inventory` | `stockQuantity` | Low stock and out-of-stock operational dashboard queries. |
| `Order` | `orderNumber`, `idempotencyKey`, `customerId`, `accountEmail`, `status`, `createdAt` | Customer order history, guest tracking, status workflow. |
| `CustomerSession` | `customerId`, `expiresAt`, `refreshTokenHash` | Fast session validation, token rotation, and cleanup. |
| `ProductReview` | `productId`, `customerId` | Review listings and customer duplicate review checks. |

---

## 5. Deploying to PostgreSQL

When deploying or configuring your PostgreSQL instance (e.g. Neon):

### Step 1: Configure Environment
Ensure `DATABASE_URL` in `.env` points to your PostgreSQL database:
```ini
DATABASE_URL="postgresql://username:password@host/database?sslmode=require"
```

### Step 2: Deploy All Versioned Migrations
Run the deployment command:
```bash
npx prisma migrate deploy
```
Prisma will sequentially execute all versioned migrations on PostgreSQL, creating all tables, indexes, and foreign keys.

### Step 3: Seed Database
```bash
npm run db:seed
```
This populates categories, product catalog, initial inventory, coupons, and creates the primary administrator account (`tech@demo.com`).

---

## 6. Verification Queries

After applying migrations, execute these verification checks in your PostgreSQL client (psql, Neon console):
```sql
-- 1. Verify table counts
SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public';

-- 2. Verify zero negative inventory
SELECT COUNT(*) FROM "Inventory" WHERE "stockQuantity" < 0; -- Must be 0

-- 3. Verify indexes are active
SELECT tablename, indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY tablename;
```
Expected result: All tables and indexes active with zero negative stock.
