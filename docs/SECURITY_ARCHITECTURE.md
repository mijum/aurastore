# AuraStore — Security Architecture Specification

## Overview
AuraStore is a multi-tier e-commerce application comprising an Express 5 TypeScript backend, React 18 frontend, and PostgreSQL database managed via Prisma ORM. This document describes the security architecture, threat model mitigations, authentication mechanisms, authorization rules, and session lifecycle.

---

## 1. Authentication Architecture

### 1.1 Customer Authentication
- **Storage**: Real PostgreSQL `Customer` records with standard `id`, `name`, `email`, `phone`, `passwordHash`, `active`, `createdAt`, and `updatedAt`.
- **Password Security**: Passwords hashed using `bcrypt` with cost factor 12. Plaintext passwords are never stored or logged.
- **Session Tokens**: Short-lived JWT access tokens (15-minute validity) signed with `CUSTOMER_JWT_SECRET`.
- **Refresh Tokens & Sessions**: 
  - Stored in database table `CustomerSession`.
  - Raw tokens are never stored in the database; only deterministic cryptographic hashes (`SHA-256`) are persisted (`refreshTokenHash`).
  - Refresh tokens are rotated upon each use.
  - Token reuse detection is enforced: if an already-revoked or non-matching session token is presented, the session is invalidated immediately.
- **Cookie Security**:
  - `aura_customer_access`: HttpOnly, SameSite=Lax, Secure in production, 15-minute maxAge.
  - `aura_customer_refresh`: HttpOnly, SameSite=Lax, Secure in production, 30-day maxAge.
  - No customer access or refresh tokens are ever exposed to JavaScript or saved in browser `localStorage`.

### 1.2 Administrative Staff Authentication
- **Storage**: PostgreSQL `AdminUser` records with `role` (`SUPER_ADMIN`, `ADMIN`, `MANAGER`).
- **Startup Protection**: `syncAdminAccount()` preserves existing production passwords and role status. Default seed logic runs only on clean, uninitialized environments when explicitly configured via environment variables.
- **Tokens & Cookies**:
  - `aura_admin_token`: HttpOnly, SameSite=Lax, Secure in production.
  - Admin tokens are signed with `ADMIN_JWT_SECRET` and distinct payload schema (`role`, `adminId`).
  - Cross-tenant rejection: Admin tokens presented to customer endpoints or vice-versa are rejected with HTTP 401.

---

## 2. Authorization & RBAC

### 2.1 Role Definitions
- **SUPER_ADMIN**: Full system authority including staff creation, role assignment, system settings, and destructive audit capabilities.
- **ADMIN**: Operational catalog management, category configuration, inventory adjustments, and order state advancement.
- **MANAGER**: Read-only oversight. All mutating routes (`POST`, `PUT`, `PATCH`, `DELETE`) return HTTP 403 Forbidden.

### 2.2 Super Admin Safety Invariants
- **Self-Demotion / Role Mutation**: Staff members cannot elevate their own permissions or alter their own roles.
- **Self-Deletion / Self-Deactivation**: A logged-in administrator cannot delete or deactivate their own account.
- **Final Super Admin Protection**: System strictly prohibits deleting or deactivating the last active `SUPER_ADMIN` in the database.
- **Server-Side Enforcement**: All checks are enforced in Express route controllers and middleware (`requireSuperAdmin`, `requireRole`), independent of frontend UI state.

---

## 3. Cross-Site Request Forgery (CSRF) Defense

- **Strategy**: Cryptographic Double-Submit Cookie Pattern with origin verification.
- **Cookie**: `aura_csrf_token`, signed/generated via `crypto.randomUUID()`, `SameSite=Lax`, `Path=/`.
- **Header Requirement**: Mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) authenticated via cookies must supply the exact matching value in the `x-csrf-token` request header.
- **Exemptions**: Safe idempotent HTTP methods (`GET`, `HEAD`, `OPTIONS`) and server-to-server webhook endpoints verified by cryptographic signatures (e.g. `/api/payments/webhook`).

---

## 4. Financial & Product Data Isolation (DTO Boundary)

- **Public DTO Serializer**: `publicProductDto()` enforces strict separation between public storefront data and internal inventory/financial metadata.
- **Omitted Public Fields**:
  - `costPrice` (supplier wholesale cost)
  - `internalNotes` (vendor/supplier notes)
  - `reservedQuantity` / `lowStockThreshold` (internal warehouse thresholds)
  - Security audit metadata
- **Public Stock Exposure**: Computed as a sanitized non-negative integer `stock` rather than raw inventory database records.
- **Admin Endpoints**: Only authenticated admin routes return `costPrice` and operational stock levels.

---

## 5. File Uploads & Server-Side Request Forgery (SSRF)

### 5.1 File Upload Security
- **MIME & Magic Bytes**: Validates file binary signatures (magic bytes) for JPEG (`FF D8 FF`), PNG (`89 50 4E 47`), and WEBP (`RIFF....WEBP`).
- **SVG Disabled**: SVG uploads are explicitly rejected to prevent embedded JavaScript (Stored XSS).
- **Filesystem Traversal**: User-provided filenames are discarded; unique random UUIDs (`randomUUID()`) are assigned server-side.

### 5.2 SSRF Protection (`server/src/ssrf.ts`)
- **Blocked Ranges**:
  - `127.0.0.0/8` (Loopback)
  - `::1` (IPv6 Loopback)
  - `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` (RFC 1918 Private Networks)
  - `169.254.0.0/16` & `169.254.169.254` (Link-Local & Cloud Metadata Services)
  - `fc00::/7`, `fe80::/10` (IPv6 Unique Local & Link-Local)
- **Protocols**: Only `http:` and `https:` schemes allowed. `file:`, `ftp:`, `gopher:`, etc. are blocked.

---

## 6. Security Headers & Observability

- **Helmet**:
  - Content Security Policy (`CSP`) restricting script, style, and frame sources.
  - HTTP Strict Transport Security (`HSTS`) with `maxAge: 31536000`, `includeSubDomains`, `preload`.
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
- **Correlation ID**: Every HTTP request receives an `x-request-id` header passed into structured log events.
- **Sanitized Logging**: Passwords, refresh tokens, auth headers, credit card data, and full stack traces are redacted from logs.
