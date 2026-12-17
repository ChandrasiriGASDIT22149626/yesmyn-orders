"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Download,
  Plus,
  Search,
} from "lucide-react";
import {
  canCreateOrders,
  canEditOrderDetails,
  getAllowedTargetStatuses,
  canRestoreOrderStatus,
} from "@/lib/auth/permissions";
import { ORDER_STATUS_CONFIG } from "@/lib/constants";
import {
  formatColomboDateTime,
  formatLKR,
  getColomboDateString,
} from "@/lib/utils/date";
import { buildOrdersReportWorkbook, downloadWorkbook } from "@/lib/excel/exports";
import {
  Card,
  ConfirmDialog,
  EmptyState,
  PaymentBadge,
} from "@/components/ui/primitives";
import { QuickCopyDetailsButton } from "@/components/orders/quick-copy-buttons";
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

export function DeliveredOrdersClient({
  role,
  allowSupervisorPaymentConfirm,
  couriers,
}: {
  role: StaffRole;
  allowSupervisorPaymentConfirm: boolean;
  couriers: CourierCompany[];
}) {
  const toast = useToast();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [courierId, setCourierId] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("");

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

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        view: "delivered",
        page: String(page),
        pageSize: String(pageSize),
      });
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      if (courierId) params.set("courierId", courierId);
      if (paymentStatus) params.set("paymentStatus", paymentStatus);

      const res = await fetch(`/api/orders?${params.toString()}`, { cache: "no-store" });
      const json = await res.json();
      setOrders(json.orders ?? []);
      setTotalCount(json.totalCount ?? 0);
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch, dateFrom, dateTo, courierId, paymentStatus]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    const handler = () => loadOrders();
    window.addEventListener("yesmyn:orders-updated", handler);
    return () => window.removeEventListener("yesmyn:orders-updated", handler);
  }, [loadOrders]);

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
      loadOrders();
    } finally {
      setUpdatingStatus(false);
    }
  }

  function handleStatusSelect(order: OrderRecord, newStatus: OrderStatus) {
    if (newStatus === "RETURNED") {
      setReturnTarget(order);
      return;
    }
    setConfirmStatusTarget({ order, newStatus });
  }

  function handleExportExcel() {
    if (orders.length === 0) {
      toast.info("No delivered orders to export");
      return;
    }
    const today = getColomboDateString();
    const { workbook, fileName } = buildOrdersReportWorkbook({
      title: "YESMYN – DELIVERED ORDERS REPORT",
      subtitle: `Exported on ${today}`,
      fileName: `YESMYN_Delivered_Orders_${today}.xlsx`,
      orders,
    });
    downloadWorkbook(workbook, fileName);
    toast.success("Delivered orders Excel exported", fileName);
  }

  const canCreate = canCreateOrders(role);
  const canEdit = canEditOrderDetails(role);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="grid gap-3 md:grid-cols-6">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Order ID, Customer Name, Contact No..."
              className="h-9 w-full rounded-xl border border-zinc-200 bg-white pr-3 pl-9 text-sm focus:border-zinc-950 focus:outline-none"
            />
          </div>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            aria-label="Delivered from date"
            className="h-9 rounded-xl border border-zinc-200 px-3 text-xs focus:border-zinc-950 focus:outline-none"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            aria-label="Delivered to date"
            className="h-9 rounded-xl border border-zinc-200 px-3 text-xs focus:border-zinc-950 focus:outline-none"
          />

          <select
            value={courierId}
            onChange={(e) => {
              setCourierId(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-xs focus:border-zinc-950 focus:outline-none"
          >
            <option value="">All Couriers</option>
            {couriers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <select
              value={paymentStatus}
              onChange={(e) => {
                setPaymentStatus(e.target.value);
                setPage(1);
              }}
              className="h-9 flex-1 rounded-xl border border-zinc-200 bg-white px-2.5 text-xs focus:border-zinc-950 focus:outline-none"
            >
              <option value="">All Payments</option>
              <option value="PAID">Paid</option>
              <option value="UNPAID">Unpaid</option>
              <option value="PARTIALLY_PAID">Partially Paid</option>
            </select>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>
            {canCreate && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-950 px-3 text-xs font-semibold text-white hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add New Order</span>
              </button>
            )}
          </div>
        </div>
      </Card>

      {loading ? (
        <Card className="p-12 text-center text-sm text-zinc-500">
          Loading delivered orders...
        </Card>
      ) : orders.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="h-5 w-5" />}
          title="No delivered orders found"
          description="Delivered orders appear here once marked Delivered. Original records remain intact."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                  <th className="px-4 py-3">Order Number</th>
                  <th className="px-4 py-3">Customer Name</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Product / Size</th>
                  <th className="px-4 py-3">Delivered Date</th>
                  <th className="px-4 py-3">Payment Status</th>
                  <th className="px-4 py-3">Courier</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {orders.map((order) => (
                  <tr key={order.id} className="hover:bg-zinc-50/70">
                    <td className="px-4 py-3.5">
                      <Link
                        href={`/orders/${order.id}`}
                        className="font-mono text-xs font-semibold text-zinc-950 hover:underline"
                      >
                        {order.order_number}
                      </Link>
                    </td>
                    <td className="px-4 py-3.5 font-medium text-zinc-950">
                      {order.customer_name}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-zinc-700">
                      {order.customer_phone}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {order.items && order.items.length > 1 ? (
                        <div className="space-y-0.5">
                          <span className="font-semibold text-zinc-900">
                            {order.items.length} products
                          </span>
                          <div className="max-w-[180px] truncate text-zinc-500">
                            {order.items
                              .map((i) => `${i.product_name || i.product_code} (${i.size}${i.colour ? `, ${i.colour}` : ""}) ×${i.quantity}`)
                              .join("; ")}
                          </div>
                        </div>
                      ) : (
                        <>
                          <span className="font-mono font-semibold text-zinc-900">
                            {order.product_name || order.product_code}
                          </span>{" "}
                          · {order.size}
                          {order.colour ? ` (${order.colour})` : ""} ×{order.quantity}
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-zinc-600">
                      {formatColomboDateTime(order.delivered_at)}
                    </td>
                    <td className="px-4 py-3.5">
                      <PaymentBadge status={order.payment_status} />
                      <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
                        {formatLKR(order.grand_total)}
                        {Number(order.outstanding_balance) > 0 &&
                          ` (Due ${formatLKR(order.outstanding_balance)})`}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-zinc-700">
                      {[order.courier_name, order.tracking_number].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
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
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-zinc-200 px-4 py-3 text-xs text-zinc-600">
            <span>Total Delivered: {totalCount}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="rounded-lg border border-zinc-200 px-3 py-1 disabled:opacity-40"
              >
                Prev
              </button>
              <span>
                Page {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-lg border border-zinc-200 px-3 py-1 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </Card>
      )}

      <CreateOrderModal
        couriers={couriers}
        defaultStatus="DELIVERED"
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSuccess={loadOrders}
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
        onSuccess={loadOrders}
      />

      <DeleteOrderModal
        order={deleteTarget}
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onSuccess={loadOrders}
      />

      <ReturnOrderModal
        order={returnTarget}
        open={Boolean(returnTarget)}
        onClose={() => setReturnTarget(null)}
        onSuccess={loadOrders}
      />

      <RestoreOrderModal
        order={restoreTarget}
        role={role}
        open={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        onSuccess={loadOrders}
      />

      <PaymentManagementModal
        order={paymentTarget}
        open={Boolean(paymentTarget)}
        onClose={() => setPaymentTarget(null)}
        onSuccess={loadOrders}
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
            ? `Move ${confirmStatusTarget.order.order_number} to "${ORDER_STATUS_CONFIG[confirmStatusTarget.newStatus].label}"?`
            : ""
        }
        confirmLabel="Confirm Status"
        loading={updatingStatus}
      />
    </div>
  );
}
