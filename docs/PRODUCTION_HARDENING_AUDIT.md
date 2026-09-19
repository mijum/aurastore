# AuraStore — Production Hardening & Pre-Implementation Audit Report

> **Document**: `/docs/PRODUCTION_HARDENING_AUDIT.md`  
> **Audited System**: AuraStore Full-Stack Platform (Version 2.0.0)  
> **Scope**: Architecture, Security, Concurrency, Database, Payments, File Uploads, UX & Reliability  
> **Status**: Comprehensive Phase 0 Audit Complete — Ready for Phase B Implementation  

---

## Executive Overview

This audit was conducted strictly against the active AuraStore repository codebase to identify all architectural, concurrency, security, and real-world operational deficiencies before beginning code modifications. Every finding documented below is evidenced directly in the repository source code and mapped to its affected files, failure risks, required changes, and exact verification test requirements.

---

## Detailed Audit Findings

### FINDING-01
* **ID**: SEC-PROD-001
* **Severity**: `HIGH`
* **Subsystem**: Product Catalog & Public Serialization
* **Current behavior**: Public product endpoints (`/api/products`, `/api/products/:id`, `/api/products/slug/:slug`, `/api/categories/:slug/products`) serialize database records using `productDto()` in `server/src/utils.ts`. Line 72 explicitly includes `costPrice: product.costPrice == null ? undefined : Number(product.costPrice)`.
* **Risk**: Internal wholesale purchasing prices and commercial margins are leaked to any anonymous consumer, web scraper, or competitor.
* **Required change**: Implement a strict separation between public and administrative product DTOs (`publicProductDto` vs `adminProductDto`). Ensure public responses completely omit `costPrice`, internal notes, and supplier data.
* **Files**:
  * `server/src/utils.ts`
  * `server/src/routes/public.ts`
  * `server/src/routes/admin.ts`
* **Tests**: Test `GET /api/products`, `GET /api/products/:id`, `GET /api/products/slug/:slug` as an unauthenticated caller; assert `costPrice` is strictly `undefined`.

---

### FINDING-02
* **ID**: SEC-AUTH-001
* **Severity**: `CRITICAL`
* **Subsystem**: Order History & Customer PII Access Control
* **Current behavior**: In `server/src/routes/public.ts` (lines 112–168), `POST /api/orders/history` is mounted on the unauthenticated `publicRouter`. It accepts `{ accountEmail, accountId }` from the request body without checking any authentication token or session cookie.
* **Risk**: Direct Insecure Direct Object Reference (IDOR) and Broken Object Level Authorization (BOLA). Any attacker can scrape orders belonging to any customer by sending their email address, leaking full names, phone numbers, delivery addresses, notes, and items purchased.
* **Required change**: Require authenticated customer JWT session on `/api/orders/history`. Authorize access so that customers can only query orders matching their verified session identity.
* **Files**:
  * `server/src/routes/public.ts`
  * `server/src/routes/auth.ts`
  * `server/src/middleware/auth.ts`
  * `src/services/api.ts`
* **Tests**: Send unauthenticated `POST /api/orders/history` (expect 401); send request with Customer A token requesting Customer B orders (expect 403 or empty array).

---

### FINDING-03
* **ID**: CONC-ORD-001
* **Severity**: `CRITICAL`
* **Subsystem**: Inventory Management & Checkout Concurrency
* **Current behavior**: In `server/src/routes/public.ts` (lines 176–267), product stock availability is checked in Node.js memory. Subsequent deduction uses `tx.inventory.update({ where: { productId }, data: { stockQuantity: { decrement: quantity } } })`. Prisma's `decrement` executes `SET stockQuantity = stockQuantity - $quantity` without a conditional check (`WHERE stockQuantity >= $quantity`), and PostgreSQL has no non-negative constraint on `stockQuantity`.
* **Risk**: When multiple concurrent requests attempt to purchase the last unit, all read `stockQuantity = 1`, pass the in-memory check, and decrement the counter. Stock becomes negative (e.g. -15), resulting in overselling and broken physical fulfillment.
* **Required change**:
  1. Add a PostgreSQL database check constraint: `CONSTRAINT "stock_non_negative" CHECK ("stockQuantity" >= 0)`.
  2. Perform atomic conditional stock deduction in SQL: `UPDATE "Inventory" SET "stockQuantity" = "stockQuantity" - $qty WHERE "productId" = $id AND "stockQuantity" >= $qty`. If 0 rows updated, throw an out-of-stock error and roll back the transaction.
