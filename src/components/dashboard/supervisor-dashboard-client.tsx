"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  CreditCard,
  Package,
  RotateCcw,
  Truck,
  XCircle,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  formatLKR,
  getColomboDateOffset,
  getColomboDateString,
} from "@/lib/utils/date";
import { Card } from "@/components/ui/primitives";
import { useChristmasTheme } from "@/components/theme/christmas-provider";
import type { StaffActivityLog } from "@/types/database";

interface DashboardPayload {
  dateFrom: string;
  dateTo: string;
  todayColombo: string;
  kpis: {
    totalOrdersToday: number;
    newOrdersToday: number;
    processingOrders: number;
    readyToDispatch: number;
    dispatchedOrders: number;
    deliveredOrders: number;
    returnedOrders: number;
    cancelledOrders: number;
    paidOrders: number;
    unpaidOrders: number;
    verificationPendingCount: number;
    deliveryFailedCount: number;
    overdueDispatchCount: number;
    totalRevenueInRange: number;
    outstandingInRange: number;
  };
  charts: {
    dailyVolume: Array<{ date: string; orders: number; delivered: number; returned: number }>;
    weeklyVolume: Array<{ week: string; orders: number }>;
    monthlyVolume: Array<{ month: string; orders: number }>;
    deliveredVsReturned: Array<{ name: string; count: number }>;
    paidVsUnpaid: Array<{ name: string; count: number }>;
    productDistribution: Array<{ productCode: string; orders: number; units: number }>;
    sizeDistribution: Array<{ size: string; units: number }>;
  };
  staffActivity: Array<{
    staffId: string;
    staffName: string;
    role: string;
    ordersAdded: number;
    ordersUpdated: number;
    ordersDispatched: number;
    ordersProcessed: number;
  }>;
  recentActivity: StaffActivityLog[];
}

const PRESETS = [
  { id: "today", label: "Today" },
  { id: "7d", label: "Last 7 Days" },
  { id: "30d", label: "Last 30 Days" },
  { id: "month", label: "This Month" },
  { id: "custom", label: "Custom Range" },
] as const;

