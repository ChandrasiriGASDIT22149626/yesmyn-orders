"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Clock,
  CreditCard,
  Edit3,
  History,
  RotateCcw,
  Trash2,
  Truck,
} from "lucide-react";
import {
  ORDER_STATUS_CONFIG,
  PAYMENT_METHOD_LABELS,
} from "@/lib/constants";
import {
  canConfirmOrManagePayments,
  canDeleteOrders,
  canEditOrderDetails,
  canRestoreOrderStatus,
  getAllowedTargetStatuses,
} from "@/lib/auth/permissions";
import {
  formatColomboDateTime,
  formatDisplayDate,
  formatLKR,
} from "@/lib/utils/date";
import {
  Card,
  ConfirmDialog,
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
  DeleteOrderModal,
  EditOrderModal,
} from "@/components/orders/order-crud-modals";
import { useToast } from "@/components/ui/toast-provider";
import type {
  CourierCompany,
  OrderRecord,
  OrderStatus,
  OrderStatusHistoryItem,
  PaymentTransaction,
  ReturnRecord,
  StaffRole,
} from "@/types/database";

export function OrderDetailClient({
  initialOrder,
  initialHistory,
  initialPayments,
  initialReturns,
  couriers,
  role,
  allowSupervisorPaymentConfirm,
  initialEditMode,
}: {
  initialOrder: OrderRecord;
  initialHistory: OrderStatusHistoryItem[];
  initialPayments: PaymentTransaction[];
  initialReturns: ReturnRecord[];
  couriers: CourierCompany[];
  role: StaffRole;
  allowSupervisorPaymentConfirm: boolean;
  defaultDeliveryFee: number;
  initialEditMode: boolean;
}) {
  const router = useRouter();
  const toast = useToast();

  const [order, setOrder] = useState(initialOrder);
  const [history, setHistory] = useState(initialHistory);
  const [payments, setPayments] = useState(initialPayments);
  const [returns, setReturns] = useState(initialReturns);
  const [editMode, setEditMode] = useState(initialEditMode);

  const [showReturnModal, setShowReturnModal] = useState(false);
  const [showRestoreModal, setShowRestoreModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [confirmNextStatus, setConfirmNextStatus] = useState<OrderStatus | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const reloadDetail = async () => {
    const res = await fetch(`/api/orders/${order.id}`);
    if (res.ok) {
      const json = await res.json();
      setOrder(json.order);
      setHistory(json.statusHistory ?? []);
      setPayments(json.paymentTransactions ?? []);
      setReturns(json.returnRecords ?? []);
    }
    window.dispatchEvent(new Event("yesmyn:orders-updated"));
    router.refresh();
  };

  async function applyStatusChange(newStatus: OrderStatus) {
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
        toast.error("Status change blocked", json.error);
        return;
      }
      toast.success(
        `Moved to ${ORDER_STATUS_CONFIG[newStatus].label}`,
        order.order_number
      );
      setConfirmNextStatus(null);
      await reloadDetail();
    } finally {
      setUpdatingStatus(false);
    }
  }

  const allowedTargets = getAllowedTargetStatuses(role, order.order_status);
  const canPay = canConfirmOrManagePayments(role, allowSupervisorPaymentConfirm);
  const canEdit = canEditOrderDetails(role);
  const canDelete = canDeleteOrders(role);
  const canRestore = canRestoreOrderStatus(role, order.order_status);

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link
            href="/orders"
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-950"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Orders
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-2xl font-semibold tracking-tight text-zinc-950">
              {order.order_number}
            </h1>
            <StatusBadge status={order.order_status} />
            <PaymentBadge status={order.payment_status} />
            <SourceBadge
              source={order.order_source}
              autoImported={order.intake_type === "auto_import"}
            />
          </div>
          <p className="mt-1 text-xs text-zinc-500">
            Created {formatColomboDateTime(order.created_at)} · Order Date{" "}
            {formatDisplayDate(order.order_date)} · Expected Dispatch{" "}
            {formatDisplayDate(order.expected_dispatch_date)}
            {order.external_order_id && ` · External ID: ${order.external_order_id}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <QuickCopyDetailsButton order={order} size="md" />
          {canEdit && (
            <button
              type="button"
              onClick={() => setEditMode(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
            >
              <Edit3 className="h-4 w-4" />
              <span>Edit</span>
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              onClick={() => setShowDeleteModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-4 w-4" />
              <span>Delete</span>
            </button>
          )}
          {canPay && (
            <button
              type="button"
              onClick={() => setShowPaymentModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
            >
              <CreditCard className="h-4 w-4" />
              <span>Payment</span>
            </button>
          )}
          {canRestore &&
            ["DELIVERED", "RETURNED", "CANCELLED", "DISPATCHED", "DELIVERY_FAILED"].includes(
              order.order_status
            ) && (
              <button
                type="button"
                onClick={() => setShowRestoreModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-800 hover:bg-amber-100"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Restore</span>
              </button>
            )}
        </div>
      </div>

      {/* Status Action Strip */}
      {allowedTargets.length > 0 && (
        <Card className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-medium text-zinc-600">
              Workflow Actions (Logged with your staff profile &amp; timestamp):
            </div>
            <div className="flex flex-wrap gap-2">
              {allowedTargets.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    if (st === "RETURNED") setShowReturnModal(true);
                    else if (["DISPATCHED", "DELIVERED", "CANCELLED"].includes(st))
                      setConfirmNextStatus(st);
                    else applyStatusChange(st);
                  }}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                    st === "RETURNED" || st === "CANCELLED"
                      ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                      : st === "DELIVERED"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                        : "border-zinc-200 bg-white text-zinc-800 hover:border-zinc-950 hover:bg-zinc-50"
                  }`}
                >
                  Mark {ORDER_STATUS_CONFIG[st].label}
                </button>
              ))}
            </div>
          </div>
        </Card>
      )}

      {/* Main Details Grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Customer & Quick Copy */}
        <Card className="p-6">
          <div className="mb-4 flex items-center justify-between border-b border-zinc-100 pb-3">
            <h2 className="text-sm font-semibold text-zinc-950">
              Customer &amp; Delivery
            </h2>
          </div>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-zinc-500">Customer Name</dt>
              <dd className="font-medium text-zinc-950">{order.customer_name}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Phone Number</dt>
              <dd className="flex items-center gap-2 font-mono text-zinc-900">
                <span>{order.customer_phone}</span>
                <MiniCopyChip label="Copy" value={order.customer_phone} icon="phone" />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Delivery Address</dt>
              <dd className="text-zinc-800">
                {order.delivery_address}, {order.city}
                <div className="mt-1">
                  <MiniCopyChip
                    label="Copy Address"
                    value={`${order.delivery_address}, ${order.city}, ${order.district}`}
                    icon="address"
                  />
                </div>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">District</dt>
              <dd className="font-medium text-zinc-900">{order.district}</dd>
            </div>
          </dl>
        </Card>

        {/* Product & Courier Logistics */}
        <Card className="p-6">
          <div className="mb-4 flex items-center justify-between border-b border-zinc-100 pb-3">
            <h2 className="text-sm font-semibold text-zinc-950">
              Product &amp; Dispatch
            </h2>
            <Truck className="h-4 w-4 text-zinc-400" />
          </div>
          <dl className="space-y-3 text-sm">
            {order.items && order.items.length > 0 ? (
              <div>
                <dt className="mb-2 text-xs text-zinc-500">
                  Order Items ({order.items.length})
                </dt>
                <div className="space-y-2">
                  {order.items.map((item, idx) => (
                    <div
                      key={item.id || idx}
                      className="flex items-center justify-between rounded-xl border border-zinc-100 bg-zinc-50/70 px-3 py-2 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-zinc-950">
                          {item.product_name || item.product_code}
                        </div>
                        <div className="mt-0.5 text-zinc-500">
                          Size: {item.size === "Custom" && item.size_label ? item.size_label : item.size}
                          {item.colour ? ` · Colour: ${item.colour}` : ""}
                          {` · Qty: ${item.quantity}`}
                        </div>
                      </div>
                      <div className="text-right font-mono text-zinc-800">
                        <div>{formatLKR(item.line_total)}</div>
                        {item.unit_price > 0 && (
                          <div className="text-[10px] text-zinc-400">
                            {formatLKR(item.unit_price)} ea
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <div>
                  <dt className="text-xs text-zinc-500">Product / Dress Code</dt>
                  <dd className="flex items-center gap-2 font-mono font-semibold text-zinc-950">
                    <span>{order.product_code}</span>
                    <MiniCopyChip label="Copy" value={order.product_code} icon="product" />
                  </dd>
                  {order.product_name && (
                    <div className="text-xs text-zinc-500">{order.product_name}</div>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <dt className="text-xs text-zinc-500">Size</dt>
                    <dd className="font-medium text-zinc-950">
                      {order.size}
                      {order.custom_size_details && (
                        <div className="text-xs font-normal text-zinc-500">
                          {order.custom_size_details}
                        </div>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-zinc-500">Colour</dt>
                    <dd className="font-medium text-zinc-950">
                      {order.colour || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-zinc-500">Quantity</dt>
                    <dd className="font-medium text-zinc-950">{order.quantity}</dd>
                  </div>
                </div>
              </>
            )}
            <div>
              <dt className="text-xs text-zinc-500">Assigned Courier</dt>
              <dd className="font-medium text-zinc-900">
                {order.courier_name || "Unassigned"}
              </dd>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-xs text-zinc-500">Tracking Number</dt>
                <dd className="font-mono text-xs text-zinc-800">
                  {order.tracking_number || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-zinc-500">Courier Ref</dt>
                <dd className="font-mono text-xs text-zinc-800">
                  {order.courier_reference_number || "—"}
                </dd>
              </div>
            </div>
            {order.notes && (
              <div>
                <dt className="text-xs text-zinc-500">Order Notes</dt>
                <dd className="rounded-lg bg-zinc-50 p-2.5 text-xs text-zinc-700">
                  {order.notes}
                </dd>
              </div>
            )}
          </dl>
        </Card>

        {/* Financials & Payment Independence */}
        <Card className="p-6">
          <div className="mb-4 flex items-center justify-between border-b border-zinc-100 pb-3">
            <h2 className="text-sm font-semibold text-zinc-950">
              Financial Breakdown
            </h2>
            <PaymentBadge status={order.payment_status} />
          </div>
          <dl className="space-y-2.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-zinc-500">Product Subtotal</dt>
              <dd className="font-mono text-zinc-900">
                {formatLKR(order.product_subtotal)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-500">Discount</dt>
              <dd className="font-mono text-zinc-600">
                - {formatLKR(order.discount)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-500">Delivery Fee</dt>
              <dd className="font-mono text-zinc-900">
                {formatLKR(order.delivery_fee)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-zinc-100 pt-2.5 font-semibold">
              <dt className="text-zinc-950">Grand Total</dt>
              <dd className="font-mono text-zinc-950">
                {formatLKR(order.grand_total)}
              </dd>
            </div>
            <div className="flex justify-between text-emerald-700">
              <dt>Amount Paid</dt>
              <dd className="font-mono font-medium">
                {formatLKR(order.amount_paid)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-700">Outstanding Balance</dt>
              <dd className="font-mono font-semibold text-zinc-950">
                {formatLKR(order.outstanding_balance)}
              </dd>
            </div>
            {order.payment_method === "COD" && (
              <div className="flex justify-between rounded-xl bg-zinc-50 px-3 py-2 text-xs">
                <span className="font-medium text-zinc-700">COD To Collect</span>
                <span className="font-mono font-semibold text-emerald-700">
                  {formatLKR(order.cod_collection_amount)}
                </span>
              </div>
            )}
            <div className="pt-2 text-xs text-zinc-500">
              Method: {PAYMENT_METHOD_LABELS[order.payment_method]?.label}
              {order.payment_reference && ` · Ref: ${order.payment_reference}`}
              {order.payment_confirmation_date &&
                ` · Confirmed: ${formatColomboDateTime(order.payment_confirmation_date)}`}
            </div>
          </dl>
        </Card>
      </div>

      {/* Return Records (if any) */}
      {returns.length > 0 && (
        <Card className="p-6">
          <h2 className="mb-3 text-sm font-semibold text-zinc-950">Return Records</h2>
          <div className="space-y-2">
            {returns.map((ret) => (
              <div
                key={ret.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/50 px-4 py-3 text-xs"
              >
                <div>
                  <span className="font-semibold text-rose-900">
                    {ret.return_reason}
                  </span>
                  {ret.return_notes && (
                    <span className="ml-2 text-rose-700">— {ret.return_notes}</span>
                  )}
                  <div className="mt-0.5 text-rose-600">
                    Return Date: {formatDisplayDate(ret.return_date)}
                    {ret.courier_name && ` · Courier: ${ret.courier_name}`}
                  </div>
                </div>
                <span className="rounded-full bg-white px-2.5 py-0.5 font-medium text-rose-700">
                  {ret.is_active ? "Active Return" : "Restored"}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Timeline & Payment Transactions */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <div className="mb-4 flex items-center gap-2 border-b border-zinc-100 pb-3">
            <History className="h-4 w-4 text-zinc-500" />
            <h2 className="text-sm font-semibold text-zinc-950">
              Order Status Timeline
            </h2>
          </div>
          {history.length === 0 ? (
            <p className="text-xs text-zinc-400">No status transitions recorded.</p>
          ) : (
            <div className="space-y-4">
              {history.map((item) => (
                <div key={item.id} className="flex items-start gap-3 text-xs">
                  <div className="mt-1 h-2 w-2 shrink-0 rounded-full bg-zinc-900" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 font-medium text-zinc-950">
                      <span>
                        {item.previous_status
                          ? `${ORDER_STATUS_CONFIG[item.previous_status]?.label} → `
                          : "Created → "}
                        {ORDER_STATUS_CONFIG[item.new_status]?.label}
                      </span>
                      {item.is_restore && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                          RESTORED
                        </span>
                      )}
                    </div>
                    {item.notes && (
                      <p className="mt-0.5 text-zinc-600">{item.notes}</p>
                    )}
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-400">
                      <Clock className="h-3 w-3" />
                      <span>{formatColomboDateTime(item.changed_at)}</span>
                      {item.changer_profile?.full_name && (
                        <span>· by {item.changer_profile.full_name}</span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-6">
          <div className="mb-4 flex items-center justify-between border-b border-zinc-100 pb-3">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-zinc-500" />
              <h2 className="text-sm font-semibold text-zinc-950">
                Payment Transactions
              </h2>
            </div>
            {canPay && (
              <button
                type="button"
                onClick={() => setShowPaymentModal(true)}
                className="text-xs font-medium text-zinc-900 hover:underline"
              >
                + Record Payment
              </button>
            )}
          </div>
          {payments.length === 0 ? (
            <p className="text-xs text-zinc-400">No payment transactions recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {payments.map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between rounded-xl border border-zinc-100 bg-zinc-50/70 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-medium text-zinc-950">
                      {tx.transaction_type} ·{" "}
                      {PAYMENT_METHOD_LABELS[tx.payment_method]?.short}
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-500">
                      {formatColomboDateTime(tx.transaction_date)}
                      {tx.reference_number && ` · Ref: ${tx.reference_number}`}
                      {tx.recorder_profile?.full_name &&
                        ` · by ${tx.recorder_profile.full_name}`}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono font-semibold text-zinc-950">
                      {formatLKR(tx.amount)}
                    </div>
                    <div className="mt-0.5">
                      <PaymentBadge status={tx.payment_status_after} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Modals */}
      <EditOrderModal
        order={order}
        role={role}
        allowSupervisorPaymentConfirm={allowSupervisorPaymentConfirm}
        couriers={couriers}
        open={editMode && canEdit}
        onClose={() => setEditMode(false)}
        onSuccess={reloadDetail}
      />

      <DeleteOrderModal
        order={order}
        open={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        onSuccess={() => router.push("/orders")}
      />

      <ReturnOrderModal
        order={order}
        open={showReturnModal}
        onClose={() => setShowReturnModal(false)}
        onSuccess={reloadDetail}
      />

      <RestoreOrderModal
        order={order}
        role={role}
        open={showRestoreModal}
        onClose={() => setShowRestoreModal(false)}
        onSuccess={reloadDetail}
      />

      <PaymentManagementModal
        order={order}
        open={showPaymentModal}
        onClose={() => setShowPaymentModal(false)}
        onSuccess={reloadDetail}
      />

      <ConfirmDialog
        open={Boolean(confirmNextStatus)}
        onClose={() => setConfirmNextStatus(null)}
        onConfirm={() => confirmNextStatus && applyStatusChange(confirmNextStatus)}
        title="Confirm Status Update"
        message={
          confirmNextStatus
            ? `Change ${order.order_number} status to "${ORDER_STATUS_CONFIG[confirmNextStatus].label}"?${
                confirmNextStatus === "DELIVERED"
                  ? " Note: Payment status remains independent and will not change automatically."
                  : ""
              }`
            : ""
        }
        destructive={confirmNextStatus === "CANCELLED"}
        loading={updatingStatus}
      />
    </div>
  );
}
