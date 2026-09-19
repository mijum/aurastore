# AuraStore — Production Security Audit Report

> **Document**: `/docs/PRODUCTION_SECURITY_AUDIT.md`  
> **Audited Version**: AuraStore 2.0.0  
> **Status**: Completed Phase 0 Audit  
> **Audit Focus**: Application Security, Abuse Resistance, Concurrency Correctness, Data Privacy, Operational Reliability  

---

## Executive Summary of Findings

During the comprehensive Phase 0 audit of the AuraStore full-stack codebase, **18 distinct security, concurrency, and architectural issues** were identified across authentication, authorization, order processing, inventory handling, data exposure, and administrative workflows.

| # | Finding Description | Category | Severity | Status |
| :-: | :--- | :--- | :-: | :-: |
| **01** | Internal Financial Field (`costPrice`) Leaked in Public Catalog API | Data Privacy / PII | **HIGH** | Open |
| **02** | Unauthenticated Order History Endpoint Exposing Customer Addresses & PII (IDOR/BOLA) | Broken Access Control | **CRITICAL** | Open |
| **03** | Race Condition in Stock Deduction Permitting Negative Inventory / Overselling | Concurrency & Race Conditions | **CRITICAL** | Open |
| **04** | TOCTOU Race Condition in Coupon Usage Limit Permitting Excessive Redemptions | Concurrency & Financial | **HIGH** | Open |
| **05** | Missing Checkout Idempotency Permitting Duplicate Order Creation on Network Retry | Financial & Reliability | **HIGH** | Open |
| **06** | Complete Absence of Anti-CSRF Protection for Cookie-Authenticated State Changes | CSRF | **CRITICAL** | Open |
| **07** | Insecure Multer File Upload Filter Allowing Arbitrary File Extension Injection | File Upload Security | **HIGH** | Open |
| **08** | Admin Privilege Escalation: Admin Can Promote to Super Admin or Delete Final Super Admin | Broken Access Control | **HIGH** | Open |
| **09** | Hardcoded Admin Startup Sync Overwriting Modified Admin Passwords on Server Reboot | Credential Management | **HIGH** | Open |
| **10** | Missing Order State Machine Enforcement & Missing Stock Restoration on Cancellation | Business Logic & Integrity | **HIGH** | Open |
| **11** | Missing Rate Limiting on Abuse-Sensitive Public Endpoints (Checkout, Coupons, Catalog) | Abuse & DoS Prevention | **MEDIUM** | Open |
| **12** | Insecure CORS Configuration Permitting Development Origin in Production Mode | CORS Hardening | **MEDIUM** | Open |
| **13** | Customer Accounts and Passwords Managed in Insecure Browser LocalStorage | Authentication Architecture | **HIGH** | Open |
| **14** | Silent Fallback to Local Phantom Orders & Bundled Catalog When Database is Unavailable | E-Commerce Reliability | **HIGH** | Open |
| **15** | Missing Content-Security-Policy (CSP) and HSTS Production Configuration | Security Headers | **MEDIUM** | Open |
| **16** | Admin Staff Management Page (`/admin/users`) Reads/Writes LocalStorage Instead of Database | Administrative Integrity | **MEDIUM** | Open |
| **17** | Product Reviews Stored Only in Client State with Unverified "Verified Buyer" Badges | Data Integrity & Trust | **MEDIUM** | Open |
| **18** | Client-Side Floating Point Drift in Tax and Financial Calculations | Financial Precision | **LOW** | Open |

---

## Detailed Audit Findings

### 01. Internal Financial Field (`costPrice`) Leaked in Public Catalog API