export function SupervisorDashboardClient() {
  const today = getColomboDateString();
  const [preset, setPreset] = useState<(typeof PRESETS)[number]["id"]>("30d");
  const [customFrom, setCustomFrom] = useState(() => getColomboDateOffset(-29));
  const [customTo, setCustomTo] = useState(today);
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const { mounted, isChristmasActive } = useChristmasTheme();
  const xmas = mounted && isChristmasActive;

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ preset });
      if (preset === "custom") {
        params.set("dateFrom", customFrom);
        params.set("dateTo", customTo);
      }
      const res = await fetch(`/api/dashboard?${params.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json()) as DashboardPayload;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }, [preset, customFrom, customTo]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const handler = () => loadDashboard();
    window.addEventListener("yesmyn:orders-updated", handler);
    return () => window.removeEventListener("yesmyn:orders-updated", handler);
  }, [loadDashboard]);

  if (loading && !data) {
    return (
      <Card className="p-12 text-center text-sm text-zinc-500">
        Loading real-time YESMYN operations dashboard...
      </Card>
    );
  }

  const kpis = data?.kpis;
  const charts = data?.charts;

  const kpiCards = [
    {
      label: "Total Orders Today",
      value: kpis?.totalOrdersToday ?? 0,
      icon: Package,
      sub: `LK Date: ${data?.todayColombo ?? today}`,
    },
    {
      label: "New Orders Today",
      value: kpis?.newOrdersToday ?? 0,
      icon: Clock,
      sub: "Awaiting confirmation",
    },
    {
      label: "Processing Orders",
      value: kpis?.processingOrders ?? 0,
      icon: Package,
      sub: "Active packing / prep",
    },
    {
      label: "Ready to Dispatch",
      value: kpis?.readyToDispatch ?? 0,
      icon: Truck,
      sub: "Awaiting courier pickup",
    },
    {
      label: "Dispatched Orders",
      value: kpis?.dispatchedOrders ?? 0,
      icon: Truck,
      sub: "Currently in transit",
    },
    {
      label: "Delivered Orders",
      value: kpis?.deliveredOrders ?? 0,
      icon: CheckCircle2,
      sub: "In selected range",
    },
    {
      label: "Returned Orders",
      value: kpis?.returnedOrders ?? 0,
      icon: RotateCcw,
      sub: "In selected range",
    },
    {
      label: "Cancelled Orders",
      value: kpis?.cancelledOrders ?? 0,
      icon: XCircle,
      sub: "In selected range",
    },
    {
      label: "Paid Orders",
      value: kpis?.paidOrders ?? 0,
      icon: CreditCard,
      sub: `Revenue: ${formatLKR(kpis?.totalRevenueInRange ?? 0)}`,
    },
    {
      label: "Unpaid / Pending Orders",
      value: kpis?.unpaidOrders ?? 0,
      icon: CreditCard,
      sub: `Balance: ${formatLKR(kpis?.outstandingInRange ?? 0)}`,
    },
  ];

  const hasAlerts =
    (kpis?.verificationPendingCount ?? 0) > 0 ||
    (kpis?.deliveryFailedCount ?? 0) > 0 ||
    (kpis?.overdueDispatchCount ?? 0) > 0;

  return (
    <div className="space-y-6">
      {/* Date Range Filters */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                  preset === p.id
                    ? "bg-zinc-950 text-white shadow-sm"
                    : "border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {preset === "custom" ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="h-9 rounded-xl border border-zinc-200 px-3"
              />
              <span className="text-zinc-400">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="h-9 rounded-xl border border-zinc-200 px-3"
              />
            </div>
          ) : (
            <div className="text-xs text-zinc-500">
              Showing data from{" "}
              <span className="font-medium text-zinc-900">{data?.dateFrom}</span> to{" "}
              <span className="font-medium text-zinc-900">{data?.dateTo}</span> (Asia/Colombo)
            </div>
          )}
        </div>
      </Card>

      {/* Immediate Attention Alerts */}
      {hasAlerts && (
        <div className="grid gap-3 md:grid-cols-3">
          {(kpis?.overdueDispatchCount ?? 0) > 0 && (
            <Link
              href="/orders"
              className="flex items-center justify-between rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 transition hover:bg-amber-50"
            >
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  <strong>{kpis?.overdueDispatchCount}</strong> pending order(s) past expected dispatch date
                </span>
              </div>
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          )}
          {(kpis?.verificationPendingCount ?? 0) > 0 && (
            <Link
              href="/orders"
              className="flex items-center justify-between rounded-2xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-sky-900 transition hover:bg-sky-50"
            >
              <div className="flex items-center gap-2.5">
                <CreditCard className="h-4 w-4 shrink-0 text-sky-700" />
                <span>
                  <strong>{kpis?.verificationPendingCount}</strong> bank transfer(s) awaiting verification
                </span>
              </div>
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          )}
          {(kpis?.deliveryFailedCount ?? 0) > 0 && (
            <Link
              href="/orders"
              className="flex items-center justify-between rounded-2xl border border-rose-200 bg-rose-50/70 px-4 py-3 text-xs text-rose-900 transition hover:bg-rose-50"
            >
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" />
                <span>
                  <strong>{kpis?.deliveryFailedCount}</strong> order(s) marked Delivery Failed
                </span>
              </div>
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      )}

      {/* 10 KPI Cards */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
        {kpiCards.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card
              key={kpi.label}
              className={`p-4 ${
                xmas
                  ? "bg-gradient-to-b from-white to-[#F5F5F0]/60 hover:border-[#C6A45B]/55"
                  : ""
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-500">{kpi.label}</span>
                <Icon
                  className={`h-4 w-4 ${xmas ? "text-[#C6A45B]" : "text-zinc-400"}`}
                />
              </div>
              <div
                className={`mt-2 text-2xl font-semibold tracking-tight ${
                  xmas ? "text-[#123D32]" : "text-zinc-950"
                }`}
              >
                {kpi.value}
              </div>
              <div className="mt-1 truncate text-[11px] text-zinc-400">{kpi.sub}</div>
            </Card>
          );
        })}
      </div>

      {/* Charts Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h3 className="mb-4 text-sm font-semibold text-zinc-950">
            Daily Order Volume
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={charts?.dailyVolume ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#71717a" }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#71717a" }} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="orders"
                  name="Orders"
                  stroke={xmas ? "#123D32" : "#09090b"}
                  fill={xmas ? "#C6A45B" : "#e4e4e7"}
                  fillOpacity={xmas ? 0.25 : 1}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <h3 className="mb-4 text-sm font-semibold text-zinc-950">
            Weekly Order Volume
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts?.weeklyVolume ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                <XAxis dataKey="week" tick={{ fontSize: 11, fill: "#71717a" }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#71717a" }} />
                <Tooltip />
                <Bar
                  dataKey="orders"
                  name="Orders"
                  fill={xmas ? "#174B3B" : "#18181b"}
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <h3 className="mb-4 text-sm font-semibold text-zinc-950">
            Monthly Order Volume
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts?.monthlyVolume ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#71717a" }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#71717a" }} />
                <Tooltip />
                <Bar
                  dataKey="orders"
                  name="Orders"
                  fill={xmas ? "#C6A45B" : "#52525b"}
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <div className="grid gap-6 sm:grid-cols-2">
          <Card className="p-5">
            <h3 className="mb-4 text-sm font-semibold text-zinc-950">
              Delivered vs Returned
            </h3>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={charts?.deliveredVsReturned ?? []}
                    dataKey="count"
                    nameKey="name"
                    innerRadius={45}
                    outerRadius={72}
                    paddingAngle={4}
                  >
                    <Cell fill={xmas ? "#174B3B" : "#059669"} />
                    <Cell fill={xmas ? "#B83A42" : "#e11d48"} />
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card className="p-5">
            <h3 className="mb-4 text-sm font-semibold text-zinc-950">
              Paid vs Unpaid
            </h3>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={charts?.paidVsUnpaid ?? []}
                    dataKey="count"
                    nameKey="name"
                    innerRadius={45}
                    outerRadius={72}
                    paddingAngle={3}
                  >
                    <Cell fill={xmas ? "#123D32" : "#09090b"} />
                    <Cell fill={xmas ? "#C6A45B" : "#a1a1aa"} />
                    <Cell fill={xmas ? "#174B3B" : "#d97706"} />
                    <Cell fill={xmas ? "#B83A42" : "#0284c7"} />
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>

        <Card className="p-5">
          <h3 className="mb-4 text-sm font-semibold text-zinc-950">
            Product-Wise Order Distribution
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts?.productDistribution ?? []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                <YAxis
                  dataKey="productCode"
                  type="category"
                  width={90}
                  tick={{ fontSize: 11, fill: "#18181b" }}
                />
                <Tooltip />
                <Bar
                  dataKey="orders"
                  name="Orders"
                  fill={xmas ? "#123D32" : "#18181b"}
                  radius={[0, 6, 6, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <h3 className="mb-4 text-sm font-semibold text-zinc-950">
            Size-Wise Distribution (Units)
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts?.sizeDistribution ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" />
                <XAxis dataKey="size" tick={{ fontSize: 11, fill: "#18181b" }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#71717a" }} />
                <Tooltip />
                <Bar
                  dataKey="units"
                  name="Units"
                  fill={xmas ? "#174B3B" : "#3f3f46"}
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </div>
  );
}
