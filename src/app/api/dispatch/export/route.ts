import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { connectToDatabase, serializeDoc } from "@/lib/db/mongodb";
import { CourierExportBatchModel } from "@/lib/db/models";
import { recordCourierExportTx } from "@/lib/db/services";
import { requireApiStaff } from "@/lib/auth/session";
import { canExportCourierSheets } from "@/lib/auth/permissions";

const recordExportSchema = z.object({
  dispatch_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  courier_id: z.string().uuid().nullable().optional(),
  courier_name: z.string().trim().min(1),
  file_name: z.string().trim().min(1),
  order_ids: z.array(z.string().uuid()).min(1),
});

export async function GET() {
  const auth = await requireApiStaff(["admin", "supervisor", "dispatch_staff"]);
  if (!auth.ok) return auth.response;

  await connectToDatabase();
  const docs = await CourierExportBatchModel.find({})
    .sort({ exported_at: -1 })
    .limit(20)
    .lean();

  return NextResponse.json({
    batches: docs.map((b) => {
      const ser = serializeDoc<Record<string, unknown>>(b);
      return {
        ...ser,
        exporter: b.exported_by_name ? { full_name: b.exported_by_name } : null,
      };
    }),
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canExportCourierSheets(auth.profile.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = recordExportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const v = parsed.data;
  try {
    const batchId = await recordCourierExportTx({
      dispatch_date: v.dispatch_date,
      courier_id: v.courier_id ?? null,
      courier_name: v.courier_name,
      file_name: v.file_name,
      order_ids: v.order_ids,
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
    });
    return NextResponse.json({ batchId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to record export" },
      { status: 400 }
    );
  }
}