* **Severity**: `HIGH`
* **Finding**: The public product endpoints (`/api/products`, `/api/products/:id`, `/api/products/slug/:slug`, `/api/categories/:slug/products`) return the internal `costPrice` (wholesale cost) of each product to any unauthenticated visitor.
* **Attack / Failure Scenario**: Competitors, scrapers, or consumers inspect the network response of product cards and discover the merchant's exact cost basis and profit margin on each product.
* **Existing Implementation**: In `server/src/utils.ts` (lines 59–97), `productDto` maps `costPrice: product.costPrice == null ? undefined : Number(product.costPrice)`. In `server/src/routes/public.ts`, all public catalog endpoints format products with `productDto(product)`.
* **Why It Is Insufficient**: `costPrice` is proprietary financial intelligence and must never leave the administrative boundary.
* **Recommended Fix**: Create two distinct DTO mappers: `publicProductDto` (which strictly strips `costPrice`, internal inventory thresholds, and supplier data) and `adminProductDto` (which includes internal operational fields for privileged staff).
* **Files Affected**:
  * `server/src/utils.ts`
  * `server/src/routes/public.ts`
  * `server/src/routes/admin.ts`
* **Test Required**: Query `/api/products` and `/api/products/slug/:slug` as an anonymous client; verify `costPrice` is strictly `undefined` in JSON response.
* **Verification Result**: Identified in source; awaiting remediation in Phase B.

---

### 02. Unauthenticated Order History Endpoint Exposing Customer Addresses & PII (IDOR/BOLA)

* **Severity**: `CRITICAL`
* **Finding**: `POST /api/orders/history` returns the full order history, complete shipping addresses, phone numbers, and purchased items for any arbitrary email address without authentication.
* **Attack / Failure Scenario**: An attacker scripts requests to `/api/orders/history` sending `{ "accountEmail": "target@example.com", "accountId": "any" }`. The server returns all past orders belonging to that email, leaking the target's physical home address, mobile phone number, delivery notes, and purchase records.
* **Existing Implementation**: In `server/src/routes/public.ts` (lines 112–168), the route is mounted on `publicRouter` without an authentication middleware. It queries `prisma.order.findMany` matching `accountEmail` or `customerEmail` provided in the unauthenticated JSON request body.
* **Why It Is Insufficient**: Order histories containing customer PII must be protected by cryptographic session verification. Users must only be allowed to access their own orders.
* **Recommended Fix**:
  1. Implement authenticated customer JWT sessions. Require a valid customer access token to retrieve order histories matching the authenticated customer's ID.
  2. For guest tracking, require both the exact order number and a secret order access token/phone verification code rather than allowing bulk email scraping.
* **Files Affected**:
  * `server/src/routes/public.ts`
  * `server/src/routes/auth.ts`
  * `src/services/api.ts`
  * `src/context/StoreContext.tsx`
* **Test Required**: Attempt accessing `/api/orders/history` without token (expect 401); attempt accessing customer A's orders using customer B's token (expect 403 or empty).
* **Verification Result**: Identified in source; awaiting remediation in Phase B/C.

---

### 03. Race Condition in Stock Deduction Permitting Negative Inventory / Overselling

* **Severity**: `CRITICAL`
* **Finding**: Simultaneous checkout requests for the same inventory item execute parallel read-then-write operations without row-level locking or atomic conditional checks, causing stock quantities to drop below zero.
* **Attack / Failure Scenario**: An item has 1 unit remaining in stock. 50 buyers simultaneously submit checkout orders. Each transaction's `findMany` reads `stockQuantity = 1`, passes the in-memory validation check (`requested <= available`), and subsequently executes `stockQuantity: { decrement: 1 }`. The stock drops to -49, resulting in 49 oversold orders that cannot be fulfilled.
* **Existing Implementation**: In `server/src/routes/public.ts` (lines 176–267), stock availability is verified in Node.js memory (`available = stockQuantity - reservedQuantity; if (requested > available) throw ...`). The subsequent decrement occurs via `tx.inventory.update({ where: { productId }, data: { stockQuantity: { decrement: quantity } } })`. Prisma's `decrement` executes `SET stock_quantity = stock_quantity - $1` without a database `WHERE stock_quantity >= $1` guard, and the table lacks a PostgreSQL check constraint.
* **Why It Is Insufficient**: Application-level checks inside standard read-committed transactions do not prevent concurrent writes from driving stock below zero.
* **Recommended Fix**:
  1. Add a PostgreSQL database check constraint: `ALTER TABLE "Inventory" ADD CONSTRAINT "stock_non_negative" CHECK ("stockQuantity" >= 0);`.
  2. Execute atomic conditional decrement queries:
     `UPDATE "Inventory" SET "stockQuantity" = "stockQuantity" - $qty WHERE "productId" = $id AND "stockQuantity" >= $qty`. If rows affected is 0, abort the transaction with an out-of-stock error.
