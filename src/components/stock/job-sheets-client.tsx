"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Download,
  Edit3,
  Eye,
  FileText,
  Loader2,
  Printer,
  Search,
  Trash2,
} from "lucide-react";
import { Card, ConfirmDialog, EmptyState, Modal } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast-provider";
import { JobSheetDocument } from "@/components/stock/job-sheet-document";
import { downloadJobSheetPdf } from "@/lib/pdf/job-sheet-pdf";
import type { JobSheetRecord, JobSheetStatus } from "@/types/database";

const JOB_STATUS_CONFIG: Record<
  JobSheetStatus,
  { label: string; badgeClass: string }
> = {
  PENDING: {
    label: "Pending",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
  },
  IN_PRODUCTION: {
    label: "In Production",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-800",
  },
  COMPLETED: {
    label: "Completed",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
};

export function JobSheetsClient({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const [jobSheets, setJobSheets] = useState<JobSheetRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [viewingSheet, setViewingSheet] = useState<JobSheetRecord | null>(null);
  const [editingSheet, setEditingSheet] = useState<JobSheetRecord | null>(null);
  const [editForm, setEditForm] = useState<{
    status: JobSheetStatus;
    generated_date: string;
    prepared_by: string;
    checked_by: string;
    approved_by: string;
    notes: string;
    items: Array<{
      id: string;
      product_name: string;
      style_code: string;
      size: string;
      colour: string;
      quantity: number;
    }>;
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [deletingSheet, setDeletingSheet] = useState<JobSheetRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadJobSheets = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (statusFilter) qs.set("status", statusFilter);
      if (dateFrom) qs.set("dateFrom", dateFrom);
      if (dateTo) qs.set("dateTo", dateTo);

      const res = await fetch(`/api/stock/job-sheets?${qs.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = await res.json();
        setJobSheets(json.jobSheets ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, dateFrom, dateTo]);

  useEffect(() => {
    const t = setTimeout(loadJobSheets, 150);
    return () => clearTimeout(t);
  }, [loadJobSheets]);

  function openEdit(sheet: JobSheetRecord) {
    setEditingSheet(sheet);
    setEditForm({
      status: sheet.status,
      generated_date: sheet.generated_date,
      prepared_by: sheet.prepared_by ?? "",
      checked_by: sheet.checked_by ?? "",
      approved_by: sheet.approved_by ?? "",
      notes: sheet.notes ?? "",
      items: (sheet.items ?? []).map((it) => ({
        id: it.id,
        product_name: it.product_name,
        style_code: it.style_code,
        size: it.size,
        colour: it.colour,
        quantity: it.quantity,
      })),
    });
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSheet || !editForm) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/stock/job-sheets/${editingSheet.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editForm),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to update job sheet");
        return;
      }
      toast.success(`Updated ${editingSheet.job_sheet_number}`);
      setEditingSheet(null);
      setEditForm(null);
      await loadJobSheets();
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingSheet) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/stock/job-sheets/${deletingSheet.id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to delete job sheet");
        return;
      }
      toast.success(`Deleted ${deletingSheet.job_sheet_number}`);
      setDeletingSheet(null);
      await loadJobSheets();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Job Sheet No. or Product..."
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white pr-3 pl-9 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-800 focus:border-zinc-950 focus:outline-none"
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="IN_PRODUCTION">In Production</option>
            <option value="COMPLETED">Completed</option>
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Date from"
            className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-800 focus:border-zinc-950 focus:outline-none"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Date to"
            className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-800 focus:border-zinc-950 focus:outline-none"
          />

          {(search || statusFilter || dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStatusFilter("");
                setDateFrom("");
                setDateTo("");
              }}
              className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
            >
              Clear
            </button>
          )}
        </div>

        {canManage && (
          <Link
            href="/stock/production"
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-zinc-950 px-4 text-sm font-medium text-white shadow-sm hover:bg-zinc-800"
          >
            <FileText className="h-4 w-4" />
            <span>New Job Sheet</span>
          </Link>
        )}
      </div>

      {/* Job Sheets Table */}
      {loading ? (
        <Card className="flex items-center justify-center gap-2 p-12 text-sm text-zinc-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading job sheets...</span>
        </Card>
      ) : jobSheets.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title="No job sheets found"
          description="Generate a job sheet from the Production Required page whenever stock is insufficient for incoming orders."
          action={
            canManage ? (
              <Link
                href="/stock/production"
                className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
              >
                <span>Go to Production Required</span>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/80 text-xs font-semibold text-zinc-600">
                  <th className="px-4 py-3">Job Sheet Number</th>
                  <th className="px-4 py-3">Generated Date</th>
                  <th className="px-4 py-3 text-right">Total Production Qty</th>
                  <th className="px-4 py-3 text-right">Product Count</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {jobSheets.map((sheet) => {
                  const statusCfg = JOB_STATUS_CONFIG[sheet.status];
                  return (
                    <tr key={sheet.id} className="hover:bg-zinc-50/60">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-zinc-950">
                        {sheet.job_sheet_number}
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-700">
                        {sheet.generated_date}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-zinc-950">
                        {sheet.total_quantity} PCS
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-zinc-600">
                        {sheet.product_count}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusCfg.badgeClass}`}
                        >
                          {statusCfg.label}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingSheet(sheet)}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
                            title="View Job Sheet"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadJobSheetPdf(sheet)}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
                            title="Download PDF"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>PDF</span>
                          </button>
                          <Link
                            href={`/print/job-sheets/${sheet.id}`}
                            target="_blank"
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
                            title="Print A4 Job Sheet"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            <span>Print</span>
                          </Link>
                          {canManage && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(sheet)}
                                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                                title="Edit Job Sheet"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingSheet(sheet)}
                                className="rounded-lg p-1.5 text-zinc-500 hover:bg-rose-50 hover:text-rose-600"
                                title="Delete Job Sheet"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* View A4 Preview Modal */}
      <Modal
        open={Boolean(viewingSheet)}
        onClose={() => setViewingSheet(null)}
        title={viewingSheet ? `Job Sheet · ${viewingSheet.job_sheet_number}` : "Job Sheet"}
        maxWidthClass="max-w-4xl"
      >
        {viewingSheet && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => downloadJobSheetPdf(viewingSheet)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download PDF</span>
              </button>
              <Link
                href={`/print/job-sheets/${viewingSheet.id}`}
                target="_blank"
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print A4</span>
              </Link>
            </div>
            <div className="overflow-auto rounded-xl border border-zinc-200 bg-zinc-100 p-4">
              <JobSheetDocument jobSheet={viewingSheet} className="shadow-sm" />
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Job Sheet Modal */}
      <Modal
        open={Boolean(editingSheet && editForm)}
        onClose={() => {
          setEditingSheet(null);
          setEditForm(null);
        }}
        title={
          editingSheet
            ? `Edit Job Sheet · ${editingSheet.job_sheet_number}`
            : "Edit Job Sheet"
        }
        maxWidthClass="max-w-2xl"
      >
        {editingSheet && editForm && (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">
                  Status
                </label>
                <select
                  value={editForm.status}
                  onChange={(e) =>
                    setEditForm((p) =>
                      p ? { ...p, status: e.target.value as JobSheetStatus } : p
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm focus:border-zinc-950 focus:outline-none"
                >
                  <option value="PENDING">Pending</option>
                  <option value="IN_PRODUCTION">In Production</option>
                  <option value="COMPLETED">Completed</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">
                  Generated Date
                </label>
                <input
                  type="date"
                  required
                  value={editForm.generated_date}
                  onChange={(e) =>
                    setEditForm((p) =>
                      p ? { ...p, generated_date: e.target.value } : p
                    )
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
                  value={editForm.prepared_by}
                  onChange={(e) =>
                    setEditForm((p) =>
                      p ? { ...p, prepared_by: e.target.value } : p
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">
                  Checked By
                </label>
                <input
                  type="text"
                  value={editForm.checked_by}
                  onChange={(e) =>
                    setEditForm((p) =>
                      p ? { ...p, checked_by: e.target.value } : p
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">
                  Approved By
                </label>
                <input
                  type="text"
                  value={editForm.approved_by}
                  onChange={(e) =>
                    setEditForm((p) =>
                      p ? { ...p, approved_by: e.target.value } : p
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">
                  Notes
                </label>
                <input
                  type="text"
                  value={editForm.notes}
                  onChange={(e) =>
                    setEditForm((p) => (p ? { ...p, notes: e.target.value } : p))
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="mb-2 text-xs font-semibold text-zinc-700">
                Production Line Items
              </div>
              <div className="space-y-2">
                {editForm.items.map((it, idx) => (
                  <div
                    key={it.id}
                    className="grid grid-cols-12 items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-2.5 text-xs"
                  >
                    <div className="col-span-4 font-medium text-zinc-900">
                      {it.product_name}{" "}
                      <span className="font-mono text-zinc-500">
                        ({it.style_code})
                      </span>
                    </div>
                    <div className="col-span-2 text-zinc-700">{it.size}</div>
                    <div className="col-span-3 text-zinc-700">{it.colour}</div>
                    <div className="col-span-2">
                      <input
                        type="number"
                        min={1}
                        required
                        value={it.quantity}
                        onChange={(e) => {
                          const q = Math.max(1, Number.parseInt(e.target.value, 10) || 1);
                          setEditForm((p) => {
                            if (!p) return p;
                            const nextItems = [...p.items];
                            nextItems[idx] = { ...nextItems[idx], quantity: q };
                            return { ...p, items: nextItems };
                          });
                        }}
                        className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2 text-right font-mono text-xs"
                      />
                    </div>
                    <div className="col-span-1 text-right">
                      {editForm.items.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditForm((p) =>
                              p
                                ? {
                                    ...p,
                                    items: p.items.filter((_, i) => i !== idx),
                                  }
                                : p
                            )
                          }
                          className="rounded p-1 text-zinc-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Remove line"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setEditingSheet(null);
                  setEditForm(null);
                }}
                className="rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="inline-flex items-center gap-2 rounded-xl bg-zinc-950 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
              >
                {savingEdit && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Save Changes</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deletingSheet)}
        onClose={() => setDeletingSheet(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Job Sheet"
        message={
          deletingSheet
            ? `Delete ${deletingSheet.job_sheet_number} (${deletingSheet.total_quantity} PCS)? Any still-active order shortages assigned to this job sheet will return to Production Required.`
            : ""
        }
        confirmLabel="Delete Job Sheet"
        destructive
        loading={deleting}
      />
    </div>
  );
}
