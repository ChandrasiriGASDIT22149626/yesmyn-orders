import crypto from "crypto";
import bcrypt from "bcryptjs";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  connectToDatabase,
  getDatabaseConfig,
  prisma,
  serializeDoc,
} from "@/lib/db/prisma";
import { getOrCreateSystemSettings } from "@/lib/auth/session";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth/jwt";
import type { StaffProfile } from "@/types/database";

const bootstrapSchema = z.object({
  full_name: z.string().trim().min(2, "Full name is required"),
  email: z.string().trim().email("Valid email is required"),
  phone: z.string().max(25).optional().or(z.literal("")),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export async function GET() {
  const { isConfigured } = getDatabaseConfig();
  if (!isConfigured) {
    return NextResponse.json({
      isConfigured: false,
      connected: false,
      staffCount: 0,
    });
  }

  try {
    await connectToDatabase();
    const staffCount = await prisma.staffUser.count();
    return NextResponse.json({
      isConfigured: true,
      connected: true,
      staffCount,
    });
  } catch (err) {
    return NextResponse.json({
      isConfigured: true,
      connected: false,
      staffCount: 0,
      error: err instanceof Error ? err.message : "Database connection failed",
    });
  }
}

export async function POST(request: NextRequest) {
  if (!getDatabaseConfig().isConfigured) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  await connectToDatabase();

  // Security guard: permanently lock bootstrap once any staff account exists
  const existingCount = await prisma.staffUser.count();
  if (existingCount > 0) {
    return NextResponse.json(
      { error: "Initial setup is already completed. Sign in as an Admin." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = bootstrapSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const v = parsed.data;
  const passwordHash = await bcrypt.hash(v.password, 12);
  const adminId = crypto.randomUUID();

  const adminUser = await prisma.staffUser.create({
    data: {
      id: adminId,
      full_name: v.full_name,
      email: v.email.toLowerCase(),
      phone: v.phone?.trim() || null,
      password_hash: passwordHash,
      role: "admin",
      is_active: true,
      last_login_at: new Date(),
    },
  });

  await getOrCreateSystemSettings();

  await prisma.staffActivityLog.create({
    data: {
      staff_id: adminId,
      staff_name: adminUser.full_name,
      action_type: "STAFF_CREATED",
      entity_type: "staff",
      entity_id: adminId,
      description: `${adminUser.full_name} initialized YESMYN Admin account`,
    },
  });

  const token = await signSessionToken({
    sub: adminId,
    role: "admin",
    email: adminUser.email,
  });

  const response = NextResponse.json(
    { user: serializeDoc<StaffProfile>(adminUser) },
    { status: 201 }
  );
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return response;
}