* **Files**:
  * `server/src/routes/public.ts`
  * `prisma/schema.prisma`
* **Tests**: Automated concurrency test with 50 parallel checkouts against an item with `stockQuantity = 1`. Exactly 1 order must succeed; 49 must be rejected; final stock must equal 0.

---

### FINDING-04
* **ID**: CONC-CPN-001
* **Severity**: `HIGH`
* **Subsystem**: Coupon Engine & Concurrency
* **Current behavior**: In `server/src/routes/public.ts` (lines 201–207 and 265), coupon validity (`usageLimit` vs `usedCount`) is checked in application memory via `findUnique`, and `usedCount` is incremented after order creation with `tx.coupon.update({ data: { usedCount: { increment: 1 } } })`.
* **Risk**: Time-of-Check to Time-of-Use (TOCTOU) race condition. If 20 customers submit an order using a single-use coupon simultaneously, all 20 read `usedCount = 0 < 1`, and all 20 receive the discount before `usedCount` reaches 20.
* **Required change**: Enforce atomic conditional coupon redemption:
  `UPDATE "Coupon" SET "usedCount" = "usedCount" + 1 WHERE id = $id AND ("usageLimit" IS NULL OR "usedCount" < "usageLimit")`.
  If 0 rows are updated, abort the checkout transaction with `Coupon limit reached`.
* **Files**:
  * `server/src/routes/public.ts`
* **Tests**: Concurrency test firing 20 simultaneous checkout requests with a coupon configured with `usageLimit: 1`. Exactly 1 order applies the coupon; final `usedCount` in the database must equal 1.

---

### FINDING-05
* **ID**: REL-ORD-001
* **Severity**: `HIGH`
* **Subsystem**: Checkout Idempotency & Mobile Retries
* **Current behavior**: In `server/src/routes/public.ts`, `POST /api/orders` generates a brand new order record and decrements stock on every single invocation. No `idempotencyKey` is accepted or validated.
* **Risk**: A customer on a flaky mobile network or double-clicking the "Place Order" button creates duplicate orders, resulting in duplicate financial charges and double stock deductions.
* **Required change**: Support `Idempotency-Key` header and schema field. Add `idempotencyKey String? @unique` to the `Order` model in Prisma. If an order with the same key and payload is received, return the previously created order without re-decrementing inventory.
* **Files**:
  * `server/src/validation.ts`
  * `server/src/routes/public.ts`
  * `prisma/schema.prisma`
  * `src/pages/CheckoutPage.tsx`
  * `src/services/api.ts`
* **Tests**: Submit duplicate identical checkout requests with the same `Idempotency-Key` simultaneously; assert only 1 order record is created in the database and both requests receive identical response payloads.

---

### FINDING-06
* **ID**: SEC-CSRF-001
* **Severity**: `CRITICAL`
* **Subsystem**: Session Security & Cross-Site Request Forgery
* **Current behavior**: In `server/src/utils.ts` line 34, authentication cookies are configured with `sameSite: isProduction ? 'none' : 'lax'`. There is no anti-CSRF token check or custom request header requirement on any state-changing endpoints (`POST`, `PUT`, `PATCH`, `DELETE`).
* **Risk**: `SameSite: 'none'` sends cookies on all cross-site requests. A malicious website visited by an authenticated admin can trigger background state-changing requests (modifying courier fees, deleting products, changing settings) with cookies automatically attached.
* **Required change**: Use `SameSite: 'lax'` (or `'strict'` for admin routes); require a custom cryptographic header or anti-CSRF token (e.g. `X-Aura-CSRF-Token` or `X-Requested-With: XMLHttpRequest`) verified on all mutating HTTP methods.
* **Files**:
  * `server/src/server.ts`
  * `server/src/utils.ts`
  * `src/services/api.ts`
* **Tests**: Test cross-origin state-changing requests with and without valid CSRF header; assert requests without CSRF verification fail with 403 Forbidden.

---

