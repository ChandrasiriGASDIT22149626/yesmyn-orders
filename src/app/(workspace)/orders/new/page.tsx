import React from "react";
import { requireStaffPageSession } from "@/lib/auth/session";
import { connectToDatabase, serializeDoc } from "@/lib/db/mongodb";
import { CourierCompanyModel } from "@/lib/db/models";
import { AddOrderWorkspace } from "@/components/orders/add-order-workspace";
import type { CourierCompany } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function NewOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { settings } = await requireStaffPageSession(["admin", "supervisor", "order_staff"]);
  const sp = await searchParams;
  await connectToDatabase();

  const courierDocs = await CourierCompanyModel.find({ is_active: true })
    .sort({ name: 1 })
    .lean();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
          Add Orders
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Add individual orders manually or bulk-upload a YESMYN Excel sheet (.xlsx / .xls) with automatic status classification.
        </p>
      </div>

      <AddOrderWorkspace
        couriers={courierDocs.map((c) => serializeDoc<CourierCompany>(c))}
        defaultDeliveryFee={Number(settings.default_delivery_fee ?? 350)}
        initialMode={sp.tab === "excel" ? "excel" : "manual"}
      />
    </div>
  );
}
