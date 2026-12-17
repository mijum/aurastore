import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  // The public address of the store. Render provides it as RENDER_EXTERNAL_URL, so it needn't be set there.
  CLIENT_URL: z.string().url().default(process.env.RENDER_EXTERNAL_URL ?? 'http://localhost:5173'),
  PORT: z.coerce.number().int().positive().default(3000),
  SERVER_ENV: z.enum(['development', 'test', 'production']).default('development'),
  UPLOAD_DIR: z.string().default('uploads'),
  ADMIN_EMAIL: z.string().default('tech@demo.com'),
  // No default: without a strong ADMIN_PASSWORD no admin is created from the environment.
  ADMIN_PASSWORD: z.string().optional(),
  ADMIN_NAME: z.string().default('Aura Admin'),
  STORAGE_PROVIDER: z.enum(['local']).default('local'),
});

export const env = schema.parse(process.env);
export const isProduction = env.SERVER_ENV === 'production';
