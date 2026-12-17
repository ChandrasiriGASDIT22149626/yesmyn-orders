import React from "react";
import { requireStaffPageSession } from "@/lib/auth/session";
import { canManageJobSheets } from "@/lib/auth/permissions";
import { JobSheetsClient } from "@/components/stock/job-sheets-client";

export const dynamic = "force-dynamic";

export default async function JobSheetsPage() {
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
          Job Sheets
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          View, download A4 PDF, print, edit, and track production status for all generated job sheets.
        </p>
      </div>

      <JobSheetsClient canManage={canManageJobSheets(profile.role)} />
    </div>
  );
}
