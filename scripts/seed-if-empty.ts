/*
 * Seeds the starter catalogue only into an empty database. The seed overwrites products it knows about,
 * so it must never run against a live store: hosts that run this on every start (Render) keep their data.
 * Run: npm run release (migrations, then this, then the CMS backfill)
 */
import 'dotenv/config';
import { execSync } from 'node:child_process';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

const products = await prisma.product.count();
await prisma.$disconnect();

if (products > 0) {
  console.log(`[seed-if-empty] ${products} products already in the database; seed skipped.`);
} else {
  console.log('[seed-if-empty] Empty database: seeding the starter catalogue.');
  execSync('npx prisma db seed', { stdio: 'inherit' });
}
