import React from "react";
import { notFound } from "next/navigation";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { requireStaffPageSession } from "@/lib/auth/session";
import { PrintJobSheetClient } from "@/components/stock/print-job-sheet-client";
import type { JobSheetRecord } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function PrintJobSheetPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireStaffPageSession([
    "admin",
    "supervisor",
    "order_staff",
    "dispatch_staff",
  ]);
  const { id } = await params;

  await connectToDatabase();
  const doc = await prisma.jobSheet.findUnique({
    where: { id },
    include: { items: { orderBy: { sort_order: "asc" } } },
  });

  if (!doc) {
    notFound();
  }

  return <PrintJobSheetClient jobSheet={serializeDoc<JobSheetRecord>(doc)} />;
}
