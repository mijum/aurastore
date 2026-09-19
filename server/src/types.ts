import type { AdminRole } from '../../generated/prisma/client.js';

export interface AdminClaims {
  sub: string;
  email: string;
  role: AdminRole;
  type: 'access' | 'refresh';
  sessionId?: string;
}

export interface CustomerClaims {
  sub: string;
  email: string;
  type: 'customer_access' | 'customer_refresh';
  sessionId?: string;
}

declare global {
  namespace Express {
    interface Request {
      admin?: AdminClaims;
      customer?: CustomerClaims;
      requestId?: string;
    }
  }
}

export {};
