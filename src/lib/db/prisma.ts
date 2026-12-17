import { PrismaClient } from "@prisma/client";

declare global {
  var __yesmynPrisma: PrismaClient | undefined;
}

export function getDatabaseConfig() {
  const url = process.env.DATABASE_URL ?? "";
  return {
    isConfigured: Boolean(
      url &&
        !url.includes("user:password@ep-example") &&
        (url.startsWith("postgresql://") || url.startsWith("postgres://"))
    ),
  };
}

export const prisma: PrismaClient =
  global.__yesmynPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  global.__yesmynPrisma = prisma;
}

export async function connectToDatabase(): Promise<PrismaClient> {
  if (!getDatabaseConfig().isConfigured) {
    throw new Error(
      "DATABASE_URL is not configured. Set DATABASE_URL in .env or Vercel environment variables."
    );
  }
  await prisma.$queryRaw`SELECT 1`;
  return prisma;
}

export function serializeDoc<T = Record<string, unknown>>(doc: unknown): T {
  if (doc === null || doc === undefined) return doc as T;
  if (doc instanceof Date) return doc.toISOString() as unknown as T;
  if (Array.isArray(doc)) {
    return doc.map((item) => serializeDoc(item)) as unknown as T;
  }
  if (typeof doc === "object") {
    const plain: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(doc as Record<string, unknown>)) {
      if (key === "password_hash") continue;
      if (val instanceof Date) {
        plain[key] = val.toISOString();
      } else if (Array.isArray(val)) {
        plain[key] = val.map((item) =>
          item instanceof Date
            ? item.toISOString()
            : item && typeof item === "object"
              ? serializeDoc(item)
              : item
        );
      } else if (val && typeof val === "object") {
        plain[key] = serializeDoc(val);
      } else {
        plain[key] = val;
      }
    }
    return plain as T;
  }
  return doc as T;
}
