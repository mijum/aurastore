import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { ZodError } from 'zod';
import { env, isProduction } from './config.js';
import { prisma } from './db.js';
import { requireAdmin } from './middleware/auth.js';
import { adminRouter } from './routes/admin.js';
import { authRouter } from './routes/auth.js';
import { customerAuthRouter } from './routes/customerAuth.js';
import { publicRouter } from './routes/public.js';
import { storefrontPublicRouter } from './routes/storefront.js';
import { csrfProtection, CSRF_COOKIE_NAME, generateCsrfToken, setCsrfCookie } from './middleware/csrf.js';
import bcrypt from 'bcryptjs';
import { AdminRole } from '../../generated/prisma/client.js';
import { fail, ok } from './utils.js';
import { adminPasswordProblem } from './adminBootstrap.js';

const app = express();
app.set('trust proxy', 1);

// Security Headers via Helmet
const connectSrc = ["'self'", env.CLIENT_URL, !isProduction && 'http://localhost:5173'].filter(Boolean) as string[];
const cspDirectives = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'", "'unsafe-inline'"],
  styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
  imgSrc: ["'self'", 'data:', 'blob:', 'https:', 'http:'],
  connectSrc,
  // Same-site frames only: the Storefront Studio previews the store in a frame. Other sites still can't frame it.
  frameSrc: ["'self'"],
  frameAncestors: ["'self'"],
  objectSrc: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
};
app.use(
  helmet({
    contentSecurityPolicy: { directives: cspDirectives },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    hsts: isProduction ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
    frameguard: { action: 'sameorigin' },
    noSniff: true,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  })
);

// Admin pages only: the Media Studio removes backgrounds in the browser, which needs WebAssembly, the
// library's generated code (new Function, blob: modules) and the AI model files from img.ly. Shoppers keep the policy above.
const IMGLY_ASSETS = 'https://staticimgly.com';
app.use(
  '/admin',
  helmet.contentSecurityPolicy({
    directives: {
      ...cspDirectives,
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'", 'blob:', IMGLY_ASSETS],
      connectSrc: [...connectSrc, 'blob:', IMGLY_ASSETS],
      workerSrc: ["'self'", 'blob:'],
    },
  })
);

// Observability: Request correlation ID & access logging
app.use((req, res, next) => {
  const requestId = (req.headers['x-request-id'] as string) || crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('x-request-id', requestId);

  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    if (req.path !== '/api/health') {
      const timestamp = new Date().toISOString();
      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      console.log(`[${timestamp}] [req:${requestId}] ${req.method} ${req.path} ${res.statusCode} ${duration}ms - IP:${ip}`);
    }
  });
  next();
});

// CORS Configuration
const allowedOrigins = [env.CLIENT_URL, !isProduction && 'http://localhost:5173'].filter(Boolean) as string[];
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-csrf-token', 'x-idempotency-key', 'x-request-id'],
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());
app.use('/uploads', express.static(path.resolve(env.UPLOAD_DIR), { maxAge: env.SERVER_ENV === 'production' ? '7d' : 0 }));

// CSRF Protection
app.use(csrfProtection);

// CSRF Token retrieval endpoint
app.get('/api/csrf-token', (req, res) => {
  let token = (req as any).csrfToken || req.cookies?.[CSRF_COOKIE_NAME];
  if (!token) {
    token = generateCsrfToken();
    setCsrfCookie(res, token);
  }
  return ok(res, { csrfToken: token }, 'CSRF token initialized');
});

// Rate Limiters
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many authentication attempts. Please try again later.' },
});

const apiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  limit: 240,
  standardHeaders: true,
  legacyHeaders: false,
});

// Routes
app.use('/api/admin/auth', authLimiter, authRouter);
app.use('/api/auth', authLimiter, customerAuthRouter);
app.use('/api/admin', requireAdmin, adminRouter);
app.use('/api', apiLimiter, storefrontPublicRouter, publicRouter);

app.get('/api/health', async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  return ok(res, { database: 'connected', timestamp: new Date().toISOString() }, 'AuraStore API is healthy');
});

app.use('/api', (_req, res) => fail(res, 'API route not found', 404));

const distPath = path.resolve('dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('{*splat}', (_req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

// Global safe error handler - NEVER leak stack traces
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof ZodError) return fail(res, 'Invalid request parameters', 422, error.flatten());
  if (!isProduction) {
    console.error(error);
  } else {
    console.error('[Error]', error instanceof Error ? error.message : 'Unknown error');
  }
  return fail(res, 'An unexpected server error occurred', 500);
});

export async function syncAdminAccount() {
  const adminEmail = env.ADMIN_EMAIL.trim().toLowerCase();
  const adminName = env.ADMIN_NAME;

  try {
    const existingAdminCount = await prisma.adminUser.count();
    const existingAdmin = existingAdminCount === 0 ? null : await prisma.adminUser.findUnique({ where: { email: adminEmail } });
    if (existingAdmin) {
      console.log(`[Auth] Administrator account already exists for ${adminEmail}; credentials preserved.`);
      return;
    }

    const problem = adminPasswordProblem(env.ADMIN_PASSWORD);
    if (problem) {
      console.warn(`[Auth] No administrator created for ${adminEmail}: ${problem}.`);
      return;
    }
    const passwordHash = await bcrypt.hash(env.ADMIN_PASSWORD!, 12);
    await prisma.adminUser.create({
      data: {
        name: adminName,
        email: adminEmail,
        passwordHash,
        role: AdminRole.SUPER_ADMIN,
        active: true,
      },
    });
    console.log(
      existingAdminCount === 0
        ? `[Auth] Initial root administrator created for ${adminEmail}`
        : `[Auth] Administrator account provisioned for ${adminEmail}`
    );
  } catch (err) {
    console.error('[Auth] Notice: Could not sync admin credentials on startup:', err);
  }
}

const server = app.listen(env.PORT, () => {
  console.log(`AuraStore API listening on http://localhost:${env.PORT}`);
  void syncAdminAccount();
});
const shutdown = async () => {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