### FINDING-07
* **ID**: SEC-UPL-001
* **Severity**: `HIGH`
* **Subsystem**: File Upload Handling (Multer)
* **Current behavior**: In `server/src/routes/admin.ts` (lines 30–37), Multer's `fileFilter` checks only the client-supplied `file.mimetype` header (`['image/jpeg', 'image/png', ...].includes(file.mimetype)`), and constructs the stored filename using `path.extname(file.originalname).toLowerCase()`. Uploads are served statically at `/uploads`.
* **Risk**: An attacker can upload arbitrary executable files (e.g. `shell.exe` or `exploit.html`) by spoofing the `Content-Type: image/png` header. The unverified extension `.exe` or `.html` is preserved on disk and accessible over HTTP.
* **Required change**: Inspect the magic bytes (file signature) of uploaded buffers to verify actual JPEG, PNG, or WEBP contents. Discard user-provided extensions and force server-determined extensions (`.jpg`, `.png`, `.webp`) based on verified magic bytes. Serve static media with `X-Content-Type-Options: nosniff`.
* **Files**:
  * `server/src/routes/admin.ts`
  * `server/src/server.ts`
* **Tests**: Attempt uploading a non-image file with forged `Content-Type: image/jpeg` header; assert rejection with 422 Unprocessable Entity.

---

### FINDING-08
* **ID**: SEC-RBAC-001
* **Severity**: `HIGH`
* **Subsystem**: Administrative Authorization & Role Escalation
* **Current behavior**: In `server/src/routes/admin.ts` (lines 24–27 and 358–429), any user with the `ADMIN` role can access `/api/admin/users`, create a `SUPER_ADMIN` user, promote themselves to `SUPER_ADMIN`, delete other admins, or delete the last remaining `SUPER_ADMIN`.
* **Risk**: Privilege escalation and administrative lockout. An untrusted staff member with standard administrative permissions can hijack the entire platform or delete root access.
* **Required change**: Enforce strict server-side RBAC:
  1. Only `SUPER_ADMIN` may manage `/api/admin/users` (create, edit role, delete, toggle status).
  2. Prevent staff from deleting or deactivating their own active account.
  3. Prevent deactivating or deleting the final active `SUPER_ADMIN`.
* **Files**:
  * `server/src/routes/admin.ts`
  * `server/src/middleware/auth.ts`
* **Tests**: Test `ADMIN` attempting to create or promote to `SUPER_ADMIN` (assert 403 Forbidden); test deleting own account (assert 400); test deleting final `SUPER_ADMIN` (assert 409).

---

### FINDING-09
* **ID**: SEC-AUTH-002
* **Severity**: `HIGH`
* **Subsystem**: Server Initialization & Credential Management
* **Current behavior**: In `server/src/server.ts` (lines 65–101), `syncAdminAccount()` runs unconditionally on every server launch, executing `prisma.adminUser.upsert({ update: { passwordHash } })` using `ADMIN_PASSWORD` (default `'Tawhid'`).
* **Risk**: When an administrator updates their password in production, the next server restart or deployment re-hashes `'Tawhid'` and overwrites the database password, reverting to the weak default password.
* **Required change**: Only seed the initial admin user if no active admin account exists in the database. Never overwrite existing password hashes during routine startup. Require `ADMIN_PASSWORD` in `.env` to be at least 12 characters in production mode.
* **Files**:
  * `server/src/server.ts`
  * `server/src/config.ts`
* **Tests**: Modify admin password via API; invoke `syncAdminAccount()`; verify the modified password hash in PostgreSQL is untouched.

---

### FINDING-10
* **ID**: BUS-ORD-001
* **Severity**: `HIGH`
* **Subsystem**: Order State Machine & Inventory Restoration
* **Current behavior**: In `server/src/routes/admin.ts` (lines 233–238), `PATCH /api/admin/orders/:id/status` applies raw updates directly to `Order.status`. Any status can transition to any other status, and updating an order to `CANCELLED` or `REFUNDED` does not restore the deducted inventory.
* **Risk**: Order statuses jump backwards (e.g. `DELIVERED` ➔ `PROCESSING`), corrupting metrics. Cancellations permanently leak inventory because deducted stock is never replenished.
* **Required change**:
  1. Implement a valid transition map: `PENDING` ➔ `CONFIRMED` | `CANCELLED`; `CONFIRMED` ➔ `PROCESSING` | `CANCELLED`; `PROCESSING` ➔ `PACKED` | `CANCELLED`; `PACKED` ➔ `SHIPPED` | `CANCELLED`; `SHIPPED` ➔ `DELIVERED` | `CANCELLED`. Disallow backward transitions from terminal states.
  2. On cancellation prior to delivery, transactionally restore line item quantities to `Inventory.stockQuantity` and record an `InventoryAdjustment` of type `RESTOCK`.