* **Files Affected**:
  * `server/src/routes/public.ts`
  * `prisma/schema.prisma`
* **Test Required**: Automated concurrency test launching 50 parallel checkout requests against a product with 1 unit in stock. Exactly 1 request must succeed with 201; 49 must fail with 409/422; final stock in DB must be exactly 0.
* **Verification Result**: Identified in source; awaiting remediation in Phase E.

---

### 04. TOCTOU Race Condition in Coupon Usage Limit Permitting Excessive Redemptions

* **Severity**: `HIGH`
* **Finding**: Coupon usage limit checks are vulnerable to Time-of-Check to Time-of-Use race conditions during concurrent checkouts.
* **Attack / Failure Scenario**: A promotion offers a high-value discount coupon with `usageLimit = 1`. 20 users submit checkouts at the same second. All 20 concurrent transactions check `coupon.usedCount >= coupon.usageLimit` before any transaction commits. All 20 observe `usedCount = 0 < 1` and apply the discount, resulting in 19 unauthorized discount redemptions.
* **Existing Implementation**: In `server/src/routes/public.ts` (lines 201–204 and 265), the coupon is fetched via `tx.coupon.findUnique`, checked in memory, and then incremented via `tx.coupon.update({ data: { usedCount: { increment: 1 } } })` after order creation.
* **Why It Is Insufficient**: Separate read and write queries without atomic conditional locking allow concurrent transactions to read stale `usedCount` values.
* **Recommended Fix**:
  Execute atomic conditional updates inside the order placement transaction:
  ```sql
  UPDATE "Coupon"
  SET "usedCount" = "usedCount" + 1
  WHERE id = $couponId AND ("usageLimit" IS NULL OR "usedCount" < "usageLimit")
  ```
  If zero rows are updated, reject the transaction with `Coupon limit reached`.
* **Files Affected**:
  * `server/src/routes/public.ts`
* **Test Required**: 20 concurrent orders submitted with coupon `usageLimit = 1`. Verify exactly 1 order receives the discount; final `usedCount` in DB equals 1.
* **Verification Result**: Identified in source; awaiting remediation in Phase E.

---

### 05. Missing Checkout Idempotency Permitting Duplicate Order Creation on Network Retry

* **Severity**: `HIGH`
* **Finding**: The checkout API lacks idempotency key tracking, leading to duplicate orders if a mobile customer double-clicks the purchase button or a flaky network retransmits the HTTP request.
* **Attack / Failure Scenario**: A user in a low-bandwidth region clicks "Place Order". The mobile connection experiences packet latency. The user clicks again or the browser automatically retransmits the POST payload. The server processes both requests, creating two separate orders, reserving double the inventory, and expecting double payment.
* **Existing Implementation**: `POST /api/orders` generates a new order sequence and order number (`AURA-YYYY-...`) on every request. There is no `idempotencyKey` field in `orderInputSchema` or in the `Order` model.
* **Why It Is Insufficient**: Flaky mobile networks and rapid multi-taps require server-side deduplication to preserve transactional correctness.
* **Recommended Fix**:
  1. Add an optional/required `idempotencyKey` field to `orderInputSchema` and an `Idempotency-Key` HTTP header.
  2. Add `idempotencyKey String? @unique` to the `Order` model in Prisma.
  3. In `POST /api/orders`, check if an order with the same `idempotencyKey` already exists. If so, return the previously created order payload without re-decrementing inventory.
