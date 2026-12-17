import crypto from "crypto";
import bcrypt from "bcryptjs";
import { NextResponse, type NextRequest } from "next/server";
import { connectToDatabase, serializeDoc } from "@/lib/db/mongodb";
import { StaffActivityLogModel, StaffUserModel } from "@/lib/db/models";
import { requireApiStaff } from "@/lib/auth/session";
import { canManageStaff } from "@/lib/auth/permissions";
import { staffCreateSchema } from "@/lib/validations/schemas";
import type { StaffActivityLog, StaffProfile } from "@/types/database";

export async function GET() {
  const auth = await requireApiStaff(["admin", "supervisor"]);
  if (!auth.ok) return auth.response;

  await connectToDatabase();
  const [staffDocs, logDocs] = await Promise.all([
    StaffUserModel.find({}).sort({ is_active: -1, created_at: 1 }).lean(),
    StaffActivityLogModel.find({}).sort({ created_at: -1 }).limit(100).lean(),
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

  const existing = await StaffUserModel.findOne({ email }).lean();
  if (existing) {
    return NextResponse.json(
      { error: "A staff account with this email already exists." },
      { status: 409 }
    );
  }

  const passwordHash = await bcrypt.hash(v.password, 12);
  const staffId = crypto.randomUUID();

  const created = await StaffUserModel.create({
    _id: staffId,
    full_name: v.full_name,
    email,
    phone: v.phone || null,
    password_hash: passwordHash,
    role: v.role,
    is_active: true,
    created_by: auth.userId,
  });

  const staff = serializeDoc<StaffProfile>(created);

  await StaffActivityLogModel.create({
    staff_id: auth.userId,
    staff_name: auth.profile.full_name,
    action_type: "STAFF_CREATED",
    entity_type: "staff",
    entity_id: staff.id,
    description: `${auth.profile.full_name} created staff account for ${staff.full_name} (${staff.role})`,
  });

  return NextResponse.json({ staff }, { status: 201 });
}
