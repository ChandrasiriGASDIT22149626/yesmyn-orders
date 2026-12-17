import { NextResponse } from "next/server";
import { connectToDatabase, prisma } from "@/lib/db/prisma";
import { requireApiStaff } from "@/lib/auth/session";
import { ACTIVE_PENDING_STATUSES } from "@/lib/constants";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  await connectToDatabase();

  const [grouped, totalAll, totalPending] = await Promise.all([
    prisma.order.groupBy({
      by: ["order_status"],
      _count: { _all: true },
    }),
    prisma.order.count(),
    prisma.order.count({
      where: { order_status: { in: ACTIVE_PENDING_STATUSES } },
    }),
  ]);

  const byStatus: Record<string, number> = {};
  for (const g of grouped) {
    const key = String(g.order_status ?? "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "_");
    byStatus[key] = (byStatus[key] ?? 0) + g._count._all;
  }

  return NextResponse.json(
    {
      all: totalAll,
      pending: totalPending,
      CONFIRMED: byStatus.CONFIRMED ?? 0,
      PROCESSING: byStatus.PROCESSING ?? 0,
      DELIVERED: byStatus.DELIVERED ?? 0,
      RETURNED: byStatus.RETURNED ?? 0,
      NEW: byStatus.NEW ?? 0,
      READY_TO_DISPATCH: byStatus.READY_TO_DISPATCH ?? 0,
      DISPATCHED: byStatus.DISPATCHED ?? 0,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    }
  );
}
