import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../db.js';
import { env } from '../config.js';
import { requireCustomer } from '../middleware/auth.js';
import type { CustomerClaims } from '../types.js';
import {
  clearCustomerAuthCookies,
  createCustomerAccessToken,
  createCustomerRefreshToken,
  fail,
  hashToken,
  ok,
  setCustomerAuthCookies,
} from '../utils.js';

export const customerAuthRouter = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters'),
  email: z.string().trim().email('Invalid email address').toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  phone: z.string().trim().optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email('Invalid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

// POST /api/auth/register
customerAuthRouter.post('/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Invalid registration details', 422, parsed.error.flatten());
  const { name, email, password, phone } = parsed.data;

  const existing = await prisma.customer.findUnique({ where: { email } });
  if (existing && existing.passwordHash) {
    return fail(res, 'An account with this email address already exists', 409);
  }

  const passwordHash = await bcrypt.hash(password, 12);

  let customer;
  if (existing) {
    customer = await prisma.customer.update({
      where: { id: existing.id },
      data: { name, passwordHash, phone: phone || existing.phone, active: true },
    });
  } else {
    customer = await prisma.customer.create({
      data: { name, email, passwordHash, phone, active: true },
    });
  }

  const accessToken = createCustomerAccessToken(customer);
  const placeholderHash = hashToken(`${customer.id}:${Date.now()}:${Math.random()}`);
  const session = await prisma.customerSession.create({
    data: {
      customerId: customer.id,
      refreshTokenHash: placeholderHash,
      expiresAt: new Date(Date.now() + 14 * 86400000),
    },
  });

  const refreshToken = createCustomerRefreshToken(customer, session.id);
  await prisma.customerSession.update({
    where: { id: session.id },
    data: { refreshTokenHash: hashToken(refreshToken) },
  });

  setCustomerAuthCookies(res, accessToken, refreshToken);
  return ok(
    res,
    {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      createdAt: customer.createdAt,
    },
    'Registered successfully',
    201
  );
});

// POST /api/auth/login
customerAuthRouter.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Email and password are required', 422);
  const { email, password } = parsed.data;

  const customer = await prisma.customer.findUnique({ where: { email } });
  if (!customer || !customer.active || !customer.passwordHash) {
    return fail(res, 'Invalid email or password', 401);
  }

  const match = await bcrypt.compare(password, customer.passwordHash);
  if (!match) {
    return fail(res, 'Invalid email or password', 401);
  }

  const accessToken = createCustomerAccessToken(customer);
  const placeholderHash = hashToken(`${customer.id}:${Date.now()}:${Math.random()}`);
  const session = await prisma.customerSession.create({
    data: {
      customerId: customer.id,
      refreshTokenHash: placeholderHash,
      expiresAt: new Date(Date.now() + 14 * 86400000),
    },
  });

  const refreshToken = createCustomerRefreshToken(customer, session.id);
  await prisma.customerSession.update({
    where: { id: session.id },
    data: { refreshTokenHash: hashToken(refreshToken) },
  });

  setCustomerAuthCookies(res, accessToken, refreshToken);
  return ok(
    res,
    {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      createdAt: customer.createdAt,
    },
    'Signed in successfully'
  );
});

// GET /api/auth/me
customerAuthRouter.get('/me', requireCustomer, async (req, res) => {
  const customer = await prisma.customer.findUnique({
    where: { id: req.customer!.sub },
    select: { id: true, name: true, email: true, phone: true, active: true, createdAt: true },
  });
  if (!customer || !customer.active) return fail(res, 'Account unavailable or deactivated', 401);
  return ok(res, customer);
});

