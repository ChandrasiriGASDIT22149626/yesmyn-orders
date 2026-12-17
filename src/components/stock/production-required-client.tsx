"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Download,
  Factory,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
} from "lucide-react";
import { Card, EmptyState, Modal } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast-provider";
import { downloadJobSheetPdf } from "@/lib/pdf/job-sheet-pdf";
import { getColomboDateString } from "@/lib/utils/date";
import type { JobSheetRecord, ProductionGroupedItem } from "@/types/database";
import type { ProductionProductSection } from "@/lib/db/stock-services";

export function ProductionRequiredClient({
  staffName,
}: {
  staffName: string;
}) {
  const toast = useToast();
  const [sections, setSections] = useState<ProductionProductSection[]>([]);
  const [totalUnitsRequired, setTotalUnitsRequired] = useState(0);
  const [loading, setLoading] = useState(true);

  const [selectedMap, setSelectedMap] = useState<Record<string, number>>({});
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [meta, setMeta] = useState({
    generated_date: getColomboDateString(),
    prepared_by: staffName,
    checked_by: "",
    approved_by: "",
    notes: "",
  });

  const [createdJobSheet, setCreatedJobSheet] = useState<JobSheetRecord | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/stock/production-required", {
        cache: "no-store",
      });
      if (res.ok) {
        const json = await res.json();
        setSections(json.productSections ?? []);
        setTotalUnitsRequired(json.totalUnitsRequired ?? 0);
        setSelectedMap((prev) => {
          const next: Record<string, number> = {};
          const allItems: ProductionGroupedItem[] = json.groupedItems ?? [];
          for (const it of allItems) {
            if (prev[it.groupKey] !== undefined) {
              next[it.groupKey] = Math.min(
                Math.max(1, prev[it.groupKey]),
                it.total_unassigned_qty
              );
            }
          }
          return next;
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const allItems = useMemo(
    () => sections.flatMap((s) => s.items),
    [sections]
  );

  const selectedEntries = useMemo(() => {
    return allItems
      .filter((it) => (selectedMap[it.groupKey] ?? 0) > 0)
      .map((it) => ({
        item: it,
        assignQty: Math.min(selectedMap[it.groupKey], it.total_unassigned_qty),
      }));
  }, [allItems, selectedMap]);

  const selectedTotalQty = useMemo(
    () => selectedEntries.reduce((s, e) => s + e.assignQty, 0),
    [selectedEntries]
  );

  function toggleItem(it: ProductionGroupedItem) {
    setSelectedMap((prev) => {
      const copy = { ...prev };
      if (copy[it.groupKey]) {
        delete copy[it.groupKey];
      } else {
        copy[it.groupKey] = it.total_unassigned_qty;
      }
      return copy;
    });
  }

  function updateAssignQty(it: ProductionGroupedItem, rawVal: string) {
    const num = Number.parseInt(rawVal, 10);
    if (Number.isNaN(num) || num <= 0) {
      setSelectedMap((prev) => {
        const copy = { ...prev };
        delete copy[it.groupKey];
        return copy;
      });
      return;
    }
    const clamped = Math.min(num, it.total_unassigned_qty);
    setSelectedMap((prev) => ({ ...prev, [it.groupKey]: clamped }));
  }

  function selectAll() {
    const next: Record<string, number> = {};
    for (const it of allItems) {
      next[it.groupKey] = it.total_unassigned_qty;
    }
    setSelectedMap(next);
  }

  function clearSelection() {
    setSelectedMap({});
  }

  async function handleGenerateJobSheet(e: React.FormEvent) {
    e.preventDefault();
    if (selectedEntries.length === 0) return;

    setGenerating(true);
    try {
      const res = await fetch("/api/stock/production-required", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: selectedEntries.map(({ item, assignQty }) => ({
            style_key: item.style_key,
            size_key: item.size_key,
            colour_key: item.colour_key,
            quantity: assignQty,
          })),
          generated_date: meta.generated_date,
          prepared_by: meta.prepared_by.trim() || null,
          checked_by: meta.checked_by.trim() || null,
          approved_by: meta.approved_by.trim() || null,
          notes: meta.notes.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Could not generate job sheet");
        return;
      }

      setCreatedJobSheet(json.jobSheet);
      setConfirmModalOpen(false);
      setSelectedMap({});
      toast.success(`Generated Job Sheet ${json.jobSheet.job_sheet_number}`);
      await load();
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="space-y-6">
      {createdJobSheet && (
        <Card className="border-emerald-200 bg-emerald-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-zinc-950">
                  Job Sheet {createdJobSheet.job_sheet_number} Generated
                </div>
                <div className="text-xs text-zinc-600">
                  {createdJobSheet.total_quantity} PCS assigned across{" "}
                  {createdJobSheet.product_count} product section(s). Assigned units
                  have been removed from pending production.
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => downloadJobSheetPdf(createdJobSheet)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download PDF</span>
              </button>
              <Link
                href={`/print/job-sheets/${createdJobSheet.id}`}
                target="_blank"
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print A4</span>
              </Link>
              <Link
                href="/stock/job-sheets"
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>All Job Sheets</span>
              </Link>
            </div>
          </div>
        </Card>
      )}

      {/* Action Bar */}
      <Card className="flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-sm font-medium text-zinc-700">
            Total Unassigned Production:{" "}
            <strong className="font-mono text-zinc-950">
              {totalUnitsRequired} PCS
            </strong>
          </div>
          {allItems.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={selectAll}
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                Select All
              </button>
              {selectedEntries.length > 0 && (
                <button
                  type="button"
                  onClick={clearSelection}
                  className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
                >
                  Clear ({selectedEntries.length})
                </button>
              )}
              <button
                type="button"
                onClick={load}
                className="rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-500 hover:bg-zinc-50"
                title="Refresh"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3">
          {selectedEntries.length > 0 && (
            <span className="text-xs font-medium text-zinc-600">
              Selected:{" "}
              <strong className="text-zinc-950">
                {selectedEntries.length} item(s) · {selectedTotalQty} PCS
              </strong>
            </span>
          )}
          <button
            type="button"
            disabled={selectedEntries.length === 0}
            onClick={() => setConfirmModalOpen(true)}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-zinc-950 px-4 text-sm font-medium text-white shadow-sm hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileText className="h-4 w-4" />
            <span>Generate Job Sheet</span>
          </button>
        </div>
      </Card>

      {/* Grouped Product Sections */}
      {loading && sections.length === 0 ? (
        <Card className="flex items-center justify-center gap-2 p-12 text-sm text-zinc-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Calculating production requirements from orders &amp; stock...</span>
        </Card>
      ) : sections.length === 0 ? (
        <EmptyState
          icon={<Factory className="h-5 w-5" />}
          title="No production required"
          description="All active orders are covered by available stock or already assigned to existing job sheets."
        />
      ) : (
        <div className="space-y-4">
          {sections.map((sec) => (
            <Card key={sec.sectionKey} className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50/90 px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <h3 className="text-sm font-bold tracking-wide text-zinc-950 uppercase">
                    {sec.product_name}
                  </h3>
                  <span className="text-zinc-300">|</span>
                  <span className="font-mono text-xs font-semibold text-zinc-700">
                    {sec.style_code}
                  </span>
                </div>
                <span className="rounded-full bg-zinc-950 px-2.5 py-0.5 font-mono text-xs font-semibold text-white">
                  {sec.total_unassigned_qty} PCS Required
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-zinc-100 text-xs font-semibold text-zinc-500">
                      <th className="w-10 px-4 py-2.5 text-center">Select</th>
                      <th className="px-4 py-2.5">Size</th>
                      <th className="px-4 py-2.5">Colour</th>
                      <th className="px-4 py-2.5">Orders</th>
                      <th className="px-4 py-2.5 text-right">Order Qty</th>
                      <th className="px-4 py-2.5 text-right">From Stock</th>
                      <th className="px-4 py-2.5 text-right">Assigned</th>
                      <th className="px-4 py-2.5 text-right">Remaining Needed</th>
                      <th className="w-40 px-4 py-2.5 text-right">Assign Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {sec.items.map((it) => {
                      const isSelected = (selectedMap[it.groupKey] ?? 0) > 0;
                      const assignVal = selectedMap[it.groupKey] ?? "";

                      return (
                        <tr
                          key={it.groupKey}
                          className={
                            isSelected ? "bg-zinc-50" : "hover:bg-zinc-50/50"
                          }
                        >
                          <td className="px-4 py-3 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleItem(it)}
                              className="h-4 w-4 rounded border-zinc-300 text-zinc-950 focus:ring-zinc-950"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-xs font-semibold text-zinc-900">
                              {it.size}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-medium text-zinc-800">
                            {it.colour}
                          </td>
                          <td className="px-4 py-3 text-xs text-zinc-500">
                            {it.order_count} order(s):{" "}
                            <span className="font-mono text-zinc-700">
                              {it.order_numbers.slice(0, 3).join(", ")}
                              {it.order_numbers.length > 3
                                ? ` +${it.order_numbers.length - 3}`
                                : ""}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-zinc-600">
                            {it.total_required_qty}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-emerald-700">
                            {it.total_allocated_qty}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-zinc-500">
                            {it.total_assigned_qty}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-sm font-bold text-zinc-950">
                            {it.total_unassigned_qty} PCS
                          </td>
                          <td className="px-4 py-3 text-right">
                            <input
                              type="number"
                              min={0}
                              max={it.total_unassigned_qty}
                              value={assignVal}
                              placeholder={String(it.total_unassigned_qty)}
                              onChange={(e) => updateAssignQty(it, e.target.value)}
                              className="h-9 w-24 rounded-lg border border-zinc-200 bg-white px-2.5 text-right font-mono text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Generate Job Sheet Modal */}
      <Modal
        open={confirmModalOpen}
        onClose={() => setConfirmModalOpen(false)}
        title="Generate Production Job Sheet"
        description={`Assigning ${selectedTotalQty} PCS across ${selectedEntries.length} item line(s). Job sheet number will be generated automatically.`}
      >
        <form onSubmit={handleGenerateJobSheet} className="space-y-4">
          <div className="max-h-48 overflow-y-auto rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs">
            {selectedEntries.map(({ item, assignQty }) => (
              <div
                key={item.groupKey}
                className="flex items-center justify-between py-1"
              >
                <span className="font-medium text-zinc-800">
                  {item.product_name} ({item.style_code}) · {item.size} ·{" "}
                  {item.colour}
                </span>
                <span className="font-mono font-semibold text-zinc-950">
                  {assignQty} PCS
                </span>
              </div>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">
                Date
              </label>
              <input
                type="date"
                required
                value={meta.generated_date}
                onChange={(e) =>
                  setMeta((p) => ({ ...p, generated_date: e.target.value }))
                }
                className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">
                Prepared By
              </label>
              <input
                type="text"
                value={meta.prepared_by}
                onChange={(e) =>
                  setMeta((p) => ({ ...p, prepared_by: e.target.value }))
                }
                className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">
                Checked By (Optional)
              </label>
              <input
                type="text"
                value={meta.checked_by}
                onChange={(e) =>
                  setMeta((p) => ({ ...p, checked_by: e.target.value }))
                }
                className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">
                Approved By (Optional)
              </label>
              <input
                type="text"
                value={meta.approved_by}
                onChange={(e) =>
                  setMeta((p) => ({ ...p, approved_by: e.target.value }))
                }
                className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">
              Notes (Optional)
            </label>
            <input
              type="text"
              value={meta.notes}
              onChange={(e) => setMeta((p) => ({ ...p, notes: e.target.value }))}
              placeholder="Production priority or special instructions"
              className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConfirmModalOpen(false)}
              className="rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={generating}
              className="inline-flex items-center gap-2 rounded-xl bg-zinc-950 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
            >
              {generating && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Confirm &amp; Generate ({selectedTotalQty} PCS)</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
