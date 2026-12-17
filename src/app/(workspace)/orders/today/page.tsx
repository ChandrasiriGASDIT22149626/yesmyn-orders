import React from "react";
import { requireStaffPageSession } from "@/lib/auth/session";
import { connectToDatabase, serializeDoc } from "@/lib/db/mongodb";
import { CourierCompanyModel } from "@/lib/db/models";
import { getColomboDateString } from "@/lib/utils/date";
import { TodaysOrdersClient } from "@/components/orders/todays-orders-client";
import type { CourierCompany } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function TodaysOrdersPage() {
  const { profile, settings } = await requireStaffPageSession([
    "admin",
    "supervisor",
    "order_staff",
    "dispatch_staff",
  ]);
  await connectToDatabase();

  const courierDocs = await CourierCompanyModel.find({}).sort({ name: 1 }).lean();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
          Today&apos;s Orders
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Daily orders evaluated in Sri Lankan timezone (Asia/Colombo) with bulk detail copy and dispatch readiness tracking.
        </p>
      </div>

      <TodaysOrdersClient
        role={profile.role}
        allowSupervisorPaymentConfirm={settings.allow_supervisor_payment_confirm}
        couriers={courierDocs.map((c) => serializeDoc<CourierCompany>(c))}
        initialDate={getColomboDateString()}
      />
    </div>
  );
}
