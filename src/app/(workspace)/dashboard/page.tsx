import React from "react";
import Link from "next/link";
import { FileSpreadsheet, Plus } from "lucide-react";
import { requireStaffPageSession } from "@/lib/auth/session";
import { OrderStatusSectionsStrip } from "@/components/orders/order-status-sections-strip";
import { SupervisorDashboardClient } from "@/components/dashboard/supervisor-dashboard-client";
import { ChristmasGreetingBanner } from "@/components/dashboard/christmas-greeting-banner";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  await requireStaffPageSession(["admin", "supervisor"]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Live order status sections (Confirmed, Processing, Delivered, Return), KPIs, and order analytics across YESMYN.
          </p>
        </div>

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
            <span>Add Orders</span>
          </Link>
        </div>
      </div>

      <ChristmasGreetingBanner />

      <OrderStatusSectionsStrip />

      <SupervisorDashboardClient />
    </div>
  );
}