* **Files Affected**:
  * `server/src/validation.ts`
  * `server/src/routes/public.ts`
  * `prisma/schema.prisma`
  * `src/pages/CheckoutPage.tsx`
  * `src/services/api.ts`
* **Test Required**: Submit two identical checkout requests with the same idempotency key simultaneously; verify exactly one order is created and both calls receive identical responses.
* **Verification Result**: Identified in source; awaiting remediation in Phase E.

---

### 06. Complete Absence of Anti-CSRF Protection for Cookie-Authenticated State Changes

* **Severity**: `CRITICAL`
* **Finding**: The application relies on cookies (`aura_admin_access`, `aura_admin_refresh`) for administrative authentication and sets `sameSite: 'none'` in production (`utils.ts` line 34) without any anti-CSRF tokens or custom request header verification.
* **Attack / Failure Scenario**: An attacker creates a webpage containing an auto-submitting form targeting `https://api.aurastore.com/api/admin/products` or `/api/admin/shipping-settings`. When an authenticated store manager visits the malicious link, the browser includes the administrative cookies, allowing the attacker to alter prices, modify shipping rates, or delete records.
* **Existing Implementation**: `server/src/server.ts` configures cookie parser and CORS credentials, but implements no CSRF token verification middleware.
* **Why It Is Insufficient**: `sameSite: 'none'` sends cookies on all cross-site requests. Standard CORS preflight does not block simple cross-site POST form requests unless custom headers or tokens are enforced.
* **Recommended Fix**:
  1. Use `SameSite: 'lax'` (or `'strict'`) for administrative authentication cookies.
  2. Implement custom header verification (e.g. `X-Requested-With: XMLHttpRequest` or dedicated anti-CSRF token) on all state-changing routes (`POST`, `PUT`, `PATCH`, `DELETE`).
* **Files Affected**:
  * `server/src/server.ts`
  * `server/src/utils.ts`
  * `src/services/api.ts`
* **Test Required**: Send cross-origin state-changing request without the custom CSRF header; verify 403 Forbidden rejection.
* **Verification Result**: Identified in source; awaiting remediation in Phase B/G.

---

### 07. Insecure Multer File Upload Filter Allowing Arbitrary File Extension Injection

