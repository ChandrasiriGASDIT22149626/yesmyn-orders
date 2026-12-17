"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  Plus,
  Search,
  ShoppingBag,
} from "lucide-react";
import {
  ALL_ORDER_STATUSES,
  ORDER_SIZES,
  ORDER_SOURCES,
  ORDER_STATUS_CONFIG,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_CONFIG,
} from "@/lib/constants";
import {
  canCreateOrders,
  canEditOrderDetails,
  canRestoreOrderStatus,
  getAllowedTargetStatuses,
} from "@/lib/auth/permissions";
import { formatDisplayDate, formatLKR, getColomboDateString } from "@/lib/utils/date";
import { buildOrdersReportWorkbook, downloadWorkbook } from "@/lib/excel/exports";
import {
  Card,
  ConfirmDialog,
  EmptyState,
  PaymentBadge,
  SourceBadge,
  StatusBadge,
} from "@/components/ui/primitives";
import {
  MiniCopyChip,
  QuickCopyDetailsButton,
} from "@/components/orders/quick-copy-buttons";
import {
  PaymentManagementModal,
  RestoreOrderModal,
  ReturnOrderModal,
} from "@/components/orders/order-action-modals";
import {
  CreateOrderModal,
  DeleteOrderModal,
  EditOrderModal,
  OrderRowActionsMenu,
  ViewOrderModal,
} from "@/components/orders/order-crud-modals";
import { useToast } from "@/components/ui/toast-provider";
import type { CourierCompany, OrderRecord, OrderStatus, StaffRole } from "@/types/database";

export type OrdersTableView = "pending" | "all" | "confirmed" | "processing";

interface OrderSectionCounts {
  all: number;
  pending: number;
  CONFIRMED: number;
  PROCESSING: number;
  DELIVERED: number;
  RETURNED: number;
}

