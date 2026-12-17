"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CreditCard,
  Edit3,
  ExternalLink,
  Eye,
  Loader2,
  MoreVertical,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  ORDER_SIZES,
  ORDER_STATUS_CONFIG,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_CONFIG,
  SRI_LANKAN_DISTRICTS,
} from "@/lib/constants";
import {
  canConfirmOrManagePayments,
  canDeleteOrders,
  canEditOrderDetails,
  canRestoreOrderStatus,
  getAllowedTargetStatuses,
} from "@/lib/auth/permissions";
import { formatDisplayDate, formatLKR, getColomboDateString } from "@/lib/utils/date";
import { Modal, PaymentBadge, StatusBadge } from "@/components/ui/primitives";
import {
  MiniCopyChip,
  QuickCopyDetailsButton,
} from "@/components/orders/quick-copy-buttons";
import { useToast } from "@/components/ui/toast-provider";
import type { PreviewOrderWithDbStatus } from "@/app/api/orders/import/route";
import type {
  CourierCompany,
  OrderItemRecord,
  OrderRecord,
  OrderSize,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  StaffRole,
} from "@/types/database";

const PRIMARY_WORKFLOW_STATUSES: Array<{
  value: OrderStatus;
  label: string;
  dotClass: string;
}> = [
  { value: "CONFIRMED", label: "Confirmed", dotClass: "bg-indigo-600" },
  { value: "PROCESSING", label: "Processing", dotClass: "bg-amber-500" },
  { value: "DELIVERED", label: "Delivered", dotClass: "bg-emerald-600" },
  { value: "RETURNED", label: "Return", dotClass: "bg-rose-600" },
];

export interface EditableOrderItemRow {
  id: string;
  product_name: string;
  product_code: string;
  size: OrderSize;
  size_label: string;
  colour: string;
  quantity: number;
  unit_price: number;
}

export interface OrderEditorFormState {
  orderNumber: string;
  orderDate: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  city: string;
  district: string;
  items: EditableOrderItemRow[];
  orderAmount: string;
  manualAmountTouched: boolean;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  courierName: string;
  trackingNumber: string;
  orderStatus: OrderStatus | "";
  returnReason: string;
  notes: string;
}

function getNormalizedOrderItems(order: OrderRecord): OrderItemRecord[] {
  if (order.items && order.items.length > 0) {
    return order.items;
  }
  const qty = Math.max(1, Number(order.quantity || 1));
  const subtotal = Number(order.product_subtotal ?? order.grand_total ?? 0);
  return [
    {
      id: `${order.id}-item-0`,
      product_code: order.product_code,
      product_name: order.product_name || order.product_code,
      size: order.size,
      size_label: order.custom_size_details || order.size,
      colour: order.colour ?? null,
      quantity: qty,
      unit_price: qty > 0 ? Math.round((subtotal / qty) * 100) / 100 : subtotal,
      line_total: subtotal,
    },
  ];
}

