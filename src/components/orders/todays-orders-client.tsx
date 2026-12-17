"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Calendar,
  CheckSquare,
  Copy,
  Download,
  PackageCheck,
  Plus,
  AlertCircle,
} from "lucide-react";
import {
  canCreateOrders,
  canEditOrderDetails,
  canRestoreOrderStatus,
  getAllowedTargetStatuses,
} from "@/lib/auth/permissions";
import { ORDER_STATUS_CONFIG } from "@/lib/constants";
import {
  formatDisplayDate,
  formatLKR,
  getColomboDateString,
} from "@/lib/utils/date";
import { copyToClipboard, formatBulkOrdersCopyText } from "@/lib/utils/clipboard";
import { buildOrdersReportWorkbook, downloadWorkbook } from "@/lib/excel/exports";
import {
  Card,
  ConfirmDialog,
  EmptyState,
  PaymentBadge,
  StatusBadge,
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

export function TodaysOrdersClient({
  role,
  allowSupervisorPaymentConfirm,
  couriers,
  initialDate,
}: {
  role: StaffRole;
  allowSupervisorPaymentConfirm: boolean;
  couriers: CourierCompany[];
  initialDate: string;
}) {
  const toast = useToast();
  const canCreate = canCreateOrders(role);
  const canEdit = canEditOrderDetails(role);
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [activeTab, setActiveTab] = useState<"dispatch" | "created">("created");
  const [courierFilter, setCourierFilter] = useState("");
  const [dispatchOrders, setDispatchOrders] = useState<OrderRecord[]>([]);
  const [createdOrders, setCreatedOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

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

  const loadData = useCallback(async () => {
    setLoading(true);
    setSelectedIds(new Set());
    try {
      const dispatchParams = new URLSearchParams({
        view: "pending",
        dispatchDate: selectedDate,
        pageSize: "200",
      });
      const createdParams = new URLSearchParams({
        view: "all",
        orderDate: selectedDate,
        pageSize: "200",
      });
      if (courierFilter) {
        dispatchParams.set("courierId", courierFilter);
        createdParams.set("courierId", courierFilter);
      }

      const [dRes, cRes] = await Promise.all([
        fetch(`/api/orders?${dispatchParams.toString()}`, { cache: "no-store" }),
        fetch(`/api/orders?${createdParams.toString()}`, { cache: "no-store" }),
      ]);

      const [dJson, cJson] = await Promise.all([dRes.json(), cRes.json()]);
      setDispatchOrders(dJson.orders ?? []);
      setCreatedOrders(cJson.orders ?? []);
    } finally {
      setLoading(false);
    }
  }, [selectedDate, courierFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const handler = () => loadData();
    window.addEventListener("yesmyn:orders-updated", handler);
    return () => window.removeEventListener("yesmyn:orders-updated", handler);
  }, [loadData]);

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
      loadData();
    } finally {
      setUpdatingStatus(false);
    }
  }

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

  const currentOrders = activeTab === "dispatch" ? dispatchOrders : createdOrders;

  const readinessStats = useMemo(() => {
    const ready = dispatchOrders.filter((o) => o.order_status === "READY_TO_DISPATCH").length;
    const awaitingPrep = dispatchOrders.filter((o) =>
      ["NEW", "CONFIRMED", "PROCESSING", "ON_HOLD"].includes(o.order_status)
    ).length;
    const missingCourier = dispatchOrders.filter((o) => !o.courier_id).length;
    return { ready, awaitingPrep, missingCourier };
  }, [dispatchOrders]);

  const allSelected =
    currentOrders.length > 0 && currentOrders.every((o) => selectedIds.has(o.id));

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(currentOrders.map((o) => o.id)));
    }
  }

  function toggleOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const selectedOrders = useMemo(
    () => currentOrders.filter((o) => selectedIds.has(o.id)),
    [currentOrders, selectedIds]
  );

  async function handleCopySelected() {
    if (selectedOrders.length === 0) return;
    const text = formatBulkOrdersCopyText(selectedOrders);
    const ok = await copyToClipboard(text);
    if (ok) {
      toast.success(
        `Copied ${selectedOrders.length} orders`,
        "Ready to paste into WhatsApp or courier notes"
      );
    } else {
      toast.error("Clipboard permission blocked");
    }
  }

  function handleExportSelected() {
    if (selectedOrders.length === 0) return;
    const { workbook, fileName } = buildOrdersReportWorkbook({
      title: `YESMYN – ${
        activeTab === "dispatch" ? "SCHEDULED DISPATCH ORDERS" : "NEWLY CREATED ORDERS"
      }`,
      subtitle: `Date (Asia/Colombo): ${selectedDate}`,
      fileName: `YESMYN_Todays_Orders_${selectedDate}.xlsx`,
      orders: selectedOrders,
    });
    downloadWorkbook(workbook, fileName);
    toast.success("Excel exported", `${selectedOrders.length} orders downloaded`);
  }

  return (
    <div className="space-y-6">
      {/* Controls */}
      <Card className="p-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-1.5">
              <Calendar className="h-4 w-4 text-zinc-500" />
              <span className="text-xs font-medium text-zinc-500">LK Date:</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="text-sm font-medium text-zinc-950 focus:outline-none"
              />
            </div>

            {selectedDate !== getColomboDateString() && (
              <button
                type="button"
                onClick={() => setSelectedDate(getColomboDateString())}
                className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
              >
                Jump to Today
              </button>
            )}

            <select
              value={courierFilter}
              onChange={(e) => setCourierFilter(e.target.value)}
              className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 focus:border-zinc-950 focus:outline-none"
            >
              <option value="">All Couriers</option>
              <option value="unassigned">Unassigned Courier</option>
              {couriers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-700">
              Selected: <strong className="text-zinc-950">{selectedOrders.length}</strong>
            </span>
            <button
              type="button"
              disabled={selectedOrders.length === 0}
              onClick={handleCopySelected}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-40"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copy Selected Details</span>
            </button>
            <button
              type="button"
              disabled={selectedOrders.length === 0}
              onClick={handleExportSelected}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 transition hover:bg-zinc-50 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Selected</span>
            </button>
            {canCreate && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add New Order</span>
              </button>
            )}
          </div>
        </div>

        {/* Dispatch Readiness Summary */}
        <div className="mt-4 grid gap-3 border-t border-zinc-100 pt-4 sm:grid-cols-4">
          <div className="rounded-xl bg-zinc-50 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-zinc-500">
              Scheduled Dispatch ({formatDisplayDate(selectedDate)})
            </div>
            <div className="mt-0.5 text-lg font-semibold text-zinc-950">
              {dispatchOrders.length}
            </div>
          </div>
          <div className="rounded-xl bg-emerald-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-emerald-700">
              Ready to Dispatch
            </div>
            <div className="mt-0.5 text-lg font-semibold text-emerald-900">
              {readinessStats.ready}
            </div>
          </div>
          <div className="rounded-xl bg-amber-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-amber-800">
              Still in Preparation
            </div>
            <div className="mt-0.5 text-lg font-semibold text-amber-950">
              {readinessStats.awaitingPrep}
            </div>
          </div>
          <div className="rounded-xl bg-zinc-50 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-zinc-500">
              Newly Created Today
            </div>
            <div className="mt-0.5 text-lg font-semibold text-zinc-950">
              {createdOrders.length}
            </div>
          </div>
        </div>
      </Card>

      {/* Sub-tabs */}
      <div className="flex items-center justify-between">
        <div className="inline-flex rounded-xl border border-zinc-200 bg-white p-1">
          <button
            type="button"
            onClick={() => {
              setActiveTab("created");
              setSelectedIds(new Set());
            }}
            className={`rounded-lg px-4 py-1.5 text-xs font-medium transition ${
              activeTab === "created"
                ? "bg-zinc-950 text-white"
                : "text-zinc-600 hover:text-zinc-950"
            }`}
          >
            Today&apos;s Orders (Order Date) ({createdOrders.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("dispatch");
              setSelectedIds(new Set());
            }}
            className={`rounded-lg px-4 py-1.5 text-xs font-medium transition ${
              activeTab === "dispatch"
                ? "bg-zinc-950 text-white"
                : "text-zinc-600 hover:text-zinc-950"
            }`}
          >
            Scheduled for Dispatch ({dispatchOrders.length})
          </button>
        </div>

        {readinessStats.missingCourier > 0 && activeTab === "dispatch" && (
          <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700">
            <AlertCircle className="h-4 w-4" />
            <span>
              {readinessStats.missingCourier} scheduled order(s) have no courier assigned yet
            </span>
          </div>
        )}
      </div>

      {/* Table */}
      {loading ? (
        <Card className="p-12 text-center text-sm text-zinc-500">
          Loading daily orders for {selectedDate} (Asia/Colombo)...
        </Card>
      ) : currentOrders.length === 0 ? (
        <EmptyState
          icon={<PackageCheck className="h-5 w-5" />}
          title="No orders for this date"
          description={`There are no ${
            activeTab === "dispatch"
              ? "orders scheduled for dispatch"
              : "newly created orders"
          } on ${selectedDate}.`}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                  <th className="w-10 px-4 py-3">
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      className="flex items-center gap-1 text-zinc-700 hover:text-zinc-950"
                      title="Select All"
                    >
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleSelectAll}
                        aria-label="Select all orders"
                        className="h-4 w-4 rounded border-zinc-300"
                      />
                    </button>
                  </th>
                  <th className="px-4 py-3">Order No</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Product / Size</th>
                  <th className="px-4 py-3">Courier</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3">Readiness / Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {currentOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-zinc-50/70">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(order.id)}
                        onChange={() => toggleOne(order.id)}
                        aria-label={`Select ${order.order_number}`}
                        className="h-4 w-4 rounded border-zinc-300"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/orders/${order.id}`}
                        className="font-mono text-xs font-semibold text-zinc-950 hover:underline"
                      >
                        {order.order_number}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-zinc-950">
                        {order.customer_name}
                      </div>
                      <div className="font-mono text-xs text-zinc-500">
                        {order.customer_phone} · {order.district}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {order.items && order.items.length > 1 ? (
                        <div>
                          <span className="font-semibold text-zinc-900">
                            {order.items.length} products
                          </span>
                          <div className="max-w-[180px] truncate text-zinc-500">
                            {order.items
                              .map((i) => `${i.product_name || i.product_code} (${i.size})`)
                              .join(", ")}
                          </div>
                        </div>
                      ) : (
                        <>
                          <span className="font-mono font-semibold text-zinc-900">
                            {order.product_name || order.product_code}
                          </span>
                          <div className="text-zinc-500">
                            Size {order.size}
                            {order.colour ? ` · ${order.colour}` : ""} × {order.quantity}
                          </div>
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {order.courier_name || order.tracking_number ? (
                        <span className="font-medium text-zinc-900">
                          {[order.courier_name, order.tracking_number]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      ) : (
                        <span className="text-amber-700">Unassigned</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <PaymentBadge status={order.payment_status} />
                      <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
                        {formatLKR(order.grand_total)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={order.order_status} />
                      {order.order_status === "READY_TO_DISPATCH" && order.courier_id && (
                        <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                          <CheckSquare className="h-3 w-3" />
                          Dispatch Ready
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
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
        </Card>
      )}

      <CreateOrderModal
        couriers={couriers}
        defaultStatus="CONFIRMED"
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSuccess={loadData}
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
        onSuccess={loadData}
      />

      <DeleteOrderModal
        order={deleteTarget}
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onSuccess={loadData}
      />

      <ReturnOrderModal
        order={returnTarget}
        open={Boolean(returnTarget)}
        onClose={() => setReturnTarget(null)}
        onSuccess={loadData}
      />

      <RestoreOrderModal
        order={restoreTarget}
        role={role}
        open={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        onSuccess={loadData}
      />

      <PaymentManagementModal
        order={paymentTarget}
        open={Boolean(paymentTarget)}
        onClose={() => setPaymentTarget(null)}
        onSuccess={loadData}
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
        destructive={confirmStatusTarget?.newStatus === "CANCELLED"}
        loading={updatingStatus}
      />
    </div>
  );
}
