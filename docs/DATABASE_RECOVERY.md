# AuraStore — Database Operations, Backups & Recovery Guide

## 1. Overview
AuraStore utilizes PostgreSQL 15+ (hosted on Neon Serverless / AWS RDS / Self-hosted PostgreSQL) accessed via Prisma ORM 7 with pooled connection strings. This guide outlines disaster recovery, database backup strategies, migration workflows, and data consistency procedures.

---

## 2. Database Migrations Workflow

### 2.1 Forward Migrations Only
- In production, **never** execute `prisma db push` or destructive commands that drop columns/tables.
- Always apply versioned migrations using:
  ```bash
  npx prisma migrate deploy
  ```
- Migration files are stored under `prisma/migrations/<timestamp>_<migration_name>/migration.sql`.

### 2.2 Active Hardening Migration
- Migration `20260918000000_customer_auth_reviews_idempotency` adds:
  - `Customer.passwordHash` (for database-backed bcrypt auth)
  - `CustomerSession` table (with `refreshTokenHash`, `expiresAt`, `revokedAt`)
  - `ProductReview` table (with `verifiedPurchase`, `rating`, `comment`)
  - `Order.idempotencyKey` unique index for checkout race condition protection.

---

## 3. Backup & Point-In-Time Recovery (PITR)

### 3.1 Managed Neon / RDS Backups
- Continuous WAL archiving with Point-in-Time Recovery enabled (minimum 7-day retention).
- Daily automated snapshots scheduled at 03:00 UTC (off-peak Bangladesh traffic).

### 3.2 Manual Dump & Restoration Protocol
To take an ad-hoc compressed logical backup:
```bash
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges --file=aurastore_backup_$(date +%Y%m%d_%H%M%S).dump
```

To restore from an ad-hoc backup to a clean database:
```bash
pg_restore --clean --if-exists --no-owner --no-privileges -d "$DATABASE_URL" aurastore_backup_20260918.dump
```

---

## 4. Concurrency & Deadlock Recovery

### 4.1 Connection Pool Sizing
- In `server/src/db.ts` or Prisma configuration, maintain pool limit proportional to database server resources (default: 10 connections for serverless, 20-50 for dedicated containers).
- Express endpoints set transaction timeouts to 5000ms:
  ```ts
  await prisma.$transaction(async (tx) => { ... }, {
    maxWait: 3000,
    timeout: 5000,
  });
  ```

### 4.2 Handling Concurrency Conflicts
- When an atomic stock deduction or coupon update fails due to simultaneous purchase, Prisma throws a conflict error (`P2025` or `P2034`).
- Route handlers catch this and return HTTP 409 Conflict with user-friendly messages:
  `"Insufficient stock for one or more items in your cart. Please adjust quantities."`

---

## 5. Data Consistency & Reconciliation Scripts

### 5.1 Negative Inventory Detection
To verify zero negative inventory invariants across all SKUs:
```sql
SELECT p.id, p.name, i."stockQuantity", i."reservedQuantity"
FROM "Product" p
JOIN "Inventory" i ON i."productId" = p.id
WHERE i."stockQuantity" < 0;
```
Expected result: **0 rows**.

### 5.2 Expired Session Cleanup
Periodic cron job (or maintenance worker) to prune revoked/expired sessions older than 30 days:
```sql
DELETE FROM "CustomerSession"
WHERE "expiresAt" < NOW() - INTERVAL '30 days'
   OR ("revokedAt" IS NOT NULL AND "revokedAt" < NOW() - INTERVAL '7 days');
```

### 5.3 Order Idempotency Verification
To check for duplicate orders with identical idempotency keys:
```sql
SELECT "idempotencyKey", COUNT(*)
FROM "Order"
WHERE "idempotencyKey" IS NOT NULL
GROUP BY "idempotencyKey"
HAVING COUNT(*) > 1;
```
Expected result: **0 rows** (enforced by unique database index).
