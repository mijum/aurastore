# AuraStore — Production Deployment & Operations Guide

## 1. Overview
AuraStore is deployed as a single or multi-service architecture comprising:
1. **Frontend**: Static SPA (Vite + React 18) served via CDN, Nginx, or Express static handler.
2. **Backend**: Node.js Express 5 TypeScript server.
3. **Database**: PostgreSQL with connection pooling.

---

## 2. Production Environment Checklist

Before launching in production, verify that all mandatory environment variables are set and that no default placeholder secrets remain:

| Variable | Required | Description | Example / Note |
|---|---|---|---|
| `NODE_ENV` | Yes | Runtime environment | `production` |
| `PORT` | Yes | Express listen port | `4000` |
| `DATABASE_URL` | Yes | PostgreSQL connection string with SSL | `postgresql://user:pass@host/db?sslmode=require` |
| `ADMIN_JWT_SECRET` | Yes | Cryptographic secret for admin tokens | Minimum 64 random characters |
| `CUSTOMER_JWT_SECRET` | Yes | Cryptographic secret for customer tokens | Minimum 64 random characters |
| `CUSTOMER_REFRESH_SECRET`| Yes | Cryptographic secret for refresh tokens | Minimum 64 random characters |
| `COOKIE_DOMAIN` | Optional | Domain for auth cookies | e.g. `.aurastore.com` |
| `CORS_ORIGIN` | Yes | Explicit client origin allowlist | `https://aurastore.com,https://admin.aurastore.com` |
| `TRUST_PROXY` | Yes | Express trust proxy setting | `1` or `loopback, linklocal, uniquelocal` |
| `ADMIN_EMAIL` | Optional | Initial Super Admin seed email | Used ONLY when DB is unseeded |
| `ADMIN_PASSWORD` | Optional | Initial Super Admin seed password | Used ONLY when DB is unseeded |

> [!WARNING]
> In production, leaving `ADMIN_JWT_SECRET` or `CUSTOMER_JWT_SECRET` undefined will cause server initialization to abort immediately. Never use fallback dev secrets in production.

---

## 3. Build & Release Sequence

### Step 1: Install Dependencies
```bash
npm ci --production=false
```

### Step 2: Apply Database Migrations
```bash
npx prisma migrate deploy
```

### Step 3: Compile Server & Bundle Client
```bash
npm run build
```
This script executes:
1. `npm run prisma:generate` (Generates Prisma Client types)
2. `npm run build:server` (Compiles TypeScript server to `server/dist`)
3. `tsc` (Type-checks React client code)
4. `vite build` (Bundles frontend into `dist/`)

### Step 4: Start Production Server
```bash
NODE_ENV=production node server/dist/server.js
```

---

## 4. Health Checks & Monitoring

- **Liveness & Readiness**:
  - `GET /health` returns `{ status: "ok", timestamp: "..." }` and verifies database connectivity via `prisma.$queryRaw\`SELECT 1\``.
- **Process Management**:
  - Use PM2, Docker, or Kubernetes Pods with restart policies on failure.
  - Recommended PM2 command:
    ```bash
    pm2 start server/dist/server.js --name "aurastore-api" -i max
    ```

---

## 5. Security & Reverse Proxy Configuration

When hosting behind Cloudflare, Nginx, or AWS ALB:
1. Ensure TLS 1.3 termination at the proxy.
2. Forward `X-Forwarded-For`, `X-Forwarded-Proto`, and `X-Request-Id` headers.
3. Configure rate limits at the edge (Cloudflare WAF) to complement Express rate limiters.
4. Set `SameSite=Lax` and `Secure=true` on all cookies (automatic when `NODE_ENV=production`).
