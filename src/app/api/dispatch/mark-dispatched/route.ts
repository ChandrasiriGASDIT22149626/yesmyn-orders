import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiStaff } from "@/lib/auth/session";
import { canExportCourierSheets } from "@/lib/auth/permissions";
import { bulkMarkDispatchedTx } from "@/lib/db/services";

const bulkDispatchSchema = z.object({
  order_ids: z.array(z.string().uuid()).min(1, "Select at least one order"),
  tracking_map: z.record(z.string(), z.string()).default({}),
  notes: z.string().max(500).optional().nullable(),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canExportCourierSheets(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: your role cannot mark orders as dispatched." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = bulkDispatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const v = parsed.data;
  try {
    const updatedOrders = await bulkMarkDispatchedTx({
      order_ids: v.order_ids,
      tracking_map: v.tracking_map,
      notes: v.notes ?? null,
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
    });

    return NextResponse.json({
      updatedCount: updatedOrders.length,
      orders: updatedOrders,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Dispatch update failed" },
      { status: 400 }
    );
  }
}
