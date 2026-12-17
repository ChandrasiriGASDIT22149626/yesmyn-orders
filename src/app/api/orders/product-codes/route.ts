import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { OrderModel } from "@/lib/db/models";
import { requireApiStaff } from "@/lib/auth/session";

export async function GET() {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  await connectToDatabase();
  const rows = await OrderModel.find({})
    .sort({ created_at: -1 })
    .limit(200)
    .select("product_code product_name")
    .lean();

  const seen = new Map<string, string | null>();
  for (const row of rows) {
    const code = String(row.product_code).toUpperCase();
    if (!seen.has(code)) {
      seen.set(code, row.product_name ?? null);
    }
  }

  const products = Array.from(seen.entries()).map(([product_code, product_name]) => ({
    product_code,
    product_name,
  }));

  return NextResponse.json({ products });
}
