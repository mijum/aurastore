import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { AdminRole } from '../../../generated/prisma/client.js';
import { env } from '../config.js';
import type { AdminClaims, CustomerClaims } from '../types.js';
import { fail } from '../utils.js';

export const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
  const header = req.headers?.authorization;
  const bearerToken = header && header.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
  const token = req.cookies?.aura_admin_access || bearerToken;
  if (!token) return fail(res, 'Administrator authentication required', 401);
  try {
    const claims = jwt.verify(token, env.JWT_ACCESS_SECRET) as AdminClaims;
    if (claims.type !== 'access') return fail(res, 'Invalid administrator session', 401);
    req.admin = claims;
    next();
  } catch {
    return fail(res, 'Administrator session expired', 401);
  }
};

/** Reads a staff session if there is one; used where staff see more (the draft storefront) but anyone may call. */
export const optionalAdmin = (req: Request, _res: Response, next: NextFunction) => {
  const token = req.cookies?.aura_admin_access;
  if (!token) return next();
  try {
    const claims = jwt.verify(token, env.JWT_ACCESS_SECRET) as AdminClaims;
    if (claims.type === 'access') req.admin = claims;
  } catch {
    // Expired or invalid: carry on as a shopper
  }
  next();
};

export const requireRole = (...roles: AdminRole[]) =>
  (req: Request, res: Response, next: NextFunction) => {
    if (!req.admin || !roles.includes(req.admin.role)) return fail(res, 'Insufficient permissions', 403);
    next();
  };

export const requireCustomer = (req: Request, res: Response, next: NextFunction) => {
  const header = req.headers?.authorization;
  const bearerToken = header && header.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
  const token = req.cookies?.aura_customer_access || bearerToken;
  if (!token) return fail(res, 'Customer authentication required', 401);
  try {
    const claims = jwt.verify(token, env.JWT_ACCESS_SECRET) as CustomerClaims;
    if (claims.type !== 'customer_access') return fail(res, 'Invalid customer session', 401);
    req.customer = claims;
    next();
  } catch {
    return fail(res, 'Customer session expired', 401);
  }
};

export const optionalCustomer = (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers?.authorization;
  const bearerToken = header && header.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
  const token = req.cookies?.aura_customer_access || bearerToken;
  if (!token) return next();
  try {
    const claims = jwt.verify(token, env.JWT_ACCESS_SECRET) as CustomerClaims;
    if (claims.type === 'customer_access') {
      req.customer = claims;
    }
  } catch {
    // Session token invalid or expired; continue as guest
  }
  next();
};
