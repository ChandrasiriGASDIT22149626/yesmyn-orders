import { NextResponse } from "next/server";
import { connectToDatabase, prisma } from "@/lib/db/prisma";
import { requireApiStaff } from "@/lib/auth/session";

export async function GET() {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  await connectToDatabase();
  const rows = await prisma.order.findMany({
    orderBy: { created_at: "desc" },
    take: 200,
    select: { product_code: true, product_name: true },
  });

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