function OrderEditorFormBody({
  mode,
  state,
  setState,
  availableStatuses,
  canEditPaymentStatus,
  couriers,
  saving,
  error,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  mode: "create" | "edit" | "preview";
  state: OrderEditorFormState;
  setState: React.Dispatch<React.SetStateAction<OrderEditorFormState>>;
  availableStatuses: OrderStatus[];
  canEditPaymentStatus: boolean;
  couriers: CourierCompany[];
  saving: boolean;
  error: string | null;
  submitLabel: string;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}) {
  const computedItemsTotal = useMemo(
    () =>
      Math.round(
        state.items.reduce(
          (sum, it) => sum + Number(it.quantity || 1) * Number(it.unit_price || 0),
          0
        ) * 100
      ) / 100,
    [state.items]
  );

  function updateItem(idx: number, patch: Partial<EditableOrderItemRow>) {
    setState((prev) => {
      const nextItems = prev.items.map((row, i) =>
        i === idx ? { ...row, ...patch } : row
      );
      let nextAmount = prev.orderAmount;
      if (!prev.manualAmountTouched) {
        const nextTotal =
          Math.round(
            nextItems.reduce(
              (sum, it) => sum + Number(it.quantity || 1) * Number(it.unit_price || 0),
              0
            ) * 100
          ) / 100;
        nextAmount = String(nextTotal);
      }
      return { ...prev, items: nextItems, orderAmount: nextAmount };
    });
  }

  function addItemRow() {
    setState((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          id: crypto.randomUUID(),
          product_name: "",
          product_code: "",
          size: "M",
          size_label: "",
          colour: "",
          quantity: 1,
          unit_price: 0,
        },
      ],
    }));
  }

  function removeItemRow(idx: number) {
    if (state.items.length <= 1) return;
    setState((prev) => {
      const nextItems = prev.items.filter((_, i) => i !== idx);
      let nextAmount = prev.orderAmount;
      if (!prev.manualAmountTouched) {
        const nextTotal =
          Math.round(
            nextItems.reduce(
              (sum, it) => sum + Number(it.quantity || 1) * Number(it.unit_price || 0),
              0
            ) * 100
          ) / 100;
        nextAmount = String(nextTotal);
      }
      return { ...prev, items: nextItems, orderAmount: nextAmount };
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4 text-xs">
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
          {error}
        </div>
      )}

      {/* Order Identity, Date & Statuses */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div>
          <label className="mb-1 block font-medium text-zinc-700">
            Order ID {mode === "create" ? "(Optional)" : "*"}
          </label>
          <input
            type="text"
            required={mode === "edit"}
            value={state.orderNumber}
            onChange={(e) =>
              setState((prev) => ({ ...prev, orderNumber: e.target.value }))
            }
            placeholder={mode === "create" ? "Auto (YES-XXXXXX)" : "YES-000001"}
            className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block font-medium text-zinc-700">Order Date *</label>
          <input
            type="date"
            required
            value={state.orderDate}
            onChange={(e) =>
              setState((prev) => ({ ...prev, orderDate: e.target.value }))
            }
            className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block font-medium text-zinc-700">
            Order Status {mode === "preview" ? "" : "*"}
          </label>
          <select
            required={mode !== "preview"}
            value={state.orderStatus}
            onChange={(e) =>
              setState((prev) => ({
                ...prev,
                orderStatus: e.target.value as OrderStatus | "",
              }))
            }
            className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-950 focus:border-zinc-950 focus:outline-none"
          >
            {mode === "preview" && <option value="">Select status...</option>}
            {availableStatuses.map((st) => (
              <option key={st} value={st}>
                {ORDER_STATUS_CONFIG[st]?.label ?? st}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block font-medium text-zinc-700">Payment Status</label>
          <select
            disabled={!canEditPaymentStatus}
            value={state.paymentStatus}
            onChange={(e) =>
              setState((prev) => ({
                ...prev,
                paymentStatus: e.target.value as PaymentStatus,
              }))
            }
            className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-950 focus:border-zinc-950 focus:outline-none disabled:bg-zinc-100 disabled:text-zinc-500"
          >
            {Object.entries(PAYMENT_STATUS_CONFIG).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {state.orderStatus === "RETURNED" && (
        <div>
          <label className="mb-1 block font-medium text-zinc-700">Return Reason</label>
          <input
            type="text"
            value={state.returnReason}
            onChange={(e) =>
              setState((prev) => ({ ...prev, returnReason: e.target.value }))
            }
            placeholder="Reason for return"
            className="h-9 w-full rounded-xl border border-rose-200 bg-rose-50/40 px-3 text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
          />
        </div>
      )}

      {/* Customer Info */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block font-medium text-zinc-700">Customer Name *</label>
          <input
            type="text"
            required
            value={state.customerName}
            onChange={(e) =>
              setState((prev) => ({ ...prev, customerName: e.target.value }))
            }
            placeholder="Full customer name"
            className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block font-medium text-zinc-700">
            Contact Number *
          </label>
          <input
            type="text"
            required
            value={state.customerPhone}
            onChange={(e) =>
              setState((prev) => ({ ...prev, customerPhone: e.target.value }))
            }
            placeholder="0771234567"
            className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block font-medium text-zinc-700">Payment Method</label>
          <select
            value={state.paymentMethod}
            onChange={(e) =>
              setState((prev) => ({
                ...prev,
                paymentMethod: e.target.value as PaymentMethod,
              }))
            }
            className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-2.5 text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
          >
            {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="sm:col-span-2">
          <label className="mb-1 block font-medium text-zinc-700">Address *</label>
          <input
            type="text"
            required
            value={state.deliveryAddress}
            onChange={(e) =>
              setState((prev) => ({ ...prev, deliveryAddress: e.target.value }))
            }
            placeholder="House number, street, town"
            className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block font-medium text-zinc-700">City</label>
          <input
            type="text"
            value={state.city}
            onChange={(e) =>
              setState((prev) => ({ ...prev, city: e.target.value }))
            }
            placeholder="e.g. Gampaha"
            className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block font-medium text-zinc-700">District</label>
          <select
            value={state.district}
            onChange={(e) =>
              setState((prev) => ({ ...prev, district: e.target.value }))
            }
            className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-2.5 text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
          >
            {SRI_LANKAN_DISTRICTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Ordered Products Editor */}
      <div className="rounded-xl border border-zinc-200 bg-zinc-50/50 p-3">
        <div className="mb-2.5 flex items-center justify-between">
          <div className="font-semibold text-zinc-900">
            Products ({state.items.length}) · Items Subtotal: {formatLKR(computedItemsTotal)}
          </div>
          <button
            type="button"
            onClick={addItemRow}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-800 hover:bg-zinc-100"
          >
            <Plus className="h-3 w-3" />
            <span>Add Product</span>
          </button>
        </div>

        <div className="space-y-2">
          {state.items.map((item, idx) => (
            <div
              key={item.id}
              className="grid items-end gap-2 rounded-xl border border-zinc-200 bg-white p-2.5 sm:grid-cols-12"
            >
              <div className="sm:col-span-4">
                <label className="mb-0.5 block text-[10px] text-zinc-500">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={item.product_name}
                  onChange={(e) => updateItem(idx, { product_name: e.target.value })}
                  placeholder="e.g. YS002V1"
                  className="h-8 w-full rounded-lg border border-zinc-200 px-2.5 text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-0.5 block text-[10px] text-zinc-500">Size</label>
                <select
                  value={item.size}
                  onChange={(e) =>
                    updateItem(idx, { size: e.target.value as OrderSize })
                  }
                  className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2 text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
                >
                  {ORDER_SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-0.5 block text-[10px] text-zinc-500">Colour</label>
                <input
                  type="text"
                  value={item.colour}
                  onChange={(e) => updateItem(idx, { colour: e.target.value })}
                  placeholder="e.g. Pink"
                  className="h-8 w-full rounded-lg border border-zinc-200 px-2.5 text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-1">
                <label className="mb-0.5 block text-[10px] text-zinc-500">Qty *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={item.quantity}
                  onChange={(e) =>
                    updateItem(idx, {
                      quantity: Math.max(1, Number.parseInt(e.target.value || "1", 10)),
                    })
                  }
                  className="h-8 w-full rounded-lg border border-zinc-200 px-2 font-mono text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-0.5 block text-[10px] text-zinc-500">
                  Unit Price (LKR)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={item.unit_price}
                  onChange={(e) =>
                    updateItem(idx, {
                      unit_price: Math.max(0, Number(e.target.value || 0)),
                    })
                  }
                  className="h-8 w-full rounded-lg border border-zinc-200 px-2 font-mono text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end sm:col-span-1">
                <button
                  type="button"
                  disabled={state.items.length <= 1}
                  onClick={() => removeItemRow(idx)}
                  title="Remove product item"
                  className="rounded-lg border border-zinc-200 p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Order Amount & Courier / Tracking */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="font-medium text-zinc-700">Order Amount (LKR) *</label>
            {state.manualAmountTouched && (
              <button
                type="button"
                onClick={() =>
                  setState((prev) => ({
                    ...prev,
                    manualAmountTouched: false,
                    orderAmount: String(computedItemsTotal),
                  }))
                }
                className="text-[10px] font-medium text-zinc-500 underline hover:text-zinc-900"
              >
                Use items sum
              </button>
            )}
          </div>
          <input
            type="number"
            min={0}
            step="0.01"
            required
            value={state.orderAmount}
            onChange={(e) =>
              setState((prev) => ({
                ...prev,
                manualAmountTouched: true,
                orderAmount: e.target.value,
              }))
            }
            className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-xs font-semibold text-zinc-950 focus:border-zinc-950 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block font-medium text-zinc-700">Courier Provider</label>
          <input
            type="text"
            list="yesmyn-order-courier-options"
            value={state.courierName}
            onChange={(e) =>
              setState((prev) => ({ ...prev, courierName: e.target.value }))
            }
            placeholder="e.g. Domex, Koombiyo"
            className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
          />
          <datalist id="yesmyn-order-courier-options">
            {couriers.map((c) => (
              <option key={c.id} value={c.name} />
            ))}
          </datalist>
        </div>

        <div>
          <label className="mb-1 block font-medium text-zinc-700">
            Courier / Tracking No.
          </label>
          <input
            type="text"
            value={state.trackingNumber}
            onChange={(e) =>
              setState((prev) => ({ ...prev, trackingNumber: e.target.value }))
            }
            placeholder="Waybill / Tracking Number"
            className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
          />
        </div>
      </div>

      <div>
        <label className="mb-1 block font-medium text-zinc-700">Notes</label>
        <input
          type="text"
          value={state.notes}
          onChange={(e) =>
            setState((prev) => ({ ...prev, notes: e.target.value }))
          }
          placeholder="Delivery instructions or notes"
          className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs text-zinc-950 focus:border-zinc-950 focus:outline-none"
        />
      </div>

      <div className="flex justify-end gap-2.5 border-t border-zinc-100 pt-3">
        <button
          type="button"
          disabled={saving}
          onClick={onCancel}
          className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-5 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-60"
        >
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          <span>{saving ? "Saving..." : submitLabel}</span>
        </button>
      </div>
    </form>
  );
}

export function CreateOrderModal({
  couriers,
  defaultStatus = "CONFIRMED",
  open,
  onClose,
  onSuccess,
}: {
  couriers: CourierCompany[];
  defaultStatus?: OrderStatus;
  open: boolean;
  onClose: () => void;
  onSuccess: (created: OrderRecord) => void;
}) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [state, setState] = useState<OrderEditorFormState>({
    orderNumber: "",
    orderDate: getColomboDateString(),
    customerName: "",
    customerPhone: "",
    deliveryAddress: "",
    city: "",
    district: "Colombo",
    items: [
      {
        id: "new-item-0",
        product_name: "",
        product_code: "",
        size: "M",
        size_label: "",
        colour: "",
        quantity: 1,
        unit_price: 0,
      },
    ],
    orderAmount: "0",
    manualAmountTouched: false,
    paymentMethod: "COD",
    paymentStatus: "UNPAID",
    courierName: "",
    trackingNumber: "",
    orderStatus: defaultStatus,
    returnReason: "Customer Return",
    notes: "",
  });

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setState({
      orderNumber: "",
      orderDate: getColomboDateString(),
      customerName: "",
      customerPhone: "",
      deliveryAddress: "",
      city: "",
      district: "Colombo",
      items: [
        {
          id: crypto.randomUUID(),
          product_name: "",
          product_code: "",
          size: "M",
          size_label: "",
          colour: "",
          quantity: 1,
          unit_price: 0,
        },
      ],
      orderAmount: "0",
      manualAmountTouched: false,
      paymentMethod: "COD",
      paymentStatus: "UNPAID",
      courierName: "",
      trackingNumber: "",
      orderStatus: defaultStatus,
      returnReason: "Customer Return",
      notes: "",
    });
  }, [open, defaultStatus]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (state.items.some((i) => !i.product_name.trim())) {
      setFormError("Every product item must have a Product Name.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_number: state.orderNumber.trim() || null,
          order_date: state.orderDate,
          expected_dispatch_date: state.orderDate,
          customer_name: state.customerName.trim(),
          customer_phone: state.customerPhone.trim(),
          delivery_address: state.deliveryAddress.trim(),
          city: state.city.trim(),
          district: state.district.trim() || "Colombo",
          items: state.items.map((it) => ({
            id: it.id,
            product_code: it.product_code.trim(),
            product_name: it.product_name.trim(),
            size: it.size,
            size_label: it.size_label.trim(),
            colour: it.colour.trim(),
            quantity: Math.max(1, Number(it.quantity || 1)),
            unit_price: Math.max(0, Number(it.unit_price || 0)),
          })),
          grand_total: Math.max(0, Number(state.orderAmount || 0)),
          payment_method: state.paymentMethod,
          payment_status: state.paymentStatus,
          courier_name: state.courierName.trim() || null,
          tracking_number: state.trackingNumber.trim() || null,
          order_status: (state.orderStatus || "CONFIRMED") as OrderStatus,
          return_reason:
            state.orderStatus === "RETURNED" ? state.returnReason.trim() : null,
          notes: state.notes.trim() || null,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        const msg = json.error || "Could not create order.";
        setFormError(msg);
        toast.error("Create failed", msg);
        return;
      }

      toast.success("Order created", `${json.order.order_number} saved to database`);
      window.dispatchEvent(new Event("yesmyn:orders-updated"));
      onSuccess(json.order);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add New Order"
      description="Create a single-item or multi-product order directly in the database."
      maxWidthClass="max-w-4xl"
    >
      <OrderEditorFormBody
        mode="create"
        state={state}
        setState={setState}
        availableStatuses={["CONFIRMED", "PROCESSING", "DELIVERED", "RETURNED", "NEW"]}
        canEditPaymentStatus
        couriers={couriers}
        saving={saving}
        error={formError}
        submitLabel="Create Order"
        onSubmit={handleSubmit}
        onCancel={onClose}
      />
    </Modal>
  );
}

export function ViewOrderModal({
  order,
  open,
  canEdit,
  onClose,
  onOpenEdit,
}: {
  order: OrderRecord | null;
  open: boolean;
  canEdit: boolean;
  onClose: () => void;
  onOpenEdit?: (order: OrderRecord) => void;
}) {
  if (!order) return null;
  const items = getNormalizedOrderItems(order);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Order Details · ${order.order_number}`}
      description={`Order Date: ${formatDisplayDate(order.order_date)}`}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-5 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-zinc-950">
              {order.order_number}
            </span>
            <StatusBadge status={order.order_status} />
            <PaymentBadge status={order.payment_status} />
          </div>
          <div className="text-right">
            <div className="text-[11px] text-zinc-500">Total Order Amount</div>
            <div className="font-mono text-base font-semibold text-zinc-950">
              {formatLKR(order.grand_total)}
            </div>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <div className="mb-2 text-xs font-semibold tracking-wider text-zinc-500 uppercase">
              Customer &amp; Delivery
            </div>
            <dl className="space-y-2 text-xs">
              <div>
                <dt className="text-zinc-500">Customer Name</dt>
                <dd className="font-semibold text-zinc-950">{order.customer_name}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Contact Number</dt>
                <dd className="mt-0.5 flex items-center gap-2 font-mono font-medium text-zinc-900">
                  <span>{order.customer_phone}</span>
                  <MiniCopyChip label="Copy" value={order.customer_phone} icon="phone" />
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500">Full Address</dt>
                <dd className="mt-0.5 text-zinc-800">
                  {order.delivery_address}
                  {order.city ? `, ${order.city}` : ""}
                  {order.district ? ` (${order.district})` : ""}
                </dd>
                <div className="mt-1">
                  <MiniCopyChip
                    label="Copy Address"
                    value={`${order.delivery_address}${order.city ? `, ${order.city}` : ""}${order.district ? `, ${order.district}` : ""}`}
                    icon="address"
                  />
                </div>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <div className="mb-2 text-xs font-semibold tracking-wider text-zinc-500 uppercase">
              Payment &amp; Courier Details
            </div>
            <dl className="space-y-2 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <dt className="text-zinc-500">Order Date</dt>
                  <dd className="font-medium text-zinc-900">
                    {formatDisplayDate(order.order_date)}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Payment Method</dt>
                  <dd className="font-medium text-zinc-900">
                    {PAYMENT_METHOD_LABELS[order.payment_method]?.label ??
                      order.payment_method}
                  </dd>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <dt className="text-zinc-500">Courier Provider</dt>
                  <dd className="font-medium text-zinc-900">
                    {order.courier_name || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Tracking Number</dt>
                  <dd className="font-mono font-medium text-zinc-900">
                    {order.tracking_number || "—"}
                  </dd>
                </div>
              </div>
              {order.notes && (
                <div>
                  <dt className="text-zinc-500">Notes</dt>
                  <dd className="mt-0.5 rounded-lg bg-zinc-50 p-2 text-zinc-700">
                    {order.notes}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-zinc-200">
          <div className="border-b border-zinc-200 bg-zinc-50 px-4 py-2.5 text-xs font-semibold text-zinc-800">
            Ordered Products ({items.length} item{items.length === 1 ? "" : "s"} · Total Qty{" "}
            {order.quantity})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 bg-white text-[11px] font-semibold text-zinc-500 uppercase">
                  <th className="px-4 py-2.5">Product Name</th>
                  <th className="px-4 py-2.5">Size</th>
                  <th className="px-4 py-2.5">Colour</th>
                  <th className="px-4 py-2.5 text-right">Qty</th>
                  <th className="px-4 py-2.5 text-right">Unit Price</th>
                  <th className="px-4 py-2.5 text-right">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 bg-white">
                {items.map((item, idx) => (
                  <tr key={item.id || idx}>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-zinc-950">
                        {item.product_name || item.product_code}
                      </div>
                      {item.product_code && item.product_code !== item.product_name && (
                        <div className="font-mono text-[10px] text-zinc-400">
                          {item.product_code}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-zinc-800">
                      {item.size === "Custom" && item.size_label ? item.size_label : item.size}
                    </td>
                    <td className="px-4 py-2.5 text-zinc-700">{item.colour || "—"}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-zinc-900">
                      {item.quantity}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-zinc-700">
                      {formatLKR(item.unit_price)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-zinc-950">
                      {formatLKR(item.line_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <QuickCopyDetailsButton order={order} size="sm" />
            <Link
              href={`/orders/${order.id}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Full Page &amp; History</span>
            </Link>
          </div>
          <div className="flex items-center gap-2">
            {canEdit && onOpenEdit && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenEdit(order);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-900 hover:bg-zinc-50"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>Edit Order</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-zinc-950 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function EditOrderModal({
  order,
  role,
  allowSupervisorPaymentConfirm,
  couriers,
  open,
  onClose,
  onSuccess,
}: {
  order: OrderRecord | null;
  role: StaffRole;
  allowSupervisorPaymentConfirm: boolean;
  couriers: CourierCompany[];
  open: boolean;
  onClose: () => void;
  onSuccess: (updated: OrderRecord) => void;
}) {
  const toast = useToast();
  const canPay = canConfirmOrManagePayments(role, allowSupervisorPaymentConfirm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [state, setState] = useState<OrderEditorFormState>({
    orderNumber: "",
    orderDate: getColomboDateString(),
    customerName: "",
    customerPhone: "",
    deliveryAddress: "",
    city: "",
    district: "Colombo",
    items: [],
    orderAmount: "0",
    manualAmountTouched: false,
    paymentMethod: "COD",
    paymentStatus: "UNPAID",
    courierName: "",
    trackingNumber: "",
    orderStatus: "CONFIRMED",
    returnReason: "Marked as Returned",
    notes: "",
  });

  useEffect(() => {
    if (!order || !open) return;
    setFormError(null);
    setState({
      orderNumber: order.order_number,
      orderDate: order.order_date || getColomboDateString(),
      customerName: order.customer_name,
      customerPhone: order.customer_phone,
      deliveryAddress: order.delivery_address,
      city: order.city || "",
      district: order.district || "Colombo",
      items: getNormalizedOrderItems(order).map((it) => ({
        id: it.id,
        product_name: it.product_name || it.product_code,
        product_code: it.product_code,
        size: it.size,
        size_label: it.size_label || "",
        colour: it.colour || "",
        quantity: it.quantity,
        unit_price: Number(it.unit_price || 0),
      })),
      orderAmount: String(order.grand_total ?? 0),
      manualAmountTouched: false,
      paymentMethod: order.payment_method,
      paymentStatus: order.payment_status,
      courierName: order.courier_name || "",
      trackingNumber: order.tracking_number || "",
      orderStatus: order.order_status,
      returnReason: "Marked as Returned",
      notes: order.notes || "",
    });
  }, [order, open]);

  const availableStatuses = useMemo(() => {
    if (!order) return PRIMARY_WORKFLOW_STATUSES.map((s) => s.value);
    const allowed = new Set<OrderStatus>([
      order.order_status,
      ...getAllowedTargetStatuses(role, order.order_status),
    ]);
    if (canRestoreOrderStatus(role, order.order_status)) {
      allowed.add("CONFIRMED");
      allowed.add("PROCESSING");
      allowed.add("DELIVERED");
      allowed.add("RETURNED");
    }
    const baseOrder: OrderStatus[] = [
      "CONFIRMED",
      "PROCESSING",
      "DELIVERED",
      "RETURNED",
      "NEW",
      "READY_TO_DISPATCH",
      "DISPATCHED",
      "ON_HOLD",
      "DELIVERY_FAILED",
      "CANCELLED",
    ];
    return baseOrder.filter((s) => allowed.has(s));
  }, [order, role]);

  if (!order) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!order) return;
    setFormError(null);

    if (state.items.some((i) => !i.product_name.trim())) {
      setFormError("Every product row must have a Product Name.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_number: state.orderNumber.trim(),
          order_date: state.orderDate,
          customer_name: state.customerName.trim(),
          customer_phone: state.customerPhone.trim(),
          delivery_address: state.deliveryAddress.trim(),
          city: state.city.trim(),
          district: state.district.trim(),
          items: state.items.map((it) => ({
            id: it.id,
            product_code: it.product_code.trim(),
            product_name: it.product_name.trim(),
            size: it.size,
            size_label: it.size_label.trim(),
            colour: it.colour.trim(),
            quantity: Math.max(1, Number(it.quantity || 1)),
            unit_price: Math.max(0, Number(it.unit_price || 0)),
          })),
          discount: Number(order.discount || 0),
          delivery_fee: Number(order.delivery_fee || 0),
          grand_total: Math.max(0, Number(state.orderAmount || 0)),
          payment_method: state.paymentMethod,
          payment_status: canPay ? state.paymentStatus : order.payment_status,
          courier_name: state.courierName.trim() || null,
          tracking_number: state.trackingNumber.trim() || null,
          order_status: (state.orderStatus || order.order_status) as OrderStatus,
          return_reason:
            state.orderStatus === "RETURNED" ? state.returnReason.trim() : null,
          notes: state.notes.trim() || null,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        const msg = json.error || "Failed to update order.";
        setFormError(msg);
        toast.error("Update failed", msg);
        return;
      }

      toast.success("Order updated", `${json.order.order_number} saved to database`);
      window.dispatchEvent(new Event("yesmyn:orders-updated"));
      onSuccess(json.order);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Edit Order · ${order.order_number}`}
      description="Update customer details, ordered products, amounts, courier tracking, payment, or order status."
      maxWidthClass="max-w-4xl"
    >
      <OrderEditorFormBody
        mode="edit"
        state={state}
        setState={setState}
        availableStatuses={availableStatuses}
        canEditPaymentStatus={canPay}
        couriers={couriers}
        saving={saving}
        error={formError}
        submitLabel="Save Changes"
        onSubmit={handleSubmit}
        onCancel={onClose}
      />
    </Modal>
  );
}

export function PreviewOrderEditModal({
  previewOrder,
  open,
  onClose,
  onSave,
}: {
  previewOrder: PreviewOrderWithDbStatus | null;
  open: boolean;
  onClose: () => void;
  onSave: (updated: PreviewOrderWithDbStatus) => Promise<void> | void;
}) {
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [state, setState] = useState<OrderEditorFormState>({
    orderNumber: "",
    orderDate: getColomboDateString(),
    customerName: "",
    customerPhone: "",
    deliveryAddress: "",
    city: "",
    district: "Colombo",
    items: [],
    orderAmount: "0",
    manualAmountTouched: false,
    paymentMethod: "COD",
    paymentStatus: "UNPAID",
    courierName: "",
    trackingNumber: "",
    orderStatus: "",
    returnReason: "",
    notes: "",
  });

  useEffect(() => {
    if (!previewOrder || !open) return;
    setFormError(null);
    setState({
      orderNumber: previewOrder.order_number,
      orderDate: previewOrder.order_date || getColomboDateString(),
      customerName: previewOrder.customer_name,
      customerPhone: previewOrder.customer_phone,
      deliveryAddress: previewOrder.delivery_address,
      city: previewOrder.city || "",
      district: previewOrder.district || "Colombo",
      items: (previewOrder.items ?? []).map((it, idx) => ({
        id: `${previewOrder.groupKey}-${idx}`,
        product_name: it.product_name || it.product_code,
        product_code: it.product_code,
        size: it.size,
        size_label: it.custom_size_details || "",
        colour: it.colour || "",
        quantity: it.quantity,
        unit_price: Number(it.unit_price || 0),
      })),
      orderAmount: String(previewOrder.grand_total ?? 0),
      manualAmountTouched: false,
      paymentMethod: previewOrder.payment_method,
      paymentStatus: previewOrder.payment_status,
      courierName: previewOrder.courier_name || "",
      trackingNumber: previewOrder.tracking_number || "",
      orderStatus: previewOrder.order_status ?? "",
      returnReason: previewOrder.return_reason || "",
      notes: previewOrder.notes || "",
    });
  }, [previewOrder, open]);

  if (!previewOrder) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!previewOrder) return;
    setFormError(null);

    if (state.items.some((i) => !i.product_name.trim())) {
      setFormError("Every product item must have a Product Name.");
      return;
    }

    setSaving(true);
    try {
      const nextStatus = state.orderStatus || null;
      const rawStatusLabel = nextStatus
        ? (ORDER_STATUS_CONFIG[nextStatus]?.label ?? nextStatus)
        : "";
      const nextAmount = Math.max(0, Number(state.orderAmount || 0));

      const updated: PreviewOrderWithDbStatus = {
        ...previewOrder,
        order_number: state.orderNumber.trim(),
        order_date: state.orderDate,
        expected_dispatch_date: state.orderDate,
        customer_name: state.customerName.trim(),
        customer_phone: state.customerPhone.trim(),
        delivery_address: state.deliveryAddress.trim(),
        city: state.city.trim(),
        district: state.district.trim() || "Colombo",
        items: state.items.map((it, idx) => ({
          rowNumber: previewOrder.rowNumber + idx,
          product_name: it.product_name.trim(),
          product_code: it.product_code.trim(),
          size: it.size,
          custom_size_details: it.size_label.trim(),
          colour: it.colour.trim(),
          quantity: Math.max(1, Number(it.quantity || 1)),
          unit_price: Math.max(0, Number(it.unit_price || 0)),
          line_total:
            Math.round(
              Math.max(1, Number(it.quantity || 1)) *
                Math.max(0, Number(it.unit_price || 0)) *
                100
            ) / 100,
          row_order_amount: nextAmount,
        })),
        grand_total: nextAmount,
        payment_method: state.paymentMethod,
        payment_status: state.paymentStatus,
        courier_name: state.courierName.trim(),
        tracking_number: state.trackingNumber.trim(),
        raw_status: rawStatusLabel,
        order_status: nextStatus,
        return_reason: state.returnReason.trim(),
        notes: state.notes.trim(),
      };

      await onSave(updated);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Edit Excel Preview Row · ${previewOrder.order_number || `#${previewOrder.rowNumber}`}`}
      description="Correct or update this row in preview before importing into the database."
      maxWidthClass="max-w-4xl"
    >
      <OrderEditorFormBody
        mode="preview"
        state={state}
        setState={setState}
        availableStatuses={["CONFIRMED", "PROCESSING", "DELIVERED", "RETURNED"]}
        canEditPaymentStatus
        couriers={[]}
        saving={saving}
        error={formError}
        submitLabel="Apply Row Changes"
        onSubmit={handleSubmit}
        onCancel={onClose}
      />
    </Modal>
  );
}

export function DeleteOrderModal({
  order,
  open,
  onClose,
  onSuccess,
}: {
  order: OrderRecord | null;
  open: boolean;
  onClose: () => void;
  onSuccess: (deletedId: string) => void;
}) {
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);

  if (!order) return null;
  const itemCount = order.items?.length ?? 1;

  async function handleDelete() {
    if (!order) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/orders/${order.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) {
        toast.error("Delete failed", json.error || "Could not delete order.");
        return;
      }
      toast.success("Order deleted", `${order.order_number} removed from database`);
      window.dispatchEvent(new Event("yesmyn:orders-updated"));
      onSuccess(order.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Confirm Order Deletion"
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600">
            <AlertTriangle className="h-4 w-4" />
          </div>
          <p className="text-sm leading-relaxed text-zinc-600">
            Are you sure you want to permanently delete this order and its associated product items? This cannot be undone.
          </p>
        </div>

        <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5 text-xs">
          <div className="flex justify-between py-0.5">
            <span className="text-zinc-500">Order ID</span>
            <span className="font-mono font-semibold text-zinc-950">
              {order.order_number}
            </span>
          </div>
          <div className="flex justify-between py-0.5">
            <span className="text-zinc-500">Customer Name</span>
            <span className="font-semibold text-zinc-950">{order.customer_name}</span>
          </div>
          <div className="flex justify-between py-0.5">
            <span className="text-zinc-500">Products / Total</span>
            <span className="font-medium text-zinc-800">
              {itemCount} item(s) · {formatLKR(order.grand_total)}
            </span>
          </div>
        </div>

        <div className="flex justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            className="rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={handleDelete}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
          >
            {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{deleting ? "Deleting..." : "Confirm Delete"}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function OrderRowActionsMenu({
  order,
  role,
  allowSupervisorPaymentConfirm,
  onView,
  onEdit,
  onDelete,
  onRequestStatusChange,
  onManagePayment,
  onRestore,
}: {
  order: OrderRecord;
  role: StaffRole;
  allowSupervisorPaymentConfirm: boolean;
  onView: (order: OrderRecord) => void;
  onEdit: (order: OrderRecord) => void;
  onDelete: (order: OrderRecord) => void;
  onRequestStatusChange: (order: OrderRecord, newStatus: OrderStatus) => void;
  onManagePayment?: (order: OrderRecord) => void;
  onRestore?: (order: OrderRecord) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const canEdit = canEditOrderDetails(role);
  const canDelete = canDeleteOrders(role);
  const canPay = canConfirmOrManagePayments(role, allowSupervisorPaymentConfirm);
  const canRestore = canRestoreOrderStatus(role, order.order_status);
  const allowedTargets = new Set(getAllowedTargetStatuses(role, order.order_status));

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        triggerRef.current?.contains(e.target as Node) ||
        menuRef.current?.contains(e.target as Node)
      ) {
        return;
      }
      setMenuOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [menuOpen]);

  function toggleMenu() {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const menuWidth = 216;
      const estimatedHeight = 320;
      const openUpward = rect.bottom + estimatedHeight > window.innerHeight - 16;
      setCoords({
        top: openUpward ? Math.max(12, rect.top - estimatedHeight) : rect.bottom + 6,
        left: Math.max(12, rect.right - menuWidth),
      });
    }
    setMenuOpen(true);
  }

  return (
    <div className="inline-flex items-center gap-1">
      <button
        type="button"
        onClick={() => onView(order)}
        title="View Details"
        aria-label={`View details for ${order.order_number}`}
        className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
      >
        <Eye className="h-3.5 w-3.5" />
      </button>

      {canEdit && (
        <button
          type="button"
          onClick={() => onEdit(order)}
          title="Edit Order"
          aria-label={`Edit ${order.order_number}`}
          className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
        >
          <Edit3 className="h-3.5 w-3.5" />
        </button>
      )}

      {canDelete && (
        <button
          type="button"
          onClick={() => onDelete(order)}
          title="Delete Order"
          aria-label={`Delete ${order.order_number}`}
          className="rounded-lg border border-zinc-200 p-1.5 text-rose-600 hover:border-rose-200 hover:bg-rose-50"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}

      <button
        ref={triggerRef}
        type="button"
        onClick={toggleMenu}
        aria-label={`More actions for ${order.order_number}`}
        title="Update Status & More Actions"
        className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
      >
        <MoreVertical className="h-3.5 w-3.5" />
      </button>

      {menuOpen &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            style={{ top: coords.top, left: coords.left }}
            className="fixed z-50 w-54 rounded-xl border border-zinc-200 bg-white p-1.5 text-xs shadow-xl"
          >
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onView(order);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-zinc-800 hover:bg-zinc-100"
            >
              <Eye className="h-3.5 w-3.5 text-zinc-500" />
              <span>View Details</span>
            </button>

            <Link
              href={`/orders/${order.id}`}
              onClick={() => setMenuOpen(false)}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-zinc-800 hover:bg-zinc-100"
            >
              <ExternalLink className="h-3.5 w-3.5 text-zinc-500" />
              <span>Full Timeline Page</span>
            </Link>

            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onEdit(order);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-zinc-800 hover:bg-zinc-100"
              >
                <Edit3 className="h-3.5 w-3.5 text-zinc-500" />
                <span>Edit Order</span>
              </button>
            )}

            {canPay && onManagePayment && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onManagePayment(order);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-zinc-800 hover:bg-zinc-100"
              >
                <CreditCard className="h-3.5 w-3.5 text-zinc-500" />
                <span>Update Payment</span>
              </button>
            )}

            <div className="my-1.5 border-t border-zinc-100 pt-1.5">
              <div className="px-2.5 pb-1 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                Update Status
              </div>
              {PRIMARY_WORKFLOW_STATUSES.map((st) => {
                const isCurrent = order.order_status === st.value;
                const canChange = allowedTargets.has(st.value) || canRestore;
                return (
                  <button
                    key={st.value}
                    type="button"
                    disabled={isCurrent || !canChange}
                    onClick={() => {
                      setMenuOpen(false);
                      onRequestStatusChange(order, st.value);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-45"
                  >
                    <span className="inline-flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${st.dotClass}`} />
                      <span>{st.label}</span>
                    </span>
                    {isCurrent && <Check className="h-3.5 w-3.5 text-zinc-900" />}
                  </button>
                );
              })}
            </div>

            {canRestore &&
              onRestore &&
              ["DELIVERED", "RETURNED", "CANCELLED", "DISPATCHED"].includes(
                order.order_status
              ) && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onRestore(order);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-amber-800 hover:bg-amber-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restore Status</span>
                </button>
              )}

            {canDelete && (
              <div className="mt-1 border-t border-zinc-100 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete(order);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Order</span>
                </button>
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