* **Files**:
  * `server/src/routes/admin.ts`
* **Tests**: Attempt invalid transition `DELIVERED` ➔ `PROCESSING` (assert 422); cancel an active order and assert inventory count increases by exact line item quantities.

---

### FINDING-11
* **ID**: SEC-DOS-001
* **Severity**: `MEDIUM`
* **Subsystem**: Abuse Prevention & Rate Limiting
* **Current behavior**: In `server/src/server.ts` line 41, rate limiting is applied exclusively to `/api/admin/auth`. Public endpoints (`/api/orders`, `/api/coupons/validate`, `/api/products`, `/api/orders/history`) have zero rate limits.
* **Risk**: Threat actors can automate coupon code brute-forcing, spam fake checkout orders to exhaust database connections and lock inventory, or aggressively scrape product data.
* **Required change**: Implement fine-grained rate limiters:
  * Checkout (`/api/orders`): 10 req / 10 min.
  * Coupon validation (`/api/coupons/validate`): 20 req / 15 min.
  * Public read API: 150 req / min.
* **Files**:
  * `server/src/server.ts`
* **Tests**: Rapidly fire 25 coupon validation requests; assert HTTP 429 Too Many Requests response with `Retry-After`.

---

### FINDING-12
* **ID**: SEC-CORS-001
* **Severity**: `MEDIUM`
* **Subsystem**: Cross-Origin Resource Sharing (CORS)
* **Current behavior**: In `server/src/server.ts` line 23, `allowedOrigins` includes `'http://localhost:5173'` unconditionally, regardless of whether `SERVER_ENV === 'production'`.
* **Risk**: Production server accepts credentialed cross-origin requests from any local development server running on port 5173.
* **Required change**: Disallow `http://localhost:5173` in production unless explicitly defined in `CLIENT_URL`.
* **Files**:
  * `server/src/server.ts`
* **Tests**: Test `Origin: http://localhost:5173` when `SERVER_ENV=production`; verify origin is rejected.

---

### FINDING-13
* **ID**: SEC-AUTH-003
* **Severity**: `HIGH`
* **Subsystem**: Customer Authentication & Data Layer
* **Current behavior**: In `src/context/StoreContext.tsx` (lines 626–671), customer login and registration operate entirely in browser `localStorage` (`aurastore_accounts`) with plaintext passwords. In `prisma/schema.prisma`, `Customer` model has no `passwordHash` or session relations.
* **Risk**: Customer accounts do not exist in the database. Cross-browser logins fail. Passwords in `localStorage` can be read by any client script or browser extension.
* **Required change**:
  1. Add `passwordHash String?`, `active Boolean @default(true)`, and `sessions CustomerSession[]` to `Customer` in Prisma.
  2. Implement backend customer authentication endpoints: `/api/auth/register`, `/api/auth/login`, `/api/auth/me`, `/api/auth/logout`.
  3. Migrate `StoreContext.tsx` to communicate with real customer authentication endpoints.
* **Files**:
  * `prisma/schema.prisma`
  * `server/src/routes/auth.ts`
  * `src/context/StoreContext.tsx`
  * `src/services/api.ts`
* **Tests**: Register customer via API; verify bcrypt hash in PostgreSQL; verify login issues valid customer JWT session.

---

### FINDING-14
* **ID**: REL-UX-001
* **Severity**: `HIGH`
* **Subsystem**: Storefront Reliability & Error Fallbacks
* **Current behavior**: In `src/context/StoreContext.tsx` (lines 251–260 and 788–838), if an API or database error occurs during product retrieval or checkout, the application catches the error and silently falls back to bundled static products and creates fake "local orders" in browser storage (`local-order-...`).
* **Risk**: A customer whose order failed on the backend is told "Order placed successfully!", sees an order number, and waits for a package that will never arrive.
* **Required change**: Remove silent phantom order creation in production mode. Return clear, actionable error states: "Unable to process order. Your payment was not charged. Please try again." Gate demo fallback strictly behind `VITE_ENABLE_DEMO_FALLBACK === 'true'`.
* **Files**:
  * `src/context/StoreContext.tsx`
* **Tests**: Simulate network/API outage during checkout in production mode; assert user receives error toast and no phantom order is logged as completed.

---

