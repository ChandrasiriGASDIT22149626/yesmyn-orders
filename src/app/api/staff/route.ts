import crypto from "crypto";
import bcrypt from "bcryptjs";
import { NextResponse, type NextRequest } from "next/server";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { requireApiStaff } from "@/lib/auth/session";
import { canManageStaff } from "@/lib/auth/permissions";
import { staffCreateSchema } from "@/lib/validations/schemas";
import type { StaffActivityLog, StaffProfile } from "@/types/database";

export async function GET() {
  const auth = await requireApiStaff(["admin", "supervisor"]);
  if (!auth.ok) return auth.response;

  await connectToDatabase();
  const [staffDocs, logDocs] = await Promise.all([
    prisma.staffUser.findMany({
      orderBy: [{ is_active: "desc" }, { created_at: "asc" }],
    }),
    prisma.staffActivityLog.findMany({
      orderBy: { created_at: "desc" },
      take: 100,
    }),
  ]);

  return NextResponse.json({
    staff: staffDocs.map((s) => serializeDoc<StaffProfile>(s)),
    activityLogs: logDocs.map((l) => serializeDoc<StaffActivityLog>(l)),
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canManageStaff(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: only Admin can create staff accounts." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = staffCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  await connectToDatabase();
  const v = parsed.data;
  const email = v.email.toLowerCase();

  const existing = await prisma.staffUser.findUnique({ where: { email } });
  if (existing) {
    return NextResponse.json(
      { error: "A staff account with this email already exists." },
      { status: 409 }
    );
  }

  const passwordHash = await bcrypt.hash(v.password, 12);
  const staffId = crypto.randomUUID();

  const created = await prisma.staffUser.create({
    data: {
      id: staffId,
      full_name: v.full_name,
      email,
      phone: v.phone || null,
      password_hash: passwordHash,
      role: v.role,
      is_active: true,
      created_by: auth.userId,
    },
  });

  const staff = serializeDoc<StaffProfile>(created);

  await prisma.staffActivityLog.create({
    data: {
      staff_id: auth.userId,
      staff_name: auth.profile.full_name,
      action_type: "STAFF_CREATED",
      entity_type: "staff",
      entity_id: staff.id,
      description: `${auth.profile.full_name} created staff account for ${staff.full_name} (${staff.role})`,
    },
  });

  return NextResponse.json({ staff }, { status: 201 });
}
