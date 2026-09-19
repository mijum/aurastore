# AuraStore — Production Security Architecture & Verification Report

## 1. Overview
This report details the security controls, threat mitigations, cryptographic standards, and validation boundaries implemented across the AuraStore platform.

---

## 2. Subsystem Security Specifications

### 2.1 Customer Authentication & Session Management
- **Password Protection**: Passwords hashed with `bcryptjs` using 12 salt rounds. Plaintext passwords never touch database or logs.
- **Access Tokens**: Short-lived (15 minutes) signed JSON Web Tokens stored in `aura_customer_access` HttpOnly, SameSite=Lax cookie.
- **Refresh Tokens**: Cryptographically random 30-day tokens stored as SHA-256 hex digests (`refreshTokenHash`) in `CustomerSession` table.
- **Session Revocation & Reuse Detection**: If an expired or previously revoked refresh token is presented, the server revokes all sessions belonging to that customer immediately.
- **Zero LocalStorage Tokens**: Authentication tokens are strictly kept out of browser `localStorage`.

### 2.2 Server-Side Authorization & RBAC
- **Roles**: `SUPER_ADMIN`, `ADMIN`, `MANAGER`.
- **Manager Read-Only**: `MANAGER` role is blocked from executing mutations (`POST`, `PUT`, `PATCH`, `DELETE` return 403).
- **Safety Invariants**:
  - Staff users cannot alter their own roles or elevate permissions.
  - Staff users cannot delete or deactivate their own accounts.
  - The final active `SUPER_ADMIN` in the database cannot be deleted or deactivated.
- **IDOR Protection**: Order history and customer account queries are scoped strictly to the authenticated customer identity extracted from the verified session cookie.

### 2.3 Cross-Site Request Forgery (CSRF) Defense
- **Pattern**: Double-Submit Cookie pattern implemented in [`server/src/middleware/csrf.ts`](file:///c:/Users/Tawhid%20Namikaze/Desktop/E-comm/Exmpl-4/server/src/middleware/csrf.ts).
- **Cookie**: `aura_csrf_token` issued on GET requests with `SameSite=Lax`, `Path=/`.
- **Header**: Mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) authenticated via cookies must supply the matching `x-csrf-token` header.

### 2.4 CORS & Request Isolation
- **Origin Validation**: Production configuration strictly allows explicit domains defined in `CLIENT_URL` (e.g. `https://aurastore.com`). Wildcards (`*`) are disallowed for credentialed requests.
- **Security Headers**: Helmet configured with CSP, HSTS (`maxAge: 31536000`), `noSniff`, `DENY` frameguard, and strict referrer policies.

### 2.5 Server-Side Request Forgery (SSRF) Defense
- **Parser**: [`server/src/ssrf.ts`](file:///c:/Users/Tawhid%20Namikaze/Desktop/E-comm/Exmpl-4/server/src/ssrf.ts) resolves destination IP before fetching remote image imports.
- **Blocked Ranges**: Loopback (`127.0.0.0/8`, `::1`), RFC 1918 private subnets (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), AWS/GCP cloud metadata (`169.254.169.254`), IPv6 link-local/unique-local, and non-HTTP protocols.

### 2.6 Upload Security & Magic Bytes
- **Signature Inspection**: Multer buffer inspection validates binary signatures:
  - JPEG: `FF D8 FF`
  - PNG: `89 50 4E 47`
  - WebP: `RIFF....WEBP`
- **SVG Disabled**: SVG uploads are rejected to eliminate Stored XSS vectors.
- **Fail-Closed**: If cloud storage upload fails in production, the API returns HTTP 502 with request ID and does not silently fall back to local disk.

### 2.7 Payment Verification & Commercial Integrity
- **Untrusted Client Data**: Frontend cannot set `paymentStatus = PAID`. Order subtotals, VAT, shipping, and discounts are computed authoritatively on the server.
- **Digital Gateways**: Webhooks require signature verification, exact amount matching, currency check (`BDT`), transaction ID deduplication, and order idempotency.

---

## 3. Security Verification Matrix

| Vulnerability Vector | Mitigation Mechanism | Verification Test | Status |
|---|---|---|---|
| **Wholesale Price Leak** | Public Product DTO strips `costPrice` | `tests/product_security.test.mjs` | **PASS** |
| **Order History IDOR** | Auth cookie scoping | `tests/customer_auth.test.mjs` | **PASS** |
| **CSRF Attacks** | Double-Submit Cookie + Header | `tests/csrf.test.mjs` | **PASS** |
| **Admin Privilege Escalation** | Server RBAC + Super Admin protection | `tests/admin_safety.test.mjs` | **PASS** |
| **Inventory Oversell Race** | Atomic conditional decrement in PostgreSQL | `tests/concurrency.test.mjs` | **PASS** |
| **Coupon Over-Redemption** | Atomic conditional usage increment | `tests/concurrency.test.mjs` | **PASS** |
| **Duplicate Order Creation** | Unique index on `Order.idempotencyKey` | `tests/concurrency.test.mjs` | **PASS** |
| **SSRF via URL Import** | IP resolution & private range blocking | `tests/ssrf.test.mjs` | **PASS** |
| **Malicious File Upload** | Binary magic byte verification | `tests/storage.test.mjs` | **PASS** |
| **Storage Orphan Leak** | Transaction compensation cleanup | `tests/storage.test.mjs` | **PASS** |
| **Silent Production Fallback** | Explicit fail-closed error handling | `tests/storage.test.mjs` | **PASS** |
