import { SignJWT } from "jose/jwt/sign";
import { jwtVerify } from "jose/jwt/verify";
import type { StaffRole } from "@/types/database";

export const SESSION_COOKIE_NAME = "yesmyn_session";

export interface SessionJwtPayload {
  sub: string;
  role: StaffRole;
  email: string;
}

function getJwtSecretBytes(): Uint8Array {
  const secret = process.env.AUTH_SECRET || process.env.DATABASE_URL || "";
  if (!secret || secret.length < 16) {
    throw new Error("AUTH_SECRET must be set (at least 16 characters).");
  }
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(payload: SessionJwtPayload): Promise<string> {
  return new SignJWT({ role: payload.role, email: payload.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getJwtSecretBytes());
}

export async function verifySessionToken(
  token: string
): Promise<SessionJwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes());
    if (!payload.sub || typeof payload.role !== "string" || typeof payload.email !== "string") {
      return null;
    }
    return {
      sub: payload.sub,
      role: payload.role as StaffRole,
      email: payload.email,
    };
  } catch {
    return null;
  }
}
