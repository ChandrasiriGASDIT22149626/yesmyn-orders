import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { requireApiStaff } from "@/lib/auth/session";
import { canManageCouriers } from "@/lib/auth/permissions";
import { courierFormSchema } from "@/lib/validations/schemas";
import type { CourierCompany } from "@/types/database";

export async function GET(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  await connectToDatabase();
  const activeOnly = request.nextUrl.searchParams.get("activeOnly") === "true";

  const docs = await prisma.courierCompany.findMany({
    where: activeOnly ? { is_active: true } : undefined,
    orderBy: [{ is_active: "desc" }, { name: "asc" }],
  });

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

  const existing = await prisma.courierCompany.findFirst({
    where: {
      OR: [{ name: v.name }, { code }],
    },
  });
  if (existing) {
    return NextResponse.json(
      { error: "A courier with this name or code already exists." },
      { status: 409 }
    );
  }

  const courierDoc = await prisma.courierCompany.create({
    data: {
      id: crypto.randomUUID(),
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
    },
  });

  await prisma.staffActivityLog.create({
    data: {
      staff_id: auth.userId,
      staff_name: auth.profile.full_name,
      action_type: "COURIER_UPDATED",
      entity_type: "courier",
      entity_id: courierDoc.id,
      description: `${auth.profile.full_name} added courier company ${courierDoc.name} (${courierDoc.code})`,
    },
  });

  return NextResponse.json(
    { courier: serializeDoc<CourierCompany>(courierDoc) },
    { status: 201 }
  );
}