* **Severity**: `HIGH`
* **Finding**: File uploads rely solely on the unverified client-provided `file.mimetype` header and extract extensions directly from `file.originalname`, enabling executable or script upload.
* **Attack / Failure Scenario**: An attacker uploads `payload.exe` or `xss.html` while forging the HTTP header `Content-Type: image/png`. Multer's filter checks `['image/jpeg', 'image/png', ...].includes(file.mimetype)`, passes it, and generates a filename using `path.extname(file.originalname).toLowerCase()`. The resulting `.exe` or `.html` file is saved to disk and served publicly at `/uploads/...`.
* **Existing Implementation**: `server/src/routes/admin.ts` (lines 30–37):
  ```ts
  const upload = multer({
    storage: multer.diskStorage({
      destination: uploadRoot,
      filename: (_req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${path.extname(file.originalname).toLowerCase()}`),
    }),
    fileFilter: (_req, file, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype)),
  });
  ```
* **Why It Is Insufficient**: Client-sent MIME types can be spoofed trivially. Preserving user-supplied extensions allows arbitrary file types into the static upload directory.
* **Recommended Fix**:
  1. Verify file magic bytes (signatures) in memory before persisting to disk.
  2. Force server-controlled extensions determined from validated magic bytes (`.jpg`, `.png`, `.webp`), discarding client extensions.
  3. Add `Content-Disposition: inline` and `X-Content-Type-Options: nosniff` headers to the static `/uploads` route.
* **Files Affected**:
  * `server/src/routes/admin.ts`
  * `server/src/server.ts`
* **Test Required**: Upload a text/exe file with forged `Content-Type: image/png`; verify upload is rejected.
* **Verification Result**: Identified in source; awaiting remediation in Phase G.

---

### 08. Admin Privilege Escalation: Admin Can Promote to Super Admin or Delete Final Super Admin

* **Severity**: `HIGH`
* **Finding**: The `/api/admin/users` endpoints allow any `ADMIN` role to create `SUPER_ADMIN` accounts, change their own role to `SUPER_ADMIN`, delete the final `SUPER_ADMIN`, or delete their own active account.
* **Attack / Failure Scenario**: A rogue staff member with `ADMIN` privileges sends a PUT request changing their role to `SUPER_ADMIN`, granting them root administrative authority, and then deletes the primary store owner's account.
* **Existing Implementation**: `server/src/routes/admin.ts` (lines 24–27 and 358–429) allows both `SUPER_ADMIN` and `ADMIN` to invoke all mutation endpoints without role hierarchy or self-deletion guards.
* **Why It Is Insufficient**: Violates the principle of least privilege and lacks protection against lockout of the root administrator.
* **Recommended Fix**:
  1. Restrict `/api/admin/users` modifications (create, update role, delete, toggle status) strictly to `SUPER_ADMIN`.
  2. Prevent staff from deleting or deactivating their own currently logged-in account.
  3. Prevent deactivating or deleting the final active `SUPER_ADMIN` in the database.
* **Files Affected**:
  * `server/src/routes/admin.ts`
  * `server/src/middleware/auth.ts`
* **Test Required**: Attempt updating role to `SUPER_ADMIN` using an `ADMIN` token (verify 403); attempt deleting self (verify 400); attempt deleting final `SUPER_ADMIN` (verify 409).
* **Verification Result**: Identified in source; awaiting remediation in Phase D.

---

### 09. Hardcoded Admin Startup Sync Overwriting Modified Admin Passwords on Server Reboot

* **Severity**: `HIGH`
* **Finding**: `syncAdminAccount()` runs on every server startup, automatically upserting `tech@demo.com` and `admin@aurastore.com` using the environment password (defaulting to `'Tawhid'`).
* **Attack / Failure Scenario**: An administrator changes their password to a secure 30-character passphrase through the portal. A few days later, a deployment or server restart occurs. `syncAdminAccount()` re-hashes the default password `'Tawhid'` and overwrites the administrator's password in the database, reverting to the weak default.
* **Existing Implementation**: In `server/src/server.ts` (lines 65–101), `syncAdminAccount()` executes `prisma.adminUser.upsert({ update: { passwordHash } })` unconditionally.
* **Why It Is Insufficient**: Reverting user password changes upon process restart invalidates credential management security.
* **Recommended Fix**:
  1. In production, only seed the initial admin account if NO active admin exists in the database.
  2. Never overwrite an existing administrator's `passwordHash` during routine startup.
  3. Validate that `ADMIN_PASSWORD` in `.env` is at least 12 characters and disallow weak defaults in production mode.
* **Files Affected**:
  * `server/src/server.ts`
  * `server/src/config.ts`
* **Test Required**: Change admin password via API, trigger `syncAdminAccount()`, verify password hash in database remains unchanged.
* **Verification Result**: Identified in source; awaiting remediation in Phase B.

---

### 10. Missing Order State Machine Enforcement & Missing Stock Restoration on Cancellation

* **Severity**: `HIGH`
* **Finding**: `PATCH /api/admin/orders/:id/status` allows arbitrary status transitions (e.g. `DELIVERED` ➔ `PROCESSING`), and cancelling or refunding an order never restores the inventory deducted at checkout.
* **Attack / Failure Scenario**:
  1. An order is marked `DELIVERED` but an operator accidentally clicks `PROCESSING`, corrupting analytics and triggering duplicate fulfillment.
  2. A customer or admin cancels an order. The stock remains decremented in the `Inventory` table, artificially depleting store stock.
* **Existing Implementation**: In `server/src/routes/admin.ts` (lines 233–238), the route blindly applies `prisma.order.update({ data: parsed.data })`.
* **Why It Is Insufficient**: E-commerce order lifecycles require a strict forward-moving State Machine. Cancellations prior to dispatch must transactionally return reserved stock to inventory.
* **Recommended Fix**:
  1. Define valid transitions:
     * `PENDING` ➔ `CONFIRMED` | `CANCELLED`
     * `CONFIRMED` ➔ `PROCESSING` | `CANCELLED`
     * `PROCESSING` ➔ `PACKED` | `CANCELLED`
     * `PACKED` ➔ `SHIPPED` | `CANCELLED`
     * `SHIPPED` ➔ `DELIVERED` | `CANCELLED`
     * Terminal states (`DELIVERED`, `CANCELLED`, `REFUNDED`) cannot transition back to in-progress states.
  2. When transitioning to `CANCELLED` or `REFUNDED`, execute a database transaction restoring item quantities to `Inventory.stockQuantity` and log an `InventoryAdjustment` of type `RESTOCK`.
* **Files Affected**:
  * `server/src/routes/admin.ts`
* **Test Required**: Attempt transition `DELIVERED` ➔ `PROCESSING` (assert 422); cancel an active order and assert `Inventory.stockQuantity` increases by order item counts.
* **Verification Result**: Identified in source; awaiting remediation in Phase E.

---

### 11. Missing Rate Limiting on Abuse-Sensitive Public Endpoints

* **Severity**: `MEDIUM`
* **Finding**: Only `/api/admin/auth` is protected with rate limiting (40 req / 15 min). All public endpoints (`/api/orders`, `/api/coupons/validate`, `/api/products`, `/api/orders/history`) have zero rate limiting.
* **Attack / Failure Scenario**: Attackers can flood `/api/coupons/validate` with dictionary attacks to discover unannounced promotional codes, or flood `/api/orders` to overwhelm transactional database pool resources.
* **Existing Implementation**: In `server/src/server.ts` (lines 41–43), rate limiting is mounted only on `/api/admin/auth`.
* **Why It Is Insufficient**: Public commerce endpoints must be protected against credential stuffing, coupon brute-forcing, and resource exhaustion.
* **Recommended Fix**: Implement granular rate limits:
  * Checkout (`/api/orders`): 10 requests per 10 minutes per IP.
  * Coupon validation (`/api/coupons/validate`): 20 requests per 15 minutes per IP.
  * General public API: 150 requests per minute per IP.
* **Files Affected**:
  * `server/src/server.ts`
* **Test Required**: Send 25 consecutive coupon validation requests; verify HTTP 429 response with `Retry-After` header.
* **Verification Result**: Identified in source; awaiting remediation in Phase B.

---

### 12. Insecure CORS Configuration Permitting Development Origin in Production Mode

* **Severity**: `MEDIUM`
* **Finding**: `allowedOrigins` hardcodes `'http://localhost:5173'` into CORS configuration even when `SERVER_ENV === 'production'`.
* **Attack / Failure Scenario**: A production deployment inadvertently permits requests originating from local development environments, which could allow local testing scripts to make authenticated calls against production if the user has production cookies set.
* **Existing Implementation**: `server/src/server.ts` line 23:
  `const allowedOrigins = [env.CLIENT_URL, 'http://localhost:5173'].filter(Boolean);`
* **Why It Is Insufficient**: Production origin whitelists must be strictly limited to production domains.
* **Recommended Fix**: In production mode (`isProduction`), omit `http://localhost:5173` from `allowedOrigins` unless explicitly defined in `env.CLIENT_URL`.
* **Files Affected**:
  * `server/src/server.ts`
