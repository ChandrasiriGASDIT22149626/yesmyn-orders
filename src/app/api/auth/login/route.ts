import bcrypt from "bcryptjs";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  connectToDatabase,
  getDatabaseConfig,
  prisma,
  serializeDoc,
} from "@/lib/db/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth/jwt";
import type { StaffProfile, StaffRole } from "@/types/database";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export async function POST(request: NextRequest) {
  if (!getDatabaseConfig().isConfigured) {
    return NextResponse.json(
      { error: "Database is not configured. Check DATABASE_URL." },
      { status: 503 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please enter a valid email and password." },
      { status: 400 }
    );
  }

  await connectToDatabase();

  const userDoc = await prisma.staffUser.findUnique({
    where: { email: parsed.data.email.toLowerCase() },
  });

  if (!userDoc) {
    return NextResponse.json(
      { error: "Invalid email or password." },
      { status: 401 }
    );
  }

  const valid = await bcrypt.compare(parsed.data.password, userDoc.password_hash);
  if (!valid) {
    return NextResponse.json(
      { error: "Invalid email or password." },
      { status: 401 }
    );
  }

  if (!userDoc.is_active) {
    return NextResponse.json(
      { error: "Your account has been deactivated. Contact your Administrator." },
      { status: 403 }
    );
  }

  const updatedUser = await prisma.staffUser.update({
    where: { id: userDoc.id },
    data: { last_login_at: new Date() },
  });

  const token = await signSessionToken({
    sub: updatedUser.id,
    role: updatedUser.role as StaffRole,
    email: updatedUser.email,
  });

  const profile = serializeDoc<StaffProfile>(updatedUser);
  const response = NextResponse.json({ user: profile });

  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7, // 7 days
  });

  return response;
}
