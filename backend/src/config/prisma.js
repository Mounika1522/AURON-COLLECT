import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 5_000,
  idleTimeoutMillis: 300_000
});

const prisma = new PrismaClient({
  adapter,
  log: ["error", "warn"]
});

console.log("Prisma client initialized");

export default prisma;