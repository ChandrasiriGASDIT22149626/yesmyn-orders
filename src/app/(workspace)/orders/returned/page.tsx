import React from "react";
import { requireStaffPageSession } from "@/lib/auth/session";
import { connectToDatabase, serializeDoc } from "@/lib/db/mongodb";
import { CourierCompanyModel } from "@/lib/db/models";
import { ReturnedOrdersClient } from "@/components/orders/returned-orders-client";
import type { CourierCompany } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function ReturnedOrdersPage() {
  const { profile, settings } = await requireStaffPageSession([
    "admin",
    "supervisor",
    "order_staff",
    "dispatch_staff",
    "delivery_manager",
  ]);
  await connectToDatabase();

  const courierDocs = await CourierCompanyModel.find({}).sort({ name: 1 }).lean();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
          Return Orders
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Track parcel returns with mandatory return reasons, dates, courier info, and full order restoration.
        </p>
      </div>

      <ReturnedOrdersClient
        role={profile.role}
        allowSupervisorPaymentConfirm={settings.allow_supervisor_payment_confirm}
        couriers={courierDocs.map((c) => serializeDoc<CourierCompany>(c))}
      />
    </div>
  );
}
