import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { requireApiStaff } from "@/lib/auth/session";
import { canAccessRoute } from "@/lib/auth/permissions";
import type { JobSheetRecord, JobSheetStatus } from "@/types/database";

export const dynamic = "force-dynamic";

const VALID_STATUSES: JobSheetStatus[] = ["PENDING", "IN_PRODUCTION", "COMPLETED"];

export async function GET(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canAccessRoute(auth.profile.role, "job_sheets")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectToDatabase();
  const sp = request.nextUrl.searchParams;
  const search = (sp.get("search") ?? "").trim();
  const status = sp.get("status") ?? "";
  const dateFrom = sp.get("dateFrom") ?? "";
  const dateTo = sp.get("dateTo") ?? "";

  const conditions: Prisma.JobSheetWhereInput[] = [];

  if (search) {
    conditions.push({
      OR: [
        { job_sheet_number: { contains: search, mode: "insensitive" } },
        { prepared_by: { contains: search, mode: "insensitive" } },
        {
          items: {
            some: {
              OR: [
                { product_name: { contains: search, mode: "insensitive" } },
                { style_code: { contains: search, mode: "insensitive" } },
              ],
            },
          },
        },
      ],
    });
  }

  if (status && VALID_STATUSES.includes(status as JobSheetStatus)) {
    conditions.push({ status: status as JobSheetStatus });
  }

  if (dateFrom || dateTo) {
    const range: Prisma.StringFilter = {};
    if (dateFrom) range.gte = dateFrom;
    if (dateTo) range.lte = dateTo;
    conditions.push({ generated_date: range });
  }

  const where: Prisma.JobSheetWhereInput = conditions.length > 0 ? { AND: conditions } : {};

  const docs = await prisma.jobSheet.findMany({
    where,
    include: { items: { orderBy: { sort_order: "asc" } } },
    orderBy: [{ created_at: "desc" }],
  });

  return NextResponse.json(
    {
      jobSheets: docs.map((d) => serializeDoc<JobSheetRecord>(d)),
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    }
  );
}
