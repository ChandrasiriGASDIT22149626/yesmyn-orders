import mongoose from "mongoose";

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

declare global {
  var __yesmynMongooseCache: MongooseCache | undefined;
}

const cached: MongooseCache = global.__yesmynMongooseCache ?? {
  conn: null,
  promise: null,
};
global.__yesmynMongooseCache = cached;

export function getMongoConfig() {
  const uri = process.env.MONGODB_URI ?? "";
  const dbName = process.env.MONGODB_DB || "yesmyn";
  return {
    uri,
    dbName,
    isConfigured: Boolean(
      uri &&
        !uri.includes("username:password@cluster.mongodb.net") &&
        (uri.startsWith("mongodb://") || uri.startsWith("mongodb+srv://"))
    ),
  };
}

export async function connectToDatabase(): Promise<typeof mongoose> {
  const { uri, dbName, isConfigured } = getMongoConfig();
  if (!isConfigured) {
    throw new Error(
      "MONGODB_URI is not configured. Set MONGODB_URI in .env.local or Vercel environment variables."
    );
  }

  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  if (!cached.promise) {
    cached.promise = mongoose
      .connect(uri, {
        dbName,
        bufferCommands: false,
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 10000,
      })
      .then((m) => m)
      .catch((err) => {
        cached.promise = null;
        throw err;
      });
  }

  cached.conn = await cached.promise;
  return cached.conn;
}

export function serializeDoc<T = Record<string, unknown>>(doc: unknown): T {
  if (!doc || typeof doc !== "object") return doc as T;
  const plain =
    typeof (doc as { toObject?: () => Record<string, unknown> }).toObject === "function"
      ? (doc as { toObject: () => Record<string, unknown> }).toObject()
      : { ...(doc as Record<string, unknown>) };

  if (plain._id !== undefined && plain.id === undefined) {
    plain.id = String(plain._id);
  }
  delete plain._id;
  delete plain.__v;
  delete plain.password_hash;

  // Normalize Date objects cleanly to ISO strings
  for (const [key, val] of Object.entries(plain)) {
    if (val instanceof Date) {
      plain[key] = val.toISOString();
    } else if (Array.isArray(val)) {
      plain[key] = val.map((item) =>
        item && typeof item === "object" && !(item instanceof Date)
          ? serializeDoc(item as Record<string, unknown>)
          : item instanceof Date
            ? item.toISOString()
            : item
      );
    }
  }

  return plain as T;
}