* **Test Required**: Set `SERVER_ENV=production` and verify `Origin: http://localhost:5173` is rejected by CORS.
* **Verification Result**: Identified in source; awaiting remediation in Phase G.

---

### 13. Customer Accounts and Passwords Managed in Insecure Browser LocalStorage

* **Severity**: `HIGH`
* **Finding**: Customer registration, authentication, profile updates, and credentials exist entirely inside browser `localStorage` (`aurastore_accounts`), storing passwords in plaintext with no backend customer auth endpoints.
* **Attack / Failure Scenario**: Any script running in the browser (or XSS vulnerability) can read plaintext passwords from `localStorage`. A customer logging in on a different computer or browser has no account, no order history, and no saved addresses.
* **Existing Implementation**: `src/context/StoreContext.tsx` handles customer login and registration using `registeredUsers` in `localStorage`. The database `Customer` model has no password hash or auth session support.
* **Why It Is Insufficient**: A real production e-commerce platform requires database-backed customer authentication with bcrypt password hashing and secure token-based sessions.
* **Recommended Fix**:
  1. Add `passwordHash String?`, `active Boolean @default(true)`, and `sessions CustomerSession[]` to `Customer` in `schema.prisma`.
  2. Implement customer authentication routes: `/api/auth/register`, `/api/auth/login`, `/api/auth/me`, `/api/auth/logout`.
  3. Migrate customer authentication in `StoreContext.tsx` from `localStorage` to real API endpoints.
