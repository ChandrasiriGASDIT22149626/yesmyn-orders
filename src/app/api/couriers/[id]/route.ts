import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { requireApiStaff } from "@/lib/auth/session";
import { canManageCouriers } from "@/lib/auth/permissions";
import { courierFormSchema } from "@/lib/validations/schemas";
import type { CourierCompany } from "@/types/database";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canManageCouriers(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: only Admin can update courier companies." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = courierFormSchema.partial().safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  await connectToDatabase();
  const existing = await prisma.courierCompany.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Courier company not found." }, { status: 404 });
  }

  const v = parsed.data;
  const updatePayload: Prisma.CourierCompanyUpdateInput = {};
  if (v.name !== undefined) updatePayload.name = v.name;
  if (v.code !== undefined) updatePayload.code = v.code.toUpperCase();
  if (v.contact_number !== undefined) updatePayload.contact_number = v.contact_number || null;
  if (v.service_info !== undefined) updatePayload.service_info = v.service_info || null;
  if (v.is_active !== undefined) updatePayload.is_active = v.is_active;

  if (
    v.sheet_title !== undefined ||
    v.include_cod_column !== undefined ||
    v.include_tracking_column !== undefined ||
    v.include_notes_column !== undefined
  ) {
    updatePayload.export_preferences = {
      sheet_title: v.sheet_title || "YESMYN COURIER DISPATCH",
      include_cod_column: v.include_cod_column ?? true,
      include_tracking_column: v.include_tracking_column ?? true,
      include_notes_column: v.include_notes_column ?? false,
    };
  }

  const updated = await prisma.courierCompany.update({
    where: { id },
    data: updatePayload,
  });

  const courier = serializeDoc<CourierCompany>(updated);
  await prisma.staffActivityLog.create({
    data: {
      staff_id: auth.userId,
      staff_name: auth.profile.full_name,
      action_type: "COURIER_UPDATED",
      entity_type: "courier",
      entity_id: courier.id,
      description: `${auth.profile.full_name} updated courier company ${courier.name}`,
    },
  });

  return NextResponse.json({ courier });
}
