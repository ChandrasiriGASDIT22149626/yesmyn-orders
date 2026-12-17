import React from "react";
import Link from "next/link";
import { FileSpreadsheet, Plus } from "lucide-react";
import { requireStaffPageSession } from "@/lib/auth/session";
import { connectToDatabase, serializeDoc } from "@/lib/db/mongodb";
import { CourierCompanyModel } from "@/lib/db/models";
import { canCreateOrders } from "@/lib/auth/permissions";
import { OrdersTableClient } from "@/components/orders/orders-table-client";
import type { CourierCompany } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function ConfirmedOrdersPage() {
  const { profile, settings } = await requireStaffPageSession();
  await connectToDatabase();

  const courierDocs = await CourierCompanyModel.find({}).sort({ name: 1 }).lean();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
              Confirmed Orders
            </h1>
            <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
              Confirmed
            </span>
          </div>
          <p className="mt-1 text-sm text-zinc-500">
            Orders classified as Confirmed from Excel uploads or manual verification.
          </p>
        </div>

        {canCreateOrders(profile.role) && (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/orders/new?tab=excel"
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>Upload Excel</span>
            </Link>
            <Link
              href="/orders/new"
              className="inline-flex items-center gap-2 rounded-xl bg-zinc-950 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-zinc-800"
            >
              <Plus className="h-4 w-4" />
              <span>Add Order</span>
            </Link>
          </div>
        )}
      </div>

      <OrdersTableClient
        role={profile.role}
        allowSupervisorPaymentConfirm={settings.allow_supervisor_payment_confirm}
        couriers={courierDocs.map((c) => serializeDoc<CourierCompany>(c))}
        initialView="confirmed"
        lockSingleView
      />
    </div>
  );
}