* **Files Affected**:
  * `prisma/schema.prisma`
  * `server/src/routes/auth.ts`
  * `server/src/server.ts`
  * `src/context/StoreContext.tsx`
  * `src/services/api.ts`
* **Test Required**: Register customer via API, verify bcrypt hash in PostgreSQL, log in with valid credentials, verify rejection on incorrect password.
* **Verification Result**: Identified in source; awaiting remediation in Phase C.

---

### 14. Silent Fallback to Local Phantom Orders & Bundled Catalog When Database is Unavailable

* **Severity**: `HIGH`
* **Finding**: If the database or backend API is offline or returns an error, the storefront silently falls back to bundled static products and creates fake "local orders" in browser `localStorage`.
* **Attack / Failure Scenario**: An API outage or database connection limit occurs. A customer places an order. The frontend catches the 500 error, creates a `local-order-...` in `localStorage`, displays a success toast and redirects to `/order-success`. The customer leaves believing their order was placed, but the merchant never receives it, leading to customer disputes and lost revenue.
* **Existing Implementation**: `src/context/StoreContext.tsx` (lines 251–260 and lines 788–838).
* **Why It Is Insufficient**: A production e-commerce platform must never simulate order completion when the authoritative backend failed.
* **Recommended Fix**:
  1. Remove silent fallback order creation in production mode. If checkout fails, display a clear, actionable error: "We were unable to process your order at this time. Your payment was not charged. Please try again."
  2. Provide an explicit development-only environment variable (`VITE_ENABLE_DEMO_FALLBACK`) for isolated frontend testing.
* **Files Affected**:
  * `src/context/StoreContext.tsx`
* **Test Required**: Simulate backend failure during checkout; verify frontend displays explicit error message and does NOT log order as completed.
* **Verification Result**: Identified in source; awaiting remediation in Phase H.

---

### 15. Missing Content-Security-Policy (CSP) and HSTS Production Configuration

* **Severity**: `MEDIUM`
* **Finding**: Helmet is initialized with `{ crossOriginResourcePolicy: { policy: 'cross-origin' } }`, leaving Content-Security-Policy and HTTP Strict Transport Security unconfigured.
* **Attack / Failure Scenario**: Users are vulnerable to clickjacking if framed on external sites, and browser connections can be downgraded to plaintext HTTP without strict HSTS headers.
* **Existing Implementation**: `server/src/server.ts` line 21.
* **Why It Is Insufficient**: Modern production security requires tuned CSP and HSTS headers.
* **Recommended Fix**: Configure Helmet with:
  * Strict `contentSecurityPolicy` allowing trusted font/image origins (`https://images.unsplash.com`, `https://api.dicebear.com`).
  * `strictTransportSecurity` with `maxAge: 31536000, includeSubDomains: true, preload: true` in production.
  * `frameguard: { action: 'deny' }`.
* **Files Affected**:
  * `server/src/server.ts`
* **Test Required**: Inspect response headers on production build; verify CSP, HSTS, and X-Frame-Options are present.
* **Verification Result**: Identified in source; awaiting remediation in Phase G.

---

