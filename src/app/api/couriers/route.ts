import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { connectToDatabase, serializeDoc } from "@/lib/db/mongodb";
import { CourierCompanyModel, StaffActivityLogModel } from "@/lib/db/models";
import { requireApiStaff } from "@/lib/auth/session";
import { canManageCouriers } from "@/lib/auth/permissions";
import { courierFormSchema } from "@/lib/validations/schemas";
import type { CourierCompany } from "@/types/database";

export async function GET(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  await connectToDatabase();
  const activeOnly = request.nextUrl.searchParams.get("activeOnly") === "true";

  const filter = activeOnly ? { is_active: true } : {};
  const docs = await CourierCompanyModel.find(filter)
    .sort({ is_active: -1, name: 1 })
    .lean();

  return NextResponse.json({
    couriers: docs.map((d) => serializeDoc<CourierCompany>(d)),
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canManageCouriers(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: only Admin can manage courier companies." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = courierFormSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  await connectToDatabase();
  const v = parsed.data;
  const code = v.code.toUpperCase();

  const existing = await CourierCompanyModel.findOne({
    $or: [{ name: v.name }, { code }],
  }).lean();
  if (existing) {
    return NextResponse.json(
      { error: "A courier with this name or code already exists." },
      { status: 409 }
    );
  }

  const courierDoc = await CourierCompanyModel.create({
    _id: crypto.randomUUID(),
    name: v.name,
    code,
    contact_number: v.contact_number || null,
    service_info: v.service_info || null,
    is_active: v.is_active,
    export_preferences: {
      sheet_title: v.sheet_title || `${v.name.toUpperCase()} - YESMYN DISPATCH`,
      include_cod_column: v.include_cod_column,
      include_tracking_column: v.include_tracking_column,
      include_notes_column: v.include_notes_column,
    },
    created_by: auth.userId,
  });

  await StaffActivityLogModel.create({
    staff_id: auth.userId,
    staff_name: auth.profile.full_name,
    action_type: "COURIER_UPDATED",
    entity_type: "courier",
    entity_id: courierDoc._id,
    description: `${auth.profile.full_name} added courier company ${courierDoc.name} (${courierDoc.code})`,
  });

  return NextResponse.json(
    { courier: serializeDoc<CourierCompany>(courierDoc) },
    { status: 201 }
  );
}
