import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { requireApiStaff } from "@/lib/auth/session";
import { canAccessRoute, canManageJobSheets } from "@/lib/auth/permissions";
import { deleteJobSheetTx, updateJobSheetTx } from "@/lib/db/stock-services";
import type { JobSheetRecord } from "@/types/database";

export const dynamic = "force-dynamic";

const updateJobSheetSchema = z.object({
  status: z.enum(["PENDING", "IN_PRODUCTION", "COMPLETED"]).optional(),
  generated_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  prepared_by: z.string().max(120).optional().nullable(),
  checked_by: z.string().max(120).optional().nullable(),
  approved_by: z.string().max(120).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
  items: z
    .array(
      z.object({
        id: z.string().optional(),
        product_name: z.string().trim().min(1).max(160),
        style_code: z.string().max(60).default("Not specified"),
        size: z.string().trim().min(1).max(40),
        colour: z.string().trim().min(1).max(80),
        quantity: z.coerce.number().int().min(1).max(100000),
      })
    )
    .min(1)
    .optional(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canAccessRoute(auth.profile.role, "job_sheets")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  await connectToDatabase();
  const doc = await prisma.jobSheet.findUnique({
    where: { id },
    include: { items: { orderBy: { sort_order: "asc" } } },
  });

  if (!doc) {
    return NextResponse.json({ error: "Job sheet not found." }, { status: 404 });
  }

  return NextResponse.json({ jobSheet: serializeDoc<JobSheetRecord>(doc) });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canManageJobSheets(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: your role cannot edit job sheets." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = updateJobSheetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const v = parsed.data;
  try {
    const jobSheet = await updateJobSheetTx({
      id,
      status: v.status,
      generated_date: v.generated_date,
      prepared_by: v.prepared_by,
      checked_by: v.checked_by,
      approved_by: v.approved_by,
      notes: v.notes,
      items: v.items,
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
    });
    return NextResponse.json({ jobSheet });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to update job sheet";
    return NextResponse.json(
      { error: msg },
      { status: msg.toLowerCase().includes("not found") ? 404 : 400 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canManageJobSheets(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: your role cannot delete job sheets." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  try {
    const result = await deleteJobSheetTx({
      id,
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
    });
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Delete failed";
    return NextResponse.json(
      { error: msg },
      { status: msg.toLowerCase().includes("not found") ? 404 : 400 }
    );
  }
}
