import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { requireApiStaff } from "@/lib/auth/session";
import { canViewReports } from "@/lib/auth/permissions";
import {
  getColomboDateOffset,
  getColomboDateString,
  getColomboDayBoundsUtc,
} from "@/lib/utils/date";
import type {
  OrderRecord,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  StaffActivityLog,
  StaffProfile,
} from "@/types/database";

export async function GET(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canViewReports(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: only Admin and Supervisor can access reports." },
      { status: 403 }
    );
  }

  await connectToDatabase();
  const sp = request.nextUrl.searchParams;
  const reportType = sp.get("reportType") ?? "daily_orders";
  const today = getColomboDateString();
  const dateFrom =
    sp.get("dateFrom") ||
    (reportType === "weekly_orders"
      ? getColomboDateOffset(-6)
      : reportType === "monthly_orders"
        ? getColomboDateOffset(-29)
        : today);
  const dateTo = sp.get("dateTo") || today;
  const orderSource = sp.get("orderSource") ?? "";
  const courierId = sp.get("courierId") ?? "";
  const staffId = sp.get("staffId") ?? "";
  const paymentMethod = sp.get("paymentMethod") ?? "";
  const paymentStatus = sp.get("paymentStatus") ?? "";
  const orderStatus = sp.get("orderStatus") ?? "";

  if (reportType === "staff_performance") {
    const { startIso } = getColomboDayBoundsUtc(dateFrom);
    const { endIso } = getColomboDayBoundsUtc(dateTo);

    const [profileDocs, logDocs] = await Promise.all([
      prisma.staffUser.findMany({
        select: { id: true, full_name: true, email: true, role: true, is_active: true },
      }),
      prisma.staffActivityLog.findMany({
        where: {
          created_at: { gte: new Date(startIso), lte: new Date(endIso) },
        },
        orderBy: { created_at: "desc" },
      }),
    ]);

    const profiles = profileDocs.map((p) =>
      serializeDoc<Pick<StaffProfile, "id" | "full_name" | "email" | "role" | "is_active">>(p)
    );
    const logs = logDocs.map((l) => serializeDoc<StaffActivityLog>(l));

    const rows = profiles
      .filter((p) => !staffId || p.id === staffId)
      .map((p) => {
        const myLogs = logs.filter((l) => l.staff_id === p.id);
        return {
          staff_id: p.id,
          staff_name: p.full_name,
          email: p.email,
          role: p.role,
          is_active: p.is_active ? "Active" : "Inactive",
          orders_created: myLogs.filter((l) => l.action_type === "ORDER_CREATED").length,
          orders_edited: myLogs.filter((l) => l.action_type === "ORDER_UPDATED").length,
          orders_confirmed: myLogs.filter((l) => l.action_type === "ORDER_CONFIRMED").length,
          orders_dispatched: myLogs.filter((l) => l.action_type === "ORDER_DISPATCHED").length,
          orders_delivered: myLogs.filter((l) => l.action_type === "ORDER_DELIVERED").length,
          orders_returned: myLogs.filter((l) => l.action_type === "ORDER_RETURNED").length,
          payments_confirmed: myLogs.filter((l) => l.action_type === "PAYMENT_CONFIRMED").length,
          sheets_exported: myLogs.filter((l) => l.action_type === "COURIER_SHEET_EXPORTED").length,
          total_actions: myLogs.length,
        };
      });

    return NextResponse.json({
      reportType,
      dateFrom,
      dateTo,
      rows,
      summary: {
        totalRecords: rows.length,
        totalActions: rows.reduce((s, r) => s + r.total_actions, 0),
      },
    });
  }

  const where: Prisma.OrderWhereInput = {
    order_date: { gte: dateFrom, lte: dateTo },
  };
  if (orderSource) where.order_source = orderSource as OrderSource;
  if (courierId) where.courier_id = courierId;
  if (staffId) where.created_by = staffId;
  if (paymentMethod) where.payment_method = paymentMethod as PaymentMethod;
  if (paymentStatus) where.payment_status = paymentStatus as PaymentStatus;
  if (orderStatus) where.order_status = orderStatus as OrderStatus;

  if (reportType === "delivered_orders") {
    where.order_status = "DELIVERED";
  } else if (reportType === "returned_orders") {
    where.order_status = "RETURNED";
  } else if (reportType === "unpaid_orders") {
    where.payment_status = {
      in: ["UNPAID", "PARTIALLY_PAID", "VERIFICATION_PENDING"],
    };
  } else if (reportType === "courier_dispatch") {
    where.order_status = {
      in: ["READY_TO_DISPATCH", "DISPATCHED", "DELIVERED"],
    };
  }

  const orderDocs = await prisma.order.findMany({
    where,
    include: { items: true },
    orderBy: { created_at: "desc" },
  });
  const orders = orderDocs.map((o) => serializeDoc<OrderRecord>(o));

  if (reportType === "courier_performance") {
    const map = new Map<
      string,
      {
        courier_name: string;
        total_orders: number;
        dispatched: number;
        delivered: number;
        returned: number;
        delivery_failed: number;
        total_cod_amount: number;
        total_value: number;
      }
    >();

    for (const o of orders) {
      const key = o.courier_name || "Unassigned";
      const cur = map.get(key) ?? {
        courier_name: key,
        total_orders: 0,
        dispatched: 0,
        delivered: 0,
        returned: 0,
        delivery_failed: 0,
        total_cod_amount: 0,
        total_value: 0,
      };
      cur.total_orders += 1;
      if (o.order_status === "DISPATCHED") cur.dispatched += 1;
      if (o.order_status === "DELIVERED") cur.delivered += 1;
      if (o.order_status === "RETURNED") cur.returned += 1;
      if (o.order_status === "DELIVERY_FAILED") cur.delivery_failed += 1;
      cur.total_cod_amount += Number(o.cod_collection_amount || 0);
      cur.total_value += Number(o.grand_total || 0);
      map.set(key, cur);
    }

    return NextResponse.json({
      reportType,
      dateFrom,
      dateTo,
      rows: Array.from(map.values()),
      summary: {
        totalRecords: orders.length,
        totalValue: orders.reduce((s, o) => s + Number(o.grand_total || 0), 0),
      },
    });
  }

  if (reportType === "daily_payment_summary") {
    const byMethod = new Map<
      string,
      {
        payment_method: string;
        order_count: number;
        grand_total: number;
        amount_paid: number;
        outstanding_balance: number;
        cod_to_collect: number;
      }
    >();

    for (const o of orders) {
      if (o.order_status === "CANCELLED") continue;
      const cur = byMethod.get(o.payment_method) ?? {
        payment_method: o.payment_method,
        order_count: 0,
        grand_total: 0,
        amount_paid: 0,
        outstanding_balance: 0,
        cod_to_collect: 0,
      };
      cur.order_count += 1;
      cur.grand_total += Number(o.grand_total || 0);
      cur.amount_paid += Number(o.amount_paid || 0);
      cur.outstanding_balance += Number(o.outstanding_balance || 0);
      cur.cod_to_collect += Number(o.cod_collection_amount || 0);
      byMethod.set(o.payment_method, cur);
    }

    return NextResponse.json({
      reportType,
      dateFrom,
      dateTo,
      rows: Array.from(byMethod.values()),
      orders,
      summary: {
        totalRecords: orders.length,
        totalValue: orders.reduce((s, o) => s + Number(o.grand_total || 0), 0),
        totalPaid: orders.reduce((s, o) => s + Number(o.amount_paid || 0), 0),
        totalOutstanding: orders.reduce((s, o) => s + Number(o.outstanding_balance || 0), 0),
      },
    });
  }

  let returnMap: Record<string, { return_reason: string; return_date: string; return_notes: string | null }> = {};
  if (reportType === "returned_orders" && orders.length > 0) {
    const returns = await prisma.returnRecord.findMany({
      where: {
        order_id: { in: orders.map((o) => o.id) },
        is_active: true,
      },
    });
    returnMap = Object.fromEntries(
      returns.map((r) => [
        String(r.order_id),
        {
          return_reason: r.return_reason,
          return_date: r.return_date,
          return_notes: r.return_notes ?? null,
        },
      ])
    );
  }

  const enrichedOrders = orders.map((o) => ({
    ...o,
    return_reason: returnMap[o.id]?.return_reason ?? null,
    return_date: returnMap[o.id]?.return_date ?? null,
    return_notes: returnMap[o.id]?.return_notes ?? null,
  }));

  return NextResponse.json({
    reportType,
    dateFrom,
    dateTo,
    rows: enrichedOrders,
    summary: {
      totalRecords: enrichedOrders.length,
      totalUnits: enrichedOrders.reduce((s, o) => s + Number(o.quantity || 0), 0),
      totalValue: enrichedOrders.reduce((s, o) => s + Number(o.grand_total || 0), 0),
      totalPaid: enrichedOrders.reduce((s, o) => s + Number(o.amount_paid || 0), 0),
      totalOutstanding: enrichedOrders.reduce((s, o) => s + Number(o.outstanding_balance || 0), 0),
      totalCod: enrichedOrders.reduce((s, o) => s + Number(o.cod_collection_amount || 0), 0),
    },
  });
}