export function OrdersTableClient({
  role,
  allowSupervisorPaymentConfirm,
  couriers,
  initialView = "pending",
  lockSingleView = false,
}: {
  role: StaffRole;
  allowSupervisorPaymentConfirm: boolean;
  couriers: CourierCompany[];
  initialView?: OrdersTableView;
  lockSingleView?: boolean;
}) {
  const toast = useToast();
  const [view, setView] = useState<OrdersTableView>(initialView);

  useEffect(() => {
    setView(initialView);
    setPage(1);
  }, [initialView]);
  const [counts, setCounts] = useState<OrderSectionCounts | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  // Filters
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [orderDate, setOrderDate] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [size, setSize] = useState("");
  const [productCode, setProductCode] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("");
  const [orderStatus, setOrderStatus] = useState("");
  const [orderSource, setOrderSource] = useState("");
  const [courierId, setCourierId] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");
  const [showFilters, setShowFilters] = useState(false);

  // Action Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [viewTarget, setViewTarget] = useState<OrderRecord | null>(null);
  const [editTarget, setEditTarget] = useState<OrderRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OrderRecord | null>(null);
  const [returnTarget, setReturnTarget] = useState<OrderRecord | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<OrderRecord | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<OrderRecord | null>(null);
  const [confirmStatusTarget, setConfirmStatusTarget] = useState<{
    order: OrderRecord;
    newStatus: OrderStatus;
  } | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        view,
        page: String(page),
        pageSize: String(pageSize),
        sort,
      });
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (orderDate) params.set("orderDate", orderDate);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      if (size) params.set("size", size);
      if (productCode) params.set("productCode", productCode);
      if (paymentStatus) params.set("paymentStatus", paymentStatus);
      if (orderStatus) params.set("orderStatus", orderStatus);
      if (orderSource) params.set("orderSource", orderSource);
      if (courierId) params.set("courierId", courierId);

      const res = await fetch(`/api/orders?${params.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        toast.error("Failed to load orders", json.error);
        return;
      }
      setOrders(json.orders ?? []);
      setTotalCount(json.totalCount ?? 0);
    } finally {
      setLoading(false);
    }
  }, [
    view,
    page,
    sort,
    debouncedSearch,
    orderDate,
    dateFrom,
    dateTo,
    size,
    productCode,
    paymentStatus,
    orderStatus,
    orderSource,
    courierId,
    toast,
  ]);

  const fetchCounts = useCallback(async () => {
    try {
      const res = await fetch("/api/orders/counts", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setCounts(json);
      }
    } catch {
      // Ignore transient count fetch errors
    }
  }, []);

  useEffect(() => {
    fetchOrders();
    fetchCounts();
  }, [fetchOrders, fetchCounts]);

  useEffect(() => {
    const handler = () => {
      fetchCounts();
      fetchOrders();
    };
    window.addEventListener("yesmyn:orders-updated", handler);
    return () => window.removeEventListener("yesmyn:orders-updated", handler);
  }, [fetchCounts, fetchOrders]);

  function handleStatusSelect(order: OrderRecord, newStatus: OrderStatus) {
    if (newStatus === "RETURNED") {
      setReturnTarget(order);
      return;
    }
    if (["DISPATCHED", "DELIVERED", "CANCELLED"].includes(newStatus)) {
      setConfirmStatusTarget({ order, newStatus });
      return;
    }
    executeStatusChange(order, newStatus);
  }

  async function executeStatusChange(order: OrderRecord, newStatus: OrderStatus) {
    setUpdatingStatus(true);
    try {
      const useRestore =
        !getAllowedTargetStatuses(role, order.order_status).includes(newStatus) &&
        canRestoreOrderStatus(role, order.order_status);
      const res = await fetch(`/api/orders/${order.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ new_status: newStatus, is_restore: useRestore }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error("Status update blocked", json.error);
        return;
      }

      toast.success(
        `Updated to ${ORDER_STATUS_CONFIG[newStatus].label}`,
        order.order_number
      );
      setConfirmStatusTarget(null);
      window.dispatchEvent(new Event("yesmyn:orders-updated"));
      fetchOrders();
      fetchCounts();
    } finally {
      setUpdatingStatus(false);
    }
  }

  function clearFilters() {
    setSearch("");
    setDebouncedSearch("");
    setOrderDate("");
    setDateFrom("");
    setDateTo("");
    setSize("");
    setProductCode("");
    setPaymentStatus("");
    setOrderStatus("");
    setOrderSource("");
    setCourierId("");
    setSort("newest");
    setPage(1);
  }

  function handleExportCurrentPage() {
    if (orders.length === 0) {
      toast.info("No orders to export");
      return;
    }
    const today = getColomboDateString();
    const viewTitle =
      view === "pending"
        ? "PENDING ORDERS"
        : view === "confirmed"
          ? "CONFIRMED ORDERS"
          : view === "processing"
            ? "PROCESSING ORDERS"
            : "ALL ORDERS";
    const { workbook, fileName } = buildOrdersReportWorkbook({
      title: `YESMYN – ${viewTitle}`,
      subtitle: `Exported on ${today} (Page ${page})`,
      fileName: `YESMYN_Orders_${today}.xlsx`,
      orders,
    });
    downloadWorkbook(workbook, fileName);
    toast.success("Excel downloaded", fileName);
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const canCreate = canCreateOrders(role);
  const canEdit = canEditOrderDetails(role);

  return (
    <div className="space-y-4">
      {/* Top View Tabs & Search Bar */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {!lockSingleView ? (
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-50 p-1">
              <button
                type="button"
                onClick={() => {
                  setView("all");
                  setOrderStatus("");
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  view === "all"
                    ? "bg-zinc-950 text-white shadow-sm"
                    : "text-zinc-600 hover:text-zinc-950"
                }`}
              >
                <span>All Orders</span>
                {counts && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                      view === "all" ? "bg-white/15 text-white" : "bg-zinc-200 text-zinc-700"
                    }`}
                  >
                    {counts.all}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setView("pending");
                  setOrderStatus("");
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  view === "pending"
                    ? "bg-zinc-950 text-white shadow-sm"
                    : "text-zinc-600 hover:text-zinc-950"
                }`}
              >
                <span>Pending</span>
                {counts && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                      view === "pending" ? "bg-white/15 text-white" : "bg-zinc-200 text-zinc-700"
                    }`}
                  >
                    {counts.pending}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setView("confirmed");
                  setOrderStatus("");
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  view === "confirmed"
                    ? "bg-zinc-950 text-white shadow-sm"
                    : "text-zinc-600 hover:text-zinc-950"
                }`}
              >
                <span>Confirmed</span>
                {counts && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                      view === "confirmed"
                        ? "bg-white/15 text-white"
                        : "bg-indigo-100 text-indigo-700"
                    }`}
                  >
                    {counts.CONFIRMED}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setView("processing");
                  setOrderStatus("");
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  view === "processing"
                    ? "bg-zinc-950 text-white shadow-sm"
                    : "text-zinc-600 hover:text-zinc-950"
                }`}
              >
                <span>Processing</span>
                {counts && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                      view === "processing"
                        ? "bg-white/15 text-white"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {counts.PROCESSING}
                  </span>
                )}
              </button>
              <Link
                href="/orders/delivered"
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:text-zinc-950"
              >
                <span>Delivered</span>
                {counts && (
                  <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700">
                    {counts.DELIVERED}
                  </span>
                )}
              </Link>
              <Link
                href="/orders/returned"
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:text-zinc-950"
              >
                <span>Return</span>
                {counts && (
                  <span className="rounded-full bg-rose-100 px-1.5 py-0.5 font-mono text-[10px] text-rose-700">
                    {counts.RETURNED}
                  </span>
                )}
              </Link>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-1.5 font-medium text-zinc-800">
                <span>
                  Section Total: <strong className="font-mono">{totalCount}</strong>
                </span>
              </span>
              <Link
                href="/orders/confirmed"
                className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                  view === "confirmed"
                    ? "bg-indigo-600 text-white"
                    : "border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                Confirmed {counts ? `(${counts.CONFIRMED})` : ""}
              </Link>
              <Link
                href="/orders/processing"
                className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                  view === "processing"
                    ? "bg-amber-600 text-white"
                    : "border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                Processing {counts ? `(${counts.PROCESSING})` : ""}
              </Link>
              <Link
                href="/orders/delivered"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 font-medium text-zinc-600 transition hover:bg-zinc-50"
              >
                Delivered {counts ? `(${counts.DELIVERED})` : ""}
              </Link>
              <Link
                href="/orders/returned"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 font-medium text-zinc-600 transition hover:bg-zinc-50"
              >
                Return {counts ? `(${counts.RETURNED})` : ""}
              </Link>
            </div>
          )}

          <div className="flex flex-1 flex-wrap items-center gap-2 lg:justify-end">
            <div className="relative min-w-[220px] flex-1 lg:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Order ID, Customer Name, Contact No..."
                className="h-9 w-full rounded-xl border border-zinc-200 bg-white pr-3 pl-9 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
              />
            </div>

            <input
              type="date"
              aria-label="Filter by Order Date"
              title="Filter by Order Date"
              value={orderDate}
              onChange={(e) => {
                setOrderDate(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-xl border border-zinc-200 bg-white px-2.5 text-xs text-zinc-700 focus:border-zinc-950 focus:outline-none"
            />

            <select
              aria-label="Filter by Payment Status"
              value={paymentStatus}
              onChange={(e) => {
                setPaymentStatus(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-xl border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 focus:border-zinc-950 focus:outline-none"
            >
              <option value="">All Payments</option>
              {Object.entries(PAYMENT_STATUS_CONFIG).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>

            {!lockSingleView && (
              <select
                aria-label="Filter by Order Status"
                value={orderStatus}
                onChange={(e) => {
                  const val = e.target.value;
                  setOrderStatus(val);
                  if (val && view !== "all") {
                    setView("all");
                  }
                  setPage(1);
                }}
                className="h-9 rounded-xl border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 focus:border-zinc-950 focus:outline-none"
              >
                <option value="">All Statuses</option>
                {ALL_ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {ORDER_STATUS_CONFIG[s].label}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setShowFilters((s) => !s)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition ${
                showFilters
                  ? "border-zinc-950 bg-zinc-950 text-white"
                  : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              <span>More</span>
            </button>

            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as "newest" | "oldest");
                setPage(1);
              }}
              className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 focus:border-zinc-950 focus:outline-none"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
            </select>

            <button
              type="button"
              onClick={handleExportCurrentPage}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export</span>
            </button>

            {canCreate && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-950 px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add New Order</span>
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Database Filters */}
        {showFilters && (
          <div className="mt-4 grid gap-3 border-t border-zinc-100 pt-4 sm:grid-cols-2 md:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                Date From
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-xl border border-zinc-200 px-3 text-xs focus:border-zinc-950 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                Date To
              </label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-xl border border-zinc-200 px-3 text-xs focus:border-zinc-950 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                Order Source
              </label>
              <select
                value={orderSource}
                onChange={(e) => {
                  setOrderSource(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-xl border border-zinc-200 px-3 text-xs focus:border-zinc-950 focus:outline-none"
              >
                <option value="">All Sources</option>
                {ORDER_SOURCES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                Order Status
              </label>
              <select
                value={orderStatus}
                onChange={(e) => {
                  setOrderStatus(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-xl border border-zinc-200 px-3 text-xs focus:border-zinc-950 focus:outline-none"
              >
                <option value="">All Statuses</option>
                {ALL_ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {ORDER_STATUS_CONFIG[s].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                Payment Status
              </label>
              <select
                value={paymentStatus}
                onChange={(e) => {
                  setPaymentStatus(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-xl border border-zinc-200 px-3 text-xs focus:border-zinc-950 focus:outline-none"
              >
                <option value="">All Payment Statuses</option>
                {Object.entries(PAYMENT_STATUS_CONFIG).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                Size
              </label>
              <select
                value={size}
                onChange={(e) => {
                  setSize(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-xl border border-zinc-200 px-3 text-xs focus:border-zinc-950 focus:outline-none"
              >
                <option value="">All Sizes</option>
                {ORDER_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                Product Code
              </label>
              <input
                type="text"
                value={productCode}
                onChange={(e) => {
                  setProductCode(e.target.value);
                  setPage(1);
                }}
                placeholder="e.g. YM-TS01"
                className="h-9 w-full rounded-xl border border-zinc-200 px-3 text-xs focus:border-zinc-950 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                Courier Provider
              </label>
              <select
                value={courierId}
                onChange={(e) => {
                  setCourierId(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-xl border border-zinc-200 px-3 text-xs focus:border-zinc-950 focus:outline-none"
              >
                <option value="">All Couriers</option>
                <option value="unassigned">Unassigned</option>
                {couriers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end sm:col-span-2 md:col-span-4">
              <button
                type="button"
                onClick={clearFilters}
                className="text-xs font-medium text-zinc-600 underline-offset-2 hover:text-zinc-950 hover:underline"
              >
                Clear all filters
              </button>
            </div>
          </div>
        )}
      </Card>

      {/* Orders Table */}
      {loading ? (
        <Card className="p-12 text-center text-sm text-zinc-500">
          Loading orders from PostgreSQL...
        </Card>
      ) : orders.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag className="h-5 w-5" />}
          title={
            view === "pending"
              ? "No active pending orders match these filters"
              : "No orders found"
          }
          description="Try adjusting your search or filter criteria, or create a new order."
          action={
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-900 hover:bg-zinc-50"
            >
              Reset Filters
            </button>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/80 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                  <th className="px-4 py-3">Order No</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Customer &amp; Copy</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Size / Qty</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {orders.map((order) => {
                  const targets = getAllowedTargetStatuses(role, order.order_status);

                  return (
                    <tr
                      key={order.id}
                      className="transition-colors hover:bg-zinc-50/70"
                    >
                      <td className="px-4 py-3.5 align-top">
                        <Link
                          href={`/orders/${order.id}`}
                          className="font-mono text-xs font-semibold text-zinc-950 hover:underline"
                        >
                          {order.order_number}
                        </Link>
                        <div className="mt-1">
                          <SourceBadge
                            source={order.order_source}
                            autoImported={order.intake_type === "auto_import"}
                          />
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs text-zinc-600 whitespace-nowrap">
                        <div>{formatDisplayDate(order.order_date)}</div>
                        <div className="mt-0.5 text-[11px] text-zinc-400">
                          Disp: {formatDisplayDate(order.expected_dispatch_date)}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="font-medium text-zinc-950">
                          {order.customer_name}
                        </div>
                        <div className="mt-0.5 max-w-[230px] truncate text-xs text-zinc-500">
                          {order.delivery_address}, {order.city} ({order.district})
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          <MiniCopyChip
                            label="Phone"
                            value={order.customer_phone}
                            icon="phone"
                          />
                          <MiniCopyChip
                            label="Addr"
                            value={`${order.delivery_address}, ${order.city}, ${order.district}`}
                            icon="address"
                          />
                          <MiniCopyChip
                            label="Order"
                            value={order.order_number}
                            icon="order"
                          />
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top font-mono text-xs text-zinc-700 whitespace-nowrap">
                        {order.customer_phone}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        {order.items && order.items.length > 1 ? (
                          <div className="space-y-1">
                            <span className="inline-flex rounded-md border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-700">
                              {order.items.length} products
                            </span>
                            {order.items.slice(0, 3).map((it, idx) => (
                              <div key={it.id || idx} className="max-w-[190px] truncate text-[11px] text-zinc-700">
                                <span className="font-medium text-zinc-950">{it.product_name || it.product_code}</span>
                                {" · "}
                                {it.size}
                                {it.colour ? ` · ${it.colour}` : ""} ×{it.quantity}
                              </div>
                            ))}
                            {order.items.length > 3 && (
                              <div className="text-[10px] text-zinc-400">
                                +{order.items.length - 3} more...
                              </div>
                            )}
                          </div>
                        ) : (
                          <>
                            <div className="font-mono text-xs font-semibold text-zinc-900">
                              {order.product_name || order.product_code}
                            </div>
                            {order.product_name && order.product_name !== order.product_code && (
                              <div className="mt-0.5 max-w-[160px] truncate font-mono text-[11px] text-zinc-400">
                                {order.product_code}
                              </div>
                            )}
                            <div className="mt-1">
                              <MiniCopyChip
                                label="Code"
                                value={order.product_code}
                                icon="product"
                              />
                            </div>
                          </>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs text-zinc-700 whitespace-nowrap">
                        <div>
                          <span className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 font-medium">
                            {order.size === "Custom" && order.custom_size_details
                              ? order.custom_size_details
                              : order.size}
                          </span>
                          <span className="ml-1.5 text-zinc-500">× {order.quantity}</span>
                        </div>
                        {order.colour && (
                          <div className="mt-1 max-w-[120px] truncate text-[11px] text-zinc-500">
                            {order.colour}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <PaymentBadge status={order.payment_status} />
                        <div className="mt-1 text-[11px] text-zinc-500">
                          {PAYMENT_METHOD_LABELS[order.payment_method]?.short} ·{" "}
                          {formatLKR(order.grand_total)}
                        </div>
                        {Number(order.cod_collection_amount) > 0 && (
                          <div className="font-mono text-[11px] font-medium text-emerald-700">
                            COD: {formatLKR(order.cod_collection_amount)}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <StatusBadge status={order.order_status} />
                        {(order.courier_name || order.tracking_number) && (
                          <div className="mt-1 max-w-[155px] truncate text-[11px] text-zinc-500">
                            {[order.courier_name, order.tracking_number]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        )}
                        {targets.length > 0 && (
                          <select
                            aria-label={`Change status for ${order.order_number}`}
                            value=""
                            onChange={(e) => {
                              if (e.target.value) {
                                handleStatusSelect(order, e.target.value as OrderStatus);
                              }
                            }}
                            className="mt-2 h-7 w-full max-w-[155px] rounded-lg border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-700 focus:border-zinc-950 focus:outline-none"
                          >
                            <option value="">Move status...</option>
                            {targets.map((st) => (
                              <option key={st} value={st}>
                                → {ORDER_STATUS_CONFIG[st].label}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top text-right">
                        <div className="flex flex-col items-end gap-1.5">
                          <QuickCopyDetailsButton order={order} size="xs" />
                          <OrderRowActionsMenu
                            order={order}
                            role={role}
                            allowSupervisorPaymentConfirm={allowSupervisorPaymentConfirm}
                            onView={(o) => setViewTarget(o)}
                            onEdit={(o) => setEditTarget(o)}
                            onDelete={(o) => setDeleteTarget(o)}
                            onRequestStatusChange={handleStatusSelect}
                            onManagePayment={(o) => setPaymentTarget(o)}
                            onRestore={(o) => setRestoreTarget(o)}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 bg-zinc-50/50 px-4 py-3 text-xs text-zinc-600">
            <div>
              Showing{" "}
              <span className="font-semibold text-zinc-950">
                {(page - 1) * pageSize + 1}
              </span>{" "}
              –{" "}
              <span className="font-semibold text-zinc-950">
                {Math.min(page * pageSize, totalCount)}
              </span>{" "}
              of <span className="font-semibold text-zinc-950">{totalCount}</span>{" "}
              orders
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <span className="px-2 font-medium text-zinc-900">
                Page {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </Card>
      )}

      {/* Action Modals */}
      <CreateOrderModal
        couriers={couriers}
        defaultStatus={view === "processing" ? "PROCESSING" : "CONFIRMED"}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSuccess={() => {
          fetchOrders();
          fetchCounts();
        }}
      />

      <ViewOrderModal
        order={viewTarget}
        open={Boolean(viewTarget)}
        canEdit={canEdit}
        onClose={() => setViewTarget(null)}
        onOpenEdit={(o) => setEditTarget(o)}
      />

      <EditOrderModal
        order={editTarget}
        role={role}
        allowSupervisorPaymentConfirm={allowSupervisorPaymentConfirm}
        couriers={couriers}
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        onSuccess={() => {
          fetchOrders();
          fetchCounts();
        }}
      />

      <DeleteOrderModal
        order={deleteTarget}
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onSuccess={() => {
          fetchOrders();
          fetchCounts();
        }}
      />

      <ReturnOrderModal
        order={returnTarget}
        open={Boolean(returnTarget)}
        onClose={() => setReturnTarget(null)}
        onSuccess={() => {
          fetchOrders();
          fetchCounts();
        }}
      />

      <RestoreOrderModal
        order={restoreTarget}
        role={role}
        open={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        onSuccess={() => fetchOrders()}
      />

      <PaymentManagementModal
        order={paymentTarget}
        open={Boolean(paymentTarget)}
        onClose={() => setPaymentTarget(null)}
        onSuccess={() => fetchOrders()}
      />

      <ConfirmDialog
        open={Boolean(confirmStatusTarget)}
        onClose={() => setConfirmStatusTarget(null)}
        onConfirm={() =>
          confirmStatusTarget &&
          executeStatusChange(
            confirmStatusTarget.order,
            confirmStatusTarget.newStatus
          )
        }
        title="Confirm Order Status Change"
        message={
          confirmStatusTarget
            ? `Move ${confirmStatusTarget.order.order_number} to "${ORDER_STATUS_CONFIG[confirmStatusTarget.newStatus].label}"?${
                confirmStatusTarget.newStatus === "DELIVERED"
                  ? " Payment status will NOT change automatically."
                  : ""
              }`
            : ""
        }
        confirmLabel="Confirm Status"
        destructive={confirmStatusTarget?.newStatus === "CANCELLED"}
        loading={updatingStatus}
      />
    </div>
  );
}
