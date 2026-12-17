import { NextResponse, type NextRequest } from "next/server";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { requireApiStaff } from "@/lib/auth/session";
import {
  getColomboDateOffset,
  getColomboDateString,
  getColomboDayBoundsUtc,
  getColomboMonthStart,
} from "@/lib/utils/date";
import type { OrderRecord, StaffActivityLog, StaffProfile } from "@/types/database";

export const dynamic = "force-dynamic";

function getIsoWeekLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return `Wk ${dt.toISOString().slice(5, 10)}`;
}

export async function GET(request: NextRequest) {
  const auth = await requireApiStaff(["admin", "supervisor"]);
  if (!auth.ok) return auth.response;

  await connectToDatabase();
  const sp = request.nextUrl.searchParams;
  const preset = sp.get("preset") ?? "30d";
  const todayColombo = getColomboDateString();

  let dateFrom = todayColombo;
  let dateTo = todayColombo;

  if (preset === "today") {
    dateFrom = todayColombo;
    dateTo = todayColombo;
  } else if (preset === "7d") {
    dateFrom = getColomboDateOffset(-6);
    dateTo = todayColombo;
  } else if (preset === "30d") {
    dateFrom = getColomboDateOffset(-29);
    dateTo = todayColombo;
  } else if (preset === "month") {
    dateFrom = getColomboMonthStart();
    dateTo = todayColombo;
  } else if (preset === "custom") {
    dateFrom = sp.get("dateFrom") || getColomboDateOffset(-29);
    dateTo = sp.get("dateTo") || todayColombo;
  }

  const sixMonthsAgo = getColomboDateOffset(-180);
  const { startIso: rangeStartIso } = getColomboDayBoundsUtc(dateFrom);
  const { endIso: rangeEndIso } = getColomboDayBoundsUtc(dateTo);

  const [rangeDocs, snapshotDocs, sixMonthDocs, staffDocs, activityDocs] =
    await Promise.all([
      prisma.order.findMany({
        where: {
          order_date: { gte: dateFrom, lte: dateTo },
        },
        orderBy: { order_date: "asc" },
      }),
      prisma.order.findMany({
        select: {
          order_status: true,
          payment_status: true,
          order_date: true,
          expected_dispatch_date: true,
          grand_total: true,
          outstanding_balance: true,
        },
      }),
      prisma.order.findMany({
        where: {
          order_date: { gte: sixMonthsAgo, lte: todayColombo },
        },
        select: { order_date: true, order_status: true },
      }),
      prisma.staffUser.findMany({
        select: { id: true, full_name: true, role: true, is_active: true },
      }),
      prisma.staffActivityLog.findMany({
        where: {
          created_at: { gte: new Date(rangeStartIso), lte: new Date(rangeEndIso) },
        },
        orderBy: { created_at: "desc" },
        take: 500,
      }),
    ]);

  const rangeOrders = rangeDocs.map((d) => serializeDoc<OrderRecord>(d));
  const allOrdersSnapshot = snapshotDocs;
  const sixMonthOrders = sixMonthDocs;
  const staffProfiles = staffDocs.map((s) =>
    serializeDoc<Pick<StaffProfile, "id" | "full_name" | "role" | "is_active">>(s)
  );
  const activityLogs = activityDocs.map((l) => serializeDoc<StaffActivityLog>(l));

  const kpis = {
    totalOrdersToday: allOrdersSnapshot.filter((o) => o.order_date === todayColombo).length,
    newOrdersToday: allOrdersSnapshot.filter(
      (o) => o.order_date === todayColombo && o.order_status === "NEW"
    ).length,
    processingOrders: allOrdersSnapshot.filter((o) => o.order_status === "PROCESSING").length,
    readyToDispatch: allOrdersSnapshot.filter((o) => o.order_status === "READY_TO_DISPATCH").length,
    dispatchedOrders: allOrdersSnapshot.filter((o) => o.order_status === "DISPATCHED").length,
    deliveredOrders: rangeOrders.filter((o) => o.order_status === "DELIVERED").length,
    returnedOrders: rangeOrders.filter((o) => o.order_status === "RETURNED").length,
    cancelledOrders: rangeOrders.filter((o) => o.order_status === "CANCELLED").length,
    paidOrders: rangeOrders.filter((o) => o.payment_status === "PAID").length,
    unpaidOrders: rangeOrders.filter((o) =>
      ["UNPAID", "PARTIALLY_PAID", "VERIFICATION_PENDING"].includes(o.payment_status)
    ).length,
    verificationPendingCount: allOrdersSnapshot.filter(
      (o) => o.payment_status === "VERIFICATION_PENDING"
    ).length,
    deliveryFailedCount: allOrdersSnapshot.filter((o) => o.order_status === "DELIVERY_FAILED")
      .length,
    overdueDispatchCount: allOrdersSnapshot.filter(
      (o) =>
        ["NEW", "CONFIRMED", "PROCESSING", "READY_TO_DISPATCH"].includes(o.order_status) &&
        o.expected_dispatch_date < todayColombo
    ).length,
    totalRevenueInRange: rangeOrders
      .filter((o) => !["CANCELLED", "RETURNED"].includes(o.order_status))
      .reduce((sum, o) => sum + Number(o.grand_total || 0), 0),
    outstandingInRange: rangeOrders
      .filter((o) => !["CANCELLED", "RETURNED"].includes(o.order_status))
      .reduce((sum, o) => sum + Number(o.outstanding_balance || 0), 0),
  };

  const dailyMap = new Map<string, { date: string; orders: number; delivered: number; returned: number }>();
  for (const o of rangeOrders) {
    const cur = dailyMap.get(o.order_date) ?? {
      date: o.order_date,
      orders: 0,
      delivered: 0,
      returned: 0,
    };
    cur.orders += 1;
    if (o.order_status === "DELIVERED") cur.delivered += 1;
    if (o.order_status === "RETURNED") cur.returned += 1;
    dailyMap.set(o.order_date, cur);
  }
  const dailyVolume = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  const weeklyMap = new Map<string, { week: string; orders: number }>();
  for (const o of sixMonthOrders) {
    const wk = getIsoWeekLabel(String(o.order_date));
    const cur = weeklyMap.get(wk) ?? { week: wk, orders: 0 };
    cur.orders += 1;
    weeklyMap.set(wk, cur);
  }
  const weeklyVolume = Array.from(weeklyMap.values()).slice(-12);

  const monthlyMap = new Map<string, { month: string; orders: number }>();
  for (const o of sixMonthOrders) {
    const monthKey = String(o.order_date).slice(0, 7);
    const cur = monthlyMap.get(monthKey) ?? { month: monthKey, orders: 0 };
    cur.orders += 1;
    monthlyMap.set(monthKey, cur);
  }
  const monthlyVolume = Array.from(monthlyMap.values()).sort((a, b) =>
    a.month.localeCompare(b.month)
  );

  const deliveredVsReturned = [
    { name: "Delivered", count: kpis.deliveredOrders },
    { name: "Returned", count: kpis.returnedOrders },
  ];

  const paidVsUnpaid = [
    { name: "Paid", count: rangeOrders.filter((o) => o.payment_status === "PAID").length },
    { name: "Unpaid", count: rangeOrders.filter((o) => o.payment_status === "UNPAID").length },
    {
      name: "Partial",
      count: rangeOrders.filter((o) => o.payment_status === "PARTIALLY_PAID").length,
    },
    {
      name: "Verifying",
      count: rangeOrders.filter((o) => o.payment_status === "VERIFICATION_PENDING").length,
    },
  ];

  const productMap = new Map<string, { productCode: string; orders: number; units: number }>();
  for (const o of rangeOrders) {
    if (o.order_status === "CANCELLED") continue;
    const code = o.product_code.toUpperCase();
    const cur = productMap.get(code) ?? { productCode: code, orders: 0, units: 0 };
    cur.orders += 1;
    cur.units += Number(o.quantity || 0);
    productMap.set(code, cur);
  }
  const productDistribution = Array.from(productMap.values())
    .sort((a, b) => b.orders - a.orders)
    .slice(0, 10);

  const sizeOrder = ["XS", "S", "M", "L", "XL", "XXL", "Custom"];
  const sizeMap = new Map<string, number>(sizeOrder.map((s) => [s, 0]));
  for (const o of rangeOrders) {
    if (o.order_status === "CANCELLED") continue;
    sizeMap.set(o.size, (sizeMap.get(o.size) ?? 0) + Number(o.quantity || 1));
  }
  const sizeDistribution = sizeOrder.map((size) => ({
    size,
    units: sizeMap.get(size) ?? 0,
  }));

  const staffMap = new Map<
    string,
    {
      staffId: string;
      staffName: string;
      role: string;
      ordersAdded: number;
      ordersUpdated: number;
      ordersDispatched: number;
      ordersProcessed: number;
    }
  >();

  for (const p of staffProfiles) {
    staffMap.set(p.id, {
      staffId: p.id,
      staffName: p.full_name,
      role: p.role,
      ordersAdded: 0,
      ordersUpdated: 0,
      ordersDispatched: 0,
      ordersProcessed: 0,
    });
  }

  for (const log of activityLogs) {
    if (!log.staff_id) continue;
    const entry = staffMap.get(log.staff_id) ?? {
      staffId: log.staff_id,
      staffName: log.staff_name || "Staff",
      role: "order_staff",
      ordersAdded: 0,
      ordersUpdated: 0,
      ordersDispatched: 0,
      ordersProcessed: 0,
    };

    if (log.action_type === "ORDER_CREATED") entry.ordersAdded += 1;
    else if (
      ["ORDER_UPDATED", "ORDER_CONFIRMED", "ORDER_STATUS_UPDATED", "ORDER_RESTORED"].includes(
        log.action_type
      )
    ) {
      entry.ordersUpdated += 1;
      entry.ordersProcessed += 1;
    } else if (log.action_type === "ORDER_DISPATCHED") {
      entry.ordersDispatched += 1;
      entry.ordersProcessed += 1;
    } else if (
      ["ORDER_DELIVERED", "ORDER_RETURNED", "PAYMENT_CONFIRMED", "COURIER_SHEET_EXPORTED"].includes(
        log.action_type
      )
    ) {
      entry.ordersProcessed += 1;
    }

    staffMap.set(log.staff_id, entry);
  }

  const staffActivity = Array.from(staffMap.values()).sort(
    (a, b) =>
      b.ordersAdded + b.ordersProcessed + b.ordersDispatched -
      (a.ordersAdded + a.ordersProcessed + a.ordersDispatched)
  );

  return NextResponse.json(
    {
      dateFrom,
      dateTo,
      todayColombo,
      kpis,
      charts: {
        dailyVolume,
        weeklyVolume,
        monthlyVolume,
        deliveredVsReturned,
        paidVsUnpaid,
        productDistribution,
        sizeDistribution,
      },
      staffActivity,
      recentActivity: activityLogs.slice(0, 20),
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    }
  );
}
