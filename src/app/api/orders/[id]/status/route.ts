import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiStaff } from "@/lib/auth/session";
import { updateOrderStatusTx } from "@/lib/db/services";

const statusUpdateSchema = z.object({
  new_status: z.enum([
    "NEW",
    "CONFIRMED",
    "PROCESSING",
    "READY_TO_DISPATCH",
    "DISPATCHED",
    "DELIVERED",
    "RETURNED",
    "CANCELLED",
    "ON_HOLD",
    "DELIVERY_FAILED",
  ]),
  notes: z.string().max(1000).optional().nullable(),
  is_restore: z.boolean().default(false),
  return_reason: z.string().max(250).optional().nullable(),
  return_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
  return_notes: z.string().max(1000).optional().nullable(),
  tracking_number: z.string().max(120).optional().nullable(),
  courier_reference_number: z.string().max(120).optional().nullable(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = statusUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const v = parsed.data;
  try {
    const updated = await updateOrderStatusTx({
      order_id: id,
      new_status: v.new_status,
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
      notes: v.notes ?? null,
      is_restore: v.is_restore,
      return_reason: v.return_reason ?? null,
      return_date: v.return_date ?? null,
      return_notes: v.return_notes ?? null,
      tracking_number: v.tracking_number ?? null,
      courier_reference_number: v.courier_reference_number ?? null,
    });
    return NextResponse.json({ order: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Status update failed";
    const status = msg.toLowerCase().includes("permission denied") ? 403 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
