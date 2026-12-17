import React from "react";
import { requireStaffPageSession } from "@/lib/auth/session";
import { canManageStock } from "@/lib/auth/permissions";
import { StockOverviewClient } from "@/components/stock/stock-overview-client";

export const dynamic = "force-dynamic";

export default async function StockOverviewPage() {
  const { profile } = await requireStaffPageSession([
    "admin",
    "supervisor",
    "order_staff",
    "dispatch_staff",
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
          Stock Overview
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Live summary of available clothing stock, order allocations, production shortages, and job sheets.
        </p>
      </div>

      <StockOverviewClient canManage={canManageStock(profile.role)} />
    </div>
  );
}
