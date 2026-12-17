import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiStaff } from "@/lib/auth/session";
import { canAccessRoute, canManageJobSheets } from "@/lib/auth/permissions";
import {
  generateJobSheetTx,
  getProductionRequiredOverview,
} from "@/lib/db/stock-services";

export const dynamic = "force-dynamic";

const generateJobSheetSchema = z.object({
  items: z
    .array(
      z.object({
        style_key: z.string().min(1),
        size_key: z.string().min(1),
        colour_key: z.string().min(1),
        quantity: z.coerce.number().int().min(1),
      })
    )
    .min(1, "Select at least one production item"),
  generated_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  prepared_by: z.string().max(120).optional().nullable(),
  checked_by: z.string().max(120).optional().nullable(),
  approved_by: z.string().max(120).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});

export async function GET() {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canAccessRoute(auth.profile.role, "production_required")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const overview = await getProductionRequiredOverview();
  return NextResponse.json(overview, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    },
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canManageJobSheets(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: your role cannot generate job sheets." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = generateJobSheetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const v = parsed.data;
  try {
    const jobSheet = await generateJobSheetTx({
      items: v.items,
      generated_date: v.generated_date,
      prepared_by: v.prepared_by ?? null,
      checked_by: v.checked_by ?? null,
      approved_by: v.approved_by ?? null,
      notes: v.notes ?? null,
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
    });
    return NextResponse.json({ jobSheet }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to generate job sheet";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