### FINDING-15
* **ID**: SEC-HDR-001
* **Severity**: `MEDIUM`
* **Subsystem**: HTTP Security Headers & Helmet
* **Current behavior**: In `server/src/server.ts` line 21, Helmet is configured with `{ crossOriginResourcePolicy: { policy: 'cross-origin' } }`. Content-Security-Policy (CSP) and HSTS are unconfigured.
* **Risk**: Susceptible to clickjacking, unauthorized script execution, and protocol downgrade attacks.
* **Required change**: Configure explicit CSP allowing legitimate image origins (`https://images.unsplash.com`, `https://api.dicebear.com`); configure production HSTS (`maxAge: 31536000, includeSubDomains: true`); enable `frameguard: { action: 'deny' }`.
* **Files**:
  * `server/src/server.ts`
* **Tests**: Verify `Content-Security-Policy`, `Strict-Transport-Security`, and `X-Frame-Options` headers in HTTP responses.

---

### FINDING-16
* **ID**: ADM-UX-001
* **Severity**: `MEDIUM`
* **Subsystem**: Administrative Staff Management UI
* **Current behavior**: `/admin/users` renders `src/Users/UsersPage.tsx`, which reads and writes to `aurastore_accounts` in browser `localStorage` using `src/Users/userStorage.ts`. It does not interact with the real backend `/api/admin/users` endpoint.
* **Risk**: Staff created in the portal exist only on that administrator's personal laptop and cannot log into the system.
* **Required change**: Refactor `UsersPage.tsx` to communicate exclusively with `/api/admin/users` via `adminApi`.
* **Files**:
  * `src/Users/UsersPage.tsx`
  * `src/services/api.ts`
* **Tests**: Create user in `/admin/users`; assert the user record is inserted into the PostgreSQL `AdminUser` table.

---

### FINDING-17
* **ID**: BUS-REV-001
* **Severity**: `MEDIUM`
* **Subsystem**: Customer Product Reviews & Trust Signals
* **Current behavior**: In `src/context/StoreContext.tsx` (lines 343–382), reviews are stored only in React memory and lost on refresh. The "verified purchase" badge is computed on the frontend without server verification.
* **Risk**: Fake reviews can be injected via browser console, and legitimate reviews are lost on reload.
* **Required change**: Add `ProductReview` model in Prisma. Implement `POST /api/products/:id/reviews` with server-side check verifying whether the customer has a completed order containing the product before granting verified buyer status.
* **Files**:
  * `prisma/schema.prisma`
  * `server/src/routes/public.ts`
  * `src/context/StoreContext.tsx`
* **Tests**: Submit review as a customer who has not purchased the item; assert `verifiedPurchase` is false; reload page and verify review persists.

---

### FINDING-18
* **ID**: FIN-PRC-001
* **Severity**: `LOW`
* **Subsystem**: Financial Precision & Decimal Arithmetic
* **Current behavior**: JavaScript floating point arithmetic (`Math.round(...) * Number(taxRate)`) is used in `public.ts` line 212 and `formatters.ts`.
* **Risk**: Fractional calculations on complex discounts and tax combinations can cause ৳0.50 to ৳1.00 rounding discrepancies between client display and database order totals.
* **Required change**: Standardize financial math using deterministic integer paisa/cents arithmetic or explicit Decimal operations.
* **Files**:
  * `server/src/shipping.ts`
  * `server/src/routes/public.ts`
  * `src/utils/formatters.ts`
* **Tests**: Test fractional price calculations (e.g. 5% tax on ৳99.99); verify exact match between client summary and server order record.

---

### FINDING-19
* **ID**: SEC-SED-001
* **Severity**: `HIGH`
* **Subsystem**: Database Seeding Logic
* **Current behavior**: In `prisma/seed.ts` line 109:
  `await prisma.adminUser.deleteMany({ where: { email: { not: adminEmail } } });`
* **Risk**: Running `npm run db:seed` in a staging or production environment purges all staff and administrator accounts except for the single `ADMIN_EMAIL` account.
* **Required change**: Remove `adminUser.deleteMany()`. Only seed the default administrator if no administrator exists.
* **Files**:
  * `prisma/seed.ts`
* **Tests**: Create multiple admin users; run seed; assert existing admin users are preserved.

---

## Pre-Implementation Audit Sign-Off

All 19 findings have been cataloged with verified reproduction logic and mapped directly to affected repository files.
No production source code has been altered during Phase 0.

With the audit approved, implementation proceeds strictly following the phased hardening workflow starting with **Phase B (Critical Security)**.
