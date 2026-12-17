"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Boxes,
  Edit3,
  Loader2,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { Card, ConfirmDialog, EmptyState, Modal } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast-provider";
import { formatColomboDateTime } from "@/lib/utils/date";
import type { StockItemRecord } from "@/types/database";

const COMMON_SIZES = ["XS", "S", "M", "L", "XL", "2XL", "Custom"];

export function ManageStockClient() {
  const toast = useToast();
  const [items, setItems] = useState<StockItemRecord[]>([]);
  const [availableSizes, setAvailableSizes] = useState<string[]>([]);
  const [availableColours, setAvailableColours] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [sizeFilter, setSizeFilter] = useState("");
  const [colourFilter, setColourFilter] = useState("");

  // Add / Edit Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<StockItemRecord | null>(null);
  const [form, setForm] = useState({
    style_code: "",
    product_name: "",
    size: "M",
    custom_size: "",
    colour: "",
    available_quantity: "0",
    notes: "",
  });
  const [saving, setSaving] = useState(false);

  // Quick Quantity Update Modal
  const [qtyModalItem, setQtyModalItem] = useState<StockItemRecord | null>(null);
  const [qtyMode, setQtyMode] = useState<"add" | "set">("add");
  const [qtyValue, setQtyValue] = useState("1");
  const [updatingQty, setUpdatingQty] = useState(false);

  // Delete Confirmation
  const [deletingItem, setDeletingItem] = useState<StockItemRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadStock = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (sizeFilter) qs.set("size", sizeFilter);
      if (colourFilter) qs.set("colour", colourFilter);

      const res = await fetch(`/api/stock?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (res.ok) {
        setItems(json.items ?? []);
        setAvailableSizes(json.availableSizes ?? []);
        setAvailableColours(json.availableColours ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [search, sizeFilter, colourFilter]);

  useEffect(() => {
    const t = setTimeout(loadStock, 150);
    return () => clearTimeout(t);
  }, [loadStock]);

  function openCreateModal() {
    setEditingItem(null);
    setForm({
      style_code: "",
      product_name: "",
      size: "M",
      custom_size: "",
      colour: "",
      available_quantity: "0",
      notes: "",
    });
    setEditorOpen(true);
  }

  function openEditModal(item: StockItemRecord) {
    const isStandard = COMMON_SIZES.slice(0, 6).includes(item.size.toUpperCase());
    setEditingItem(item);
    setForm({
      style_code: item.style_code,
      product_name: item.product_name,
      size: isStandard ? item.size.toUpperCase() : "Custom",
      custom_size: isStandard ? "" : item.size,
      colour: item.colour,
      available_quantity: String(item.available_quantity),
      notes: item.notes ?? "",
    });
    setEditorOpen(true);
  }

  async function handleSaveStock(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const resolvedSize =
      form.size === "Custom" && form.custom_size.trim()
        ? form.custom_size.trim()
        : form.size;

    try {
      const payload = {
        style_code: form.style_code.trim(),
        product_name: form.product_name.trim(),
        size: resolvedSize,
        colour: form.colour.trim(),
        available_quantity: Number(form.available_quantity || 0),
        notes: form.notes.trim() || null,
      };

      const res = await fetch(
        editingItem ? `/api/stock/${editingItem.id}` : "/api/stock",
        {
          method: editingItem ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Could not save stock");
        return;
      }

      const allocatedMsg =
        json.autoAllocatedUnits > 0
          ? ` (${json.autoAllocatedUnits} PCS automatically allocated to waiting orders)`
          : "";
      toast.success(`${editingItem ? "Stock updated" : "Stock added"}${allocatedMsg}`);
      setEditorOpen(false);
      await loadStock();
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickQuantitySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!qtyModalItem) return;
    setUpdatingQty(true);
    try {
      const num = Number.parseInt(qtyValue, 10);
      if (Number.isNaN(num)) {
        toast.error("Enter a valid quantity");
        return;
      }
      const payload =
        qtyMode === "add"
          ? { add_quantity: num }
          : { available_quantity: Math.max(0, num) };

      const res = await fetch(`/api/stock/${qtyModalItem.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to update quantity");
        return;
      }
      const allocatedMsg =
        json.autoAllocatedUnits > 0
          ? ` · ${json.autoAllocatedUnits} PCS allocated to pending orders`
          : "";
      toast.success(`Quantity updated${allocatedMsg}`);
      setQtyModalItem(null);
      await loadStock();
    } finally {
      setUpdatingQty(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingItem) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/stock/${deletingItem.id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to delete stock");
        return;
      }
      toast.success("Stock item deleted");
      setDeletingItem(null);
      await loadStock();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Style Number or Product..."
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white pr-3 pl-9 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
            />
          </div>

          <select
            value={sizeFilter}
            onChange={(e) => setSizeFilter(e.target.value)}
            className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-800 focus:border-zinc-950 focus:outline-none"
          >
            <option value="">All Sizes</option>
            {availableSizes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={colourFilter}
            onChange={(e) => setColourFilter(e.target.value)}
            className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-800 focus:border-zinc-950 focus:outline-none"
          >
            <option value="">All Colours</option>
            {availableColours.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          {(search || sizeFilter || colourFilter) && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setSizeFilter("");
                setColourFilter("");
              }}
              className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
            >
              Clear
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-zinc-950 px-4 text-sm font-medium text-white shadow-sm hover:bg-zinc-800"
        >
          <Plus className="h-4 w-4" />
          <span>Add New Stock</span>
        </button>
      </div>

      {loading ? (
        <Card className="flex items-center justify-center gap-2 p-12 text-sm text-zinc-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading stock inventory...</span>
        </Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Boxes className="h-5 w-5" />}
          title="No stock entries found"
          description="Add your available clothing stock by Style Number, Product Name, Size, and Colour."
          action={
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add New Stock</span>
            </button>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/80 text-xs font-semibold text-zinc-600">
                  <th className="px-4 py-3">Style Number</th>
                  <th className="px-4 py-3">Product Name</th>
                  <th className="px-4 py-3">Size</th>
                  <th className="px-4 py-3">Colour</th>
                  <th className="px-4 py-3 text-right">Available Qty</th>
                  <th className="px-4 py-3 text-right">Allocated</th>
                  <th className="px-4 py-3 text-right">Shortage</th>
                  <th className="px-4 py-3">Last Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-zinc-50/60">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-zinc-950">
                      {item.style_code}
                    </td>
                    <td className="px-4 py-3 font-medium text-zinc-900">
                      {item.product_name}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-xs font-medium text-zinc-800">
                        {item.size}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-zinc-700">{item.colour}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-zinc-950">
                      <span
                        className={
                          item.available_quantity === 0 ? "text-rose-600" : "text-emerald-700"
                        }
                      >
                        {item.available_quantity}
                      </span>{" "}
                      <span className="text-[11px] font-normal text-zinc-400">PCS</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-zinc-600">
                      {item.allocated_quantity ?? 0}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs">
                      {(item.shortage_quantity ?? 0) > 0 ? (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                          {item.shortage_quantity} PCS
                        </span>
                      ) : (
                        <span className="text-zinc-400">0</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-500">
                      {formatColomboDateTime(item.updated_at)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setQtyModalItem(item);
                            setQtyMode("add");
                            setQtyValue("1");
                          }}
                          className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
                        >
                          Update Qty
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                          title="Edit Stock"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingItem(item)}
                          className="rounded-lg p-1.5 text-zinc-500 hover:bg-rose-50 hover:text-rose-600"
                          title="Delete Stock"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Add / Edit Stock Modal */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingItem ? "Edit Stock Entry" : "Add New Stock"}
        description="Stock is tracked separately per Style Number, Size, and Colour."
      >
        <form onSubmit={handleSaveStock} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">
                Style Number / Product Code *
              </label>
              <input
                type="text"
                required
                value={form.style_code}
                onChange={(e) => setForm((p) => ({ ...p, style_code: e.target.value }))}
                placeholder="e.g. YS002V1"
                className="h-10 w-full rounded-xl border border-zinc-200 px-3 font-mono text-sm uppercase focus:border-zinc-950 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">
                Product Name *
              </label>
              <input
                type="text"
                required
                value={form.product_name}
                onChange={(e) => setForm((p) => ({ ...p, product_name: e.target.value }))}
                placeholder="e.g. Angel Trumpets"
                className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">
                Size *
              </label>
              <select
                value={form.size}
                onChange={(e) => setForm((p) => ({ ...p, size: e.target.value }))}
                className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm focus:border-zinc-950 focus:outline-none"
              >
                {COMMON_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            {form.size === "Custom" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">
                  Custom Size *
                </label>
                <input
                  type="text"
                  required
                  value={form.custom_size}
                  onChange={(e) => setForm((p) => ({ ...p, custom_size: e.target.value }))}
                  placeholder="e.g. Free Size"
                  className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">
                Colour *
              </label>
              <input
                type="text"
                required
                value={form.colour}
                onChange={(e) => setForm((p) => ({ ...p, colour: e.target.value }))}
                placeholder="e.g. Blue"
                className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">
                Available Quantity *
              </label>
              <input
                type="number"
                min={0}
                required
                value={form.available_quantity}
                onChange={(e) =>
                  setForm((p) => ({ ...p, available_quantity: e.target.value }))
                }
                className="h-10 w-full rounded-xl border border-zinc-200 px-3 font-mono text-sm focus:border-zinc-950 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">
              Notes (Optional)
            </label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              placeholder="Shelf location or remarks"
              className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-zinc-950 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{editingItem ? "Save Changes" : "Add Stock"}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Update Quantity Modal */}
      <Modal
        open={Boolean(qtyModalItem)}
        onClose={() => setQtyModalItem(null)}
        title="Update Stock Quantity"
        description={
          qtyModalItem
            ? `${qtyModalItem.style_code} · ${qtyModalItem.product_name} · ${qtyModalItem.size} · ${qtyModalItem.colour}`
            : ""
        }
        maxWidthClass="max-w-md"
      >
        {qtyModalItem && (
          <form onSubmit={handleQuickQuantitySubmit} className="space-y-4">
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs text-zinc-700">
              Current Available Stock:{" "}
              <strong className="font-mono text-sm text-zinc-950">
                {qtyModalItem.available_quantity} PCS
              </strong>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setQtyMode("add")}
                className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                  qtyMode === "add"
                    ? "border-zinc-950 bg-zinc-950 text-white"
                    : "border-zinc-200 bg-white text-zinc-700"
                }`}
              >
                Add / Subtract (+/-)
              </button>
              <button
                type="button"
                onClick={() => {
                  setQtyMode("set");
                  setQtyValue(String(qtyModalItem.available_quantity));
                }}
                className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                  qtyMode === "set"
                    ? "border-zinc-950 bg-zinc-950 text-white"
                    : "border-zinc-200 bg-white text-zinc-700"
                }`}
              >
                Set Exact Quantity
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">
                {qtyMode === "add" ? "Quantity to Add (or negative to deduct)" : "New Exact Quantity"}
              </label>
              <input
                type="number"
                required
                min={qtyMode === "set" ? 0 : -100000}
                value={qtyValue}
                onChange={(e) => setQtyValue(e.target.value)}
                className="h-10 w-full rounded-xl border border-zinc-200 px-3 font-mono text-sm focus:border-zinc-950 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-zinc-500">
                Any newly available units will automatically cover waiting production requirements.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setQtyModalItem(null)}
                className="rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={updatingQty}
                className="inline-flex items-center gap-2 rounded-xl bg-zinc-950 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
              >
                {updatingQty && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Update Quantity</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deletingItem)}
        onClose={() => setDeletingItem(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Stock Entry"
        message={
          deletingItem
            ? `Are you sure you want to delete ${deletingItem.style_code} (${deletingItem.product_name} · ${deletingItem.size} · ${deletingItem.colour})? Existing order allocations already recorded will not be duplicated.`
            : ""
        }
        confirmLabel="Delete Stock"
        destructive
        loading={deleting}
      />
    </div>
  );
}
