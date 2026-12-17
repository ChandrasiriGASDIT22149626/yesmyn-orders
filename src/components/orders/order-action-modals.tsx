"use client";

import React, { useState } from "react";
import {
  ORDER_STATUS_CONFIG,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_CONFIG,
  RETURN_REASONS,
} from "@/lib/constants";
import { getColomboDateString, formatLKR } from "@/lib/utils/date";
import { getRestoreTargetStatuses } from "@/lib/auth/permissions";
import { Modal } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast-provider";
import type {
  OrderRecord,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  StaffRole,
} from "@/types/database";

export function ReturnOrderModal({
  order,
  open,
  onClose,
  onSuccess,
}: {
  order: OrderRecord | null;
  open: boolean;
  onClose: () => void;
  onSuccess: (updated: OrderRecord) => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState<string>(RETURN_REASONS[0]);
  const [customReason, setCustomReason] = useState("");
  const [returnDate, setReturnDate] = useState(() => getColomboDateString());
  const [returnNotes, setReturnNotes] = useState("");
  const [saving, setSaving] = useState(false);

  if (!order) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!order) return;
    const finalReason = reason === "Other" ? customReason.trim() : reason;
    if (!finalReason) {
      toast.error("Please specify a return reason.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          new_status: "RETURNED",
          return_reason: finalReason,
          return_date: returnDate,
          return_notes: returnNotes.trim() || null,
          notes: `Returned: ${finalReason}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error("Could not mark as returned", json.error);
        return;
      }
      toast.success("Order moved to Returned Orders", order.order_number);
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
      title={`Mark ${order.order_number} as Returned`}
      description="All original order, customer, and dispatch records are preserved."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-700">
            Return Reason *
          </label>
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
          >
            {RETURN_REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        {reason === "Other" && (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Specify Return Reason *
            </label>
            <input
              type="text"
              required
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
              placeholder="Enter exact return reason"
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
            />
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-700">
            Return Date (Asia/Colombo) *
          </label>
          <input
            type="date"
            required
            value={returnDate}
            onChange={(e) => setReturnDate(e.target.value)}
            className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-700">
            Return Notes (Optional)
          </label>
          <textarea
            rows={3}
            value={returnNotes}
            onChange={(e) => setReturnNotes(e.target.value)}
            placeholder="Condition of parcel, courier feedback, next action..."
            className="w-full rounded-xl border border-zinc-200 bg-white p-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-60"
          >
            {saving ? "Recording Return..." : "Confirm Return"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function RestoreOrderModal({
  order,
  role,
  open,
  onClose,
  onSuccess,
}: {
  order: OrderRecord | null;
  role: StaffRole;
  open: boolean;
  onClose: () => void;
  onSuccess: (updated: OrderRecord) => void;
}) {
  const toast = useToast();
  const targets = order ? getRestoreTargetStatuses(role, order.order_status) : [];
  const [targetStatus, setTargetStatus] = useState<OrderStatus>(
    targets[0] ?? "DISPATCHED"
  );
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  if (!order) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!order) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          new_status: targetStatus,
          is_restore: true,
          notes: notes.trim() || `Restored from ${order.order_status}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error("Restore failed", json.error);
        return;
      }
      toast.success(
        "Order status restored",
        `${order.order_number} restored to ${ORDER_STATUS_CONFIG[targetStatus].label}`
      );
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
      title={`Restore ${order.order_number}`}
      description="Restores an incorrectly marked order while preserving complete status history."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-700">
            Restore To Status *
          </label>
          <select
            value={targetStatus}
            onChange={(e) => setTargetStatus(e.target.value as OrderStatus)}
            className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
          >
            {targets.map((s) => (
              <option key={s} value={s}>
                {ORDER_STATUS_CONFIG[s].label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-700">
            Reason for Restore *
          </label>
          <textarea
            required
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Explain why this status is being restored..."
            className="w-full rounded-xl border border-zinc-200 bg-white p-3 text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-zinc-950 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
          >
            {saving ? "Restoring..." : "Confirm Restore"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function PaymentManagementModal({
  order,
  open,
  onClose,
  onSuccess,
}: {
  order: OrderRecord | null;
  open: boolean;
  onClose: () => void;
  onSuccess: (updated: OrderRecord) => void;
}) {
  const toast = useToast();
  const [txType, setTxType] = useState<"PAYMENT" | "REFUND" | "ADJUSTMENT">("PAYMENT");
  const [amount, setAmount] = useState<string>(() =>
    String(order?.outstanding_balance ?? 0)
  );
  const [method, setMethod] = useState<PaymentMethod>(order?.payment_method ?? "COD");
  const [status, setStatus] = useState<PaymentStatus>("PAID");
  const [reference, setReference] = useState(order?.payment_reference ?? "");
  const [proofUrl, setProofUrl] = useState(order?.payment_proof_url ?? "");
  const [notes, setNotes] = useState("");
  const [confirmPayment, setConfirmPayment] = useState(true);
  const [saving, setSaving] = useState(false);

  if (!order) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!order) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transaction_type: txType,
          amount: Number(amount || 0),
          payment_method: method,
          payment_status: status,
          reference_number: reference,
          proof_url: proofUrl,
          notes,
          confirm_payment: confirmPayment,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error("Failed to record payment", json.error);
        return;
      }
      toast.success(
        "Payment updated",
        `${order.order_number} is now ${PAYMENT_STATUS_CONFIG[status].label}`
      );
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
      title={`Payment Management · ${order.order_number}`}
      description="Delivery status and payment status are strictly independent."
    >
      <div className="mb-4 grid grid-cols-3 gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs">
        <div>
          <span className="text-zinc-500">Grand Total</span>
          <div className="font-mono font-semibold text-zinc-950">
            {formatLKR(order.grand_total)}
          </div>
        </div>
        <div>
          <span className="text-zinc-500">Already Paid</span>
          <div className="font-mono font-semibold text-emerald-700">
            {formatLKR(order.amount_paid)}
          </div>
        </div>
        <div>
          <span className="text-zinc-500">Outstanding</span>
          <div className="font-mono font-semibold text-zinc-950">
            {formatLKR(order.outstanding_balance)}
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Transaction Type
            </label>
            <select
              value={txType}
              onChange={(e) => {
                const val = e.target.value as "PAYMENT" | "REFUND" | "ADJUSTMENT";
                setTxType(val);
                if (val === "REFUND") setStatus("REFUNDED");
              }}
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm focus:border-zinc-950 focus:outline-none"
            >
              <option value="PAYMENT">Payment Received (+)</option>
              <option value="REFUND">Refund Issued (-)</option>
              <option value="ADJUSTMENT">Set Paid Total (=)</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Amount (LKR)
            </label>
            <input
              type="number"
              step="0.01"
              min={0}
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-sm focus:border-zinc-950 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Payment Method
            </label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm focus:border-zinc-950 focus:outline-none"
            >
              {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              New Payment Status
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as PaymentStatus)}
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm focus:border-zinc-950 focus:outline-none"
            >
              {Object.entries(PAYMENT_STATUS_CONFIG).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Bank / Receipt Reference
            </label>
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. SLIPS-99182"
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm focus:border-zinc-950 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Proof URL / Attachment Ref
            </label>
            <input
              type="text"
              value={proofUrl}
              onChange={(e) => setProofUrl(e.target.value)}
              placeholder="Optional receipt link"
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm focus:border-zinc-950 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-700">
            Notes
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional verification notes"
            className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm focus:border-zinc-950 focus:outline-none"
          />
        </div>

        <label className="flex items-center gap-2 text-xs text-zinc-700">
          <input
            type="checkbox"
            checked={confirmPayment}
            onChange={(e) => setConfirmPayment(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-300 text-zinc-950"
          />
          <span>Record confirmation timestamp and confirming staff member</span>
        </label>

        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-zinc-950 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
          >
            {saving ? "Saving Payment..." : "Save Payment Record"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
