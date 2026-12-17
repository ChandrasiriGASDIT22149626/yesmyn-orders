import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiStaff } from "@/lib/auth/session";
import { canAccessRoute, canManageStock } from "@/lib/auth/permissions";
import {
  createStockItemTx,
  listStockItemsWithStats,
} from "@/lib/db/stock-services";

export const dynamic = "force-dynamic";

const createStockSchema = z.object({
  style_code: z.string().trim().min(1, "Style Number / Product Code is required").max(60),
  product_name: z.string().trim().min(1, "Product Name is required").max(160),
  size: z.string().trim().min(1, "Size is required").max(40),
  colour: z.string().trim().min(1, "Colour is required").max(80),
  available_quantity: z.coerce.number().int().min(0, "Quantity cannot be negative").max(100000),
  notes: z.string().max(500).optional().nullable(),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canAccessRoute(auth.profile.role, "stock_overview")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const result = await listStockItemsWithStats({
    search: sp.get("search") ?? "",
    size: sp.get("size") ?? "",
    colour: sp.get("colour") ?? "",
  });

  return NextResponse.json(result, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    },
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canManageStock(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: your role cannot manage stock." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = createStockSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const v = parsed.data;
  try {
    const result = await createStockItemTx({
      style_code: v.style_code,
      product_name: v.product_name,
      size: v.size,
      colour: v.colour,
      available_quantity: v.available_quantity,
      notes: v.notes ?? null,
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to create stock item";
    const status = msg.toLowerCase().includes("already exists") ? 409 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
