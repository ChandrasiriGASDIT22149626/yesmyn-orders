import { NextResponse } from "next/server";
import { requireApiStaff } from "@/lib/auth/session";
import { canAccessRoute } from "@/lib/auth/permissions";
import {
  getProductionRequiredOverview,
  getStockOverviewStats,
  listStockItemsWithStats,
} from "@/lib/db/stock-services";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canAccessRoute(auth.profile.role, "stock_overview")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const [stats, stockList, production] = await Promise.all([
    getStockOverviewStats(),
    listStockItemsWithStats(),
    getProductionRequiredOverview(),
  ]);

  return NextResponse.json(
    {
      stats,
      stockItems: stockList.items,
      productionSections: production.productSections,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    }
  );
}
