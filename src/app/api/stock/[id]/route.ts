import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiStaff } from "@/lib/auth/session";
import { canManageStock } from "@/lib/auth/permissions";
import { deleteStockItemTx, updateStockItemTx } from "@/lib/db/stock-services";

const updateStockSchema = z.object({
  style_code: z.string().trim().min(1).max(60).optional(),
  product_name: z.string().trim().min(1).max(160).optional(),
  size: z.string().trim().min(1).max(40).optional(),
  colour: z.string().trim().min(1).max(80).optional(),
  available_quantity: z.coerce.number().int().min(0).max(100000).optional(),
  add_quantity: z.coerce.number().int().min(-100000).max(100000).optional(),
  notes: z.string().max(500).optional().nullable(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canManageStock(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: your role cannot update stock." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = updateStockSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const v = parsed.data;
  try {
    const result = await updateStockItemTx({
      id,
      style_code: v.style_code,
      product_name: v.product_name,
      size: v.size,
      colour: v.colour,
      available_quantity: v.available_quantity,
      add_quantity: v.add_quantity,
      notes: v.notes,
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
    });
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to update stock";
    const status = msg.toLowerCase().includes("not found")
      ? 404
      : msg.toLowerCase().includes("already exists")
        ? 409
        : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canManageStock(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: your role cannot delete stock." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  try {
    const res = await deleteStockItemTx({
      id,
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
    });
    return NextResponse.json(res);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Delete failed";
    return NextResponse.json(
      { error: msg },
      { status: msg.toLowerCase().includes("not found") ? 404 : 400 }
    );
  }
}