// POST /api/auth/refresh
customerAuthRouter.post('/refresh', async (req, res) => {
  const token = req.cookies?.aura_customer_refresh;
  if (!token) return fail(res, 'Customer refresh session required', 401);

  try {
    const claims = jwt.verify(token, env.JWT_REFRESH_SECRET) as CustomerClaims;
    if (claims.type !== 'customer_refresh' || !claims.sessionId) {
      clearCustomerAuthCookies(res);
      return fail(res, 'Invalid refresh session', 401);
    }

    const session = await prisma.customerSession.findUnique({
      where: { id: claims.sessionId },
      include: { customer: true },
    });

    // Reuse detection: If session revoked or hash mismatch, revoke all sessions for this customer
    if (!session || session.revokedAt != null || session.refreshTokenHash !== hashToken(token)) {
      if (session?.customerId) {
        await prisma.customerSession.updateMany({
          where: { customerId: session.customerId },
          data: { revokedAt: new Date() },
        });
      }
      clearCustomerAuthCookies(res);
      return fail(res, 'Refresh session compromised or revoked. Please sign in again.', 401);
    }

    if (session.expiresAt < new Date() || !session.customer.active) {
      await prisma.customerSession.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });
      clearCustomerAuthCookies(res);
      return fail(res, 'Refresh session expired', 401);
    }

    // Token rotation
    const nextAccess = createCustomerAccessToken(session.customer);
    const nextRefresh = createCustomerRefreshToken(session.customer, session.id);
    await prisma.customerSession.update({
      where: { id: session.id },
      data: { refreshTokenHash: hashToken(nextRefresh) },
    });

    setCustomerAuthCookies(res, nextAccess, nextRefresh);
    return ok(res, {
      id: session.customer.id,
      name: session.customer.name,
      email: session.customer.email,
    }, 'Session refreshed');
  } catch {
    clearCustomerAuthCookies(res);
    return fail(res, 'Refresh session expired or invalid', 401);
  }
});

// POST /api/auth/logout
customerAuthRouter.post('/logout', async (req, res) => {
  const token = req.cookies?.aura_customer_refresh;
  if (token) {
    await prisma.customerSession.updateMany({
      where: { refreshTokenHash: hashToken(token) },
      data: { revokedAt: new Date() },
    });
  }
  clearCustomerAuthCookies(res);
  return ok(res, null, 'Signed out successfully');
});

// POST /api/auth/logout-all
customerAuthRouter.post('/logout-all', requireCustomer, async (req, res) => {
  await prisma.customerSession.updateMany({
    where: { customerId: req.customer!.sub },
    data: { revokedAt: new Date() },
  });
  clearCustomerAuthCookies(res);
  return ok(res, null, 'All sessions revoked successfully');
});

// POST /api/auth/change-password
customerAuthRouter.post('/change-password', requireCustomer, async (req, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Invalid password request', 422, parsed.error.flatten());
  const { currentPassword, newPassword } = parsed.data;

  const customer = await prisma.customer.findUnique({ where: { id: req.customer!.sub } });
  if (!customer || !customer.passwordHash) return fail(res, 'Account not found', 404);

  const match = await bcrypt.compare(currentPassword, customer.passwordHash);
  if (!match) return fail(res, 'Incorrect current password', 400);

  const newHash = await bcrypt.hash(newPassword, 12);
  await prisma.customer.update({
    where: { id: customer.id },
    data: { passwordHash: newHash },
  });

  // Revoke all existing sessions so old tokens cannot be used
  await prisma.customerSession.updateMany({
    where: { customerId: customer.id },
    data: { revokedAt: new Date() },
  });

  // Issue fresh session for current client
  const accessToken = createCustomerAccessToken(customer);
  const placeholderHash = hashToken(`${customer.id}:${Date.now()}:${Math.random()}`);
  const session = await prisma.customerSession.create({
    data: {
      customerId: customer.id,
      refreshTokenHash: placeholderHash,
      expiresAt: new Date(Date.now() + 14 * 86400000),
    },
  });
  const refreshToken = createCustomerRefreshToken(customer, session.id);
  await prisma.customerSession.update({
    where: { id: session.id },
    data: { refreshTokenHash: hashToken(refreshToken) },
  });

  setCustomerAuthCookies(res, accessToken, refreshToken);
  return ok(res, null, 'Password updated successfully');
});