### 16. Admin Staff Management Page (`/admin/users`) Reads/Writes LocalStorage Instead of Database

* **Severity**: `MEDIUM`
* **Finding**: The admin route `/admin/users` renders `src/Users/UsersPage.tsx`, which reads and writes to browser `localStorage` using `src/Users/userStorage.ts`. It does not manage real administrative team accounts in PostgreSQL.
* **Attack / Failure Scenario**: An administrator creates a staff account on their laptop. The account only exists in that administrator's browser cache. The new staff member cannot log in from any other computer.
* **Existing Implementation**: `src/Users/UsersPage.tsx` imports from `userStorage.ts` instead of `adminApi.users()`.
* **Why It Is Insufficient**: Administrative operations must manage real database records, not browser storage.
* **Recommended Fix**: Refactor `UsersPage.tsx` to communicate exclusively with the backend `/api/admin/users` endpoints via `adminApi`.
* **Files Affected**:
  * `src/Users/UsersPage.tsx`
  * `src/services/api.ts`
* **Test Required**: Add a staff user in `/admin/users`; verify the user is inserted into the PostgreSQL `AdminUser` table.
* **Verification Result**: Identified in source; awaiting remediation in Phase I.

---

### 17. Product Reviews Stored Only in Client State with Unverified "Verified Buyer" Badges

* **Severity**: `MEDIUM`
* **Finding**: Customer reviews are stored in temporary React component state and lost on page refresh. The "Verified Purchase" tag is computed in client JavaScript without server verification.
* **Attack / Failure Scenario**: Any visitor can submit a fake review with an inflated 5-star rating, and the client JavaScript tags it as verified purchase if an order exists in `localStorage`.
* **Existing Implementation**: `src/context/StoreContext.tsx` lines 343–382 updates in-memory `products` array. There is no `Review` model in `prisma/schema.prisma`.
* **Why It Is Insufficient**: Reviews must be persistent in PostgreSQL, and verified purchase status must be cryptographically validated server-side by checking completed orders.
* **Recommended Fix**:
  1. Add a `ProductReview` model in `schema.prisma` with `rating`, `comment`, `verifiedPurchase`, `customerId`, `productId`.
  2. Implement `POST /api/products/:id/reviews` with server-side check verifying whether the customer has a `DELIVERED` order containing the product.
* **Files Affected**:
  * `prisma/schema.prisma`
  * `server/src/routes/public.ts`
  * `src/context/StoreContext.tsx`
* **Test Required**: Submit review as a user who has not purchased the item; verify `verifiedPurchase` is false; reload page and verify review persists.
* **Verification Result**: Identified in source; awaiting remediation in Phase H.

---

### 18. Client-Side Floating Point Drift in Tax and Financial Calculations

* **Severity**: `LOW`
* **Finding**: JavaScript floating point arithmetic (`Math.round(...) * Number(taxRate)`) is used in several components and endpoints, creating potential rounding drifts between client summaries and backend decimals.
* **Attack / Failure Scenario**: On fractional order subtotals, rounding differences of ৳0.50 to ৳1.00 can cause client display totals to diverge from the final server order record.
* **Existing Implementation**: `server/src/routes/public.ts` line 212 and `src/utils/formatters.ts`.
* **Why It Is Insufficient**: Financial systems require consistent integer/half-up decimal rounding.
* **Recommended Fix**: Centralize financial math in a shared utility using integer paisa/cents or standardized decimal rounding rules.
* **Files Affected**:
  * `server/src/shipping.ts`
  * `server/src/routes/public.ts`
  * `src/utils/formatters.ts`
* **Test Required**: Test order total calculation on complex discount/tax combinations; verify exact cent/paisa matching between client and server.
* **Verification Result**: Identified in source; awaiting remediation in Phase E.

---

## Conclusion & Roadmap to Production Readiness

With Phase 0 complete, the repository has been thoroughly cataloged and all 18 vulnerabilities and architectural gaps have been documented with concrete reproduction scenarios and remediation plans.
