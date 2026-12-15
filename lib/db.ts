import { PrismaClient } from "@prisma/client";

/**
 * One PrismaClient per server process. In development Next.js re-evaluates
 * modules on every hot reload, so the instance is cached on `globalThis` to
 * avoid exhausting the PostgreSQL connection pool.
 *
 * DATABASE_URL is read by Prisma itself (see `datasource db` in
 * prisma/schema.prisma), so a missing value surfaces as a clear Prisma error
 * on the first query rather than at import time. That keeps `next build`
 * working on machines without a database.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db: PrismaClient = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
