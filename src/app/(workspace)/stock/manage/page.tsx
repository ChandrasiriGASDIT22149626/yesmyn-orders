import React from "react";
import { requireStaffPageSession } from "@/lib/auth/session";
import { ManageStockClient } from "@/components/stock/manage-stock-client";

export const dynamic = "force-dynamic";

export default async function ManageStockPage() {
  await requireStaffPageSession(["admin", "supervisor", "order_staff"]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
          Manage Stock
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Maintain available clothing stock separately for each Style Number, Size, and Colour.
        </p>
      </div>

      <ManageStockClient />
    </div>
  );
}
