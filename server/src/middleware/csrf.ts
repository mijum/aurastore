import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { isProduction } from '../config.js';
import { fail } from '../utils.js';

export const CSRF_COOKIE_NAME = 'aura_csrf_token';
export const CSRF_HEADER_NAME = 'x-csrf-token';

export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function setCsrfCookie(res: Response, token: string) {
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false,
    secure: isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function csrfProtection(req: Request, res: Response, next: NextFunction) {
  let cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  if (!cookieToken) {
    cookieToken = generateCsrfToken();
    setCsrfCookie(res, cookieToken);
  }

  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  if (safeMethods.includes(req.method)) {
    return next();
  }

  const headerToken = (req.headers[CSRF_HEADER_NAME] || req.headers['x-aura-csrf-token']) as string | undefined;

  const hasAuthCookies = Boolean(
    req.cookies?.aura_admin_access ||
    req.cookies?.aura_admin_refresh ||
    req.cookies?.aura_customer_access ||
    req.cookies?.aura_customer_refresh
  );

  // Require CSRF token on cookie-authenticated requests and mutating actions
  if (hasAuthCookies || req.path.startsWith('/api/admin') || req.path === '/api/orders' || req.path.startsWith('/api/auth')) {
    if (!headerToken || !cookieToken || headerToken !== cookieToken) {
      return fail(res, 'Invalid or missing CSRF token', 403);
    }
  }

  return next();
}
