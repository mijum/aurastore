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
    sameSite: isProduction ? 'none' : 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function csrfProtection(req: Request, res: Response, next: NextFunction) {
  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  const incomingCookieToken = req.cookies?.[CSRF_COOKIE_NAME];

  if (safeMethods.includes(req.method)) {
    if (!incomingCookieToken) {
      const newToken = generateCsrfToken();
      setCsrfCookie(res, newToken);
      (req as any).csrfToken = newToken;
    } else {
      (req as any).csrfToken = incomingCookieToken;
    }
    return next();
  }

  const headerToken = (req.headers[CSRF_HEADER_NAME] || req.headers['x-aura-csrf-token']) as string | undefined;

  const hasAuthCookies = Boolean(
    req.cookies?.aura_admin_access ||
    req.cookies?.aura_admin_refresh ||
    req.cookies?.aura_customer_access ||
    req.cookies?.aura_customer_refresh
  );

  // If the request contains ambient auth cookies or a CSRF cookie is present, enforce double-submit matching
  if (hasAuthCookies || incomingCookieToken) {
    if (!headerToken || !incomingCookieToken || headerToken !== incomingCookieToken) {
      return fail(res, 'Invalid or missing CSRF token', 403);
    }
    return next();
  }

  // Mutating endpoints (admin, customer auth, orders) when no auth cookies exist (e.g. bearer token or guest)
  if (req.path.startsWith('/api/admin') || req.path === '/api/orders' || req.path.startsWith('/api/auth')) {
    // If request has Authorization bearer token, CSRF ambient credentials do not apply
    if (req.headers['authorization']) {
      return next();
    }
    // Otherwise require the client custom header x-csrf-token (which cannot be forged cross-origin without CORS approval)
    if (!headerToken) {
      return fail(res, 'Invalid or missing CSRF token', 403);
    }
  }

  return next();
}
