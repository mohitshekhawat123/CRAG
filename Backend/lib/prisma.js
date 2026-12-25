import { PrismaClient } from "@prisma/client";

// Single shared client for the whole API process. Creating a new
// PrismaClient per request would exhaust the database connection pool.
const globalForPrisma = globalThis;

const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export default prisma;
