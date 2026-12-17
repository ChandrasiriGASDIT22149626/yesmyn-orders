import bcrypt from "bcryptjs";
import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { requireApiStaff } from "@/lib/auth/session";
import { canManageStaff } from "@/lib/auth/permissions";
import type { StaffProfile } from "@/types/database";

const staffUpdateSchema = z.object({
  full_name: z.string().trim().min(2).optional(),
  phone: z.string().max(25).optional().nullable(),
  role: z
    .enum(["admin", "supervisor", "order_staff", "dispatch_staff", "delivery_manager"])
    .optional(),
  is_active: z.boolean().optional(),
  password: z.string().min(8).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canManageStaff(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: only Admin can update staff accounts." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = staffUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const v = parsed.data;
  if (
    id === auth.userId &&
    ((v.role !== undefined && v.role !== auth.profile.role) || v.is_active === false)
  ) {
    return NextResponse.json(
      { error: "You cannot change your own role or deactivate your own account." },
      { status: 400 }
    );
  }

  await connectToDatabase();
  const updateFields: Prisma.StaffUserUpdateInput = {};
  if (v.full_name !== undefined) updateFields.full_name = v.full_name;
  if (v.phone !== undefined) updateFields.phone = v.phone || null;
  if (v.role !== undefined) updateFields.role = v.role;
  if (v.is_active !== undefined) updateFields.is_active = v.is_active;
  if (v.password) updateFields.password_hash = await bcrypt.hash(v.password, 12);

  const existing = await prisma.staffUser.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Staff user not found." }, { status: 404 });
  }

  const updatedDoc = await prisma.staffUser.update({
    where: { id },
    data: updateFields,
  });

  const updated = serializeDoc<StaffProfile>(updatedDoc);

  await prisma.staffActivityLog.create({
    data: {
      staff_id: auth.userId,
      staff_name: auth.profile.full_name,
      action_type: "STAFF_UPDATED",
      entity_type: "staff",
      entity_id: id,
      description: `${auth.profile.full_name} updated staff account ${updated.full_name} (${updated.role}, active=${updated.is_active})`,
    },
  });

  return NextResponse.json({ staff: updated });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canManageStaff(auth.profile.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  if (id === auth.userId) {
    return NextResponse.json(
      { error: "You cannot delete your own account." },
      { status: 400 }
    );
  }

  await connectToDatabase();
  const target = await prisma.staffUser.findUnique({ where: { id } });
  if (!target) {
    return NextResponse.json({ error: "Staff user not found." }, { status: 404 });
  }

  await prisma.staffUser.delete({ where: { id } });

  await prisma.staffActivityLog.create({
    data: {
      staff_id: auth.userId,
      staff_name: auth.profile.full_name,
      action_type: "STAFF_UPDATED",
      entity_type: "staff",
      entity_id: id,
      description: `${auth.profile.full_name} deleted staff account ${target.full_name ?? id}`,
    },
  });

  return NextResponse.json({ deleted: true });
}
