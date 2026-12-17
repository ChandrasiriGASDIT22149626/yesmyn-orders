import React from "react";
import { requireStaffPageSession } from "@/lib/auth/session";
import { ProductionRequiredClient } from "@/components/stock/production-required-client";

export const dynamic = "force-dynamic";

export default async function ProductionRequiredPage() {
  const { profile } = await requireStaffPageSession([
    "admin",
    "supervisor",
    "order_staff",
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
          Production Required
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Items missing from available stock across active orders. Select full or partial quantities to generate a Job Sheet.
        </p>
      </div>

      <ProductionRequiredClient staffName={profile.full_name} />
    </div>
  );
}
