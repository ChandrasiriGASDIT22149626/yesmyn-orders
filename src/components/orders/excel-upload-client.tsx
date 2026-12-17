"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  HelpCircle,
  Layers,
  Loader2,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { formatLKR } from "@/lib/utils/date";
import { serializeWorkbookWithFreeze } from "@/lib/excel/exports";
import {
  Card,
  ConfirmDialog,
  PaymentBadge,
  StatusBadge,
} from "@/components/ui/primitives";
import { PreviewOrderEditModal } from "@/components/orders/order-crud-modals";
import { useToast } from "@/components/ui/toast-provider";
import { classifyExcelOrderStatus } from "@/lib/excel/order-import";
import type { OrderStatus } from "@/types/database";
import type { PreviewOrderWithDbStatus } from "@/app/api/orders/import/route";

interface PreviewResponse {
  fileName: string;
  sheetName: string;
  headerRowNumber: number;
  detectedColumns: Record<string, string>;
  totalOrders: number;
  totalProductRows: number;
  validCount: number;
  needsReviewCount: number;
  duplicateCount: number;
  invalidCount: number;
  confirmedCount: number;
  processingCount: number;
  deliveredCount: number;
  returnCount: number;
  orders: PreviewOrderWithDbStatus[];
}

interface CommitResponse {
  fileName: string;
  totalOrders: number;
  totalProductRows: number;
  importedCount: number;
  duplicateCount: number;
  reviewRequiredCount: number;
  failedCount: number;
  statusBreakdown: Record<string, number>;
  results: Array<{
    rowNumber: number;
    order_number: string;
    customer_name: string;
    itemCount: number;
    order_status: OrderStatus | null;
    outcome: "imported" | "duplicate" | "needs_review" | "failed";
    message: string;
  }>;
}

export function ExcelUploadClient() {
  const router = useRouter();
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [parseError, setParseError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [editPreviewTarget, setEditPreviewTarget] =
    useState<PreviewOrderWithDbStatus | null>(null);
  const [removePreviewTarget, setRemovePreviewTarget] =
    useState<PreviewOrderWithDbStatus | null>(null);
  const [statusOverrides, setStatusOverrides] = useState<Record<string, string>>({});
  const [bulkReviewStatus, setBulkReviewStatus] = useState<string>("");
  const [commitResult, setCommitResult] = useState<CommitResponse | null>(null);
  const [previewFilter, setPreviewFilter] = useState<
    "all" | "valid" | "needs_review" | "duplicate" | "invalid"
  >("all");

  function handleDownloadTemplate() {
    const headers = [
      "Order Date",
      "Order ID",
      "Customer Name",
      "Address",
      "Contact Number",
      "Product Name",
      "Size",
      "Colour",
      "Quantity",
      "Unit Price (LKR)",
      "Order Amount (LKR)",
      "Payment Status",
      "Courier / Tracking No.",
      "Status",
    ];
    const sampleRows = [
      [
        "2026-12-17",
        "YES-001001",
        "Kasun Perera",
        "No 25, Colombo Road, Gampaha",
        "0771234567",
        "YS002V1",
        "XL",
        "Pink",
        1,
        "LKR 2,750.00",
        "LKR 2,750.00",
        "Unpaid",
        "Domex / DMX-1001",
        "Confirmed",
      ],
      [
        "2026-12-17",
        "YES-001001",
        "Kasun Perera",
        "No 25, Colombo Road, Gampaha",
        "0771234567",
        "YS004V1",
        "L",
        "Cream",
        1,
        "LKR 2,500.00",
        "LKR 2,500.00",
        "Unpaid",
        "Domex / DMX-1001",
        "Confirmed",
      ],
      [
        "2026-12-17",
        "YES-001001",
        "Kasun Perera",
        "No 25, Colombo Road, Gampaha",
        "0771234567",
        "YS004V1",
        "L",
        "Blue",
        1,
        "LKR 2,500.00",
        "LKR 2,500.00",
        "Unpaid",
        "Domex / DMX-1001",
        "Confirmed",
      ],
      [
        "2026-12-17",
        "YES-001002",
        "Nethmi Silva",
        "No 18, Galle Road, Dehiwala",
        "0719876543",
        "YS009V2 Linen Dress",
        "M",
        "Black",
        1,
        "LKR 4,500.00",
        "LKR 4,500.00",
        "Paid",
        "Koombiyo / KMB-2041",
        "Processing",
      ],
    ];
    const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
    // Explicitly enforce text formatting on Order ID & Contact Number cells
    for (let r = 1; r <= sampleRows.length; r++) {
      for (const col of [1, 4]) {
        const ref = XLSX.utils.encode_cell({ r, c: col });
        if (ws[ref]) {
          ws[ref].t = "s";
          ws[ref].z = "@";
        }
      }
    }
    ws["!cols"] = headers.map((h) => ({ wch: Math.max(16, h.length + 4) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Orders");
    const bytes = serializeWorkbookWithFreeze(wb);
    const blob = new Blob([bytes as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "YESMYN_Orders_Template.xlsx";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function processFileForPreview(file: File) {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".xlsx") && !lower.endsWith(".xls")) {
      const msg = "Invalid file format. Please upload an Excel file (.xlsx or .xls).";
      setParseError(msg);
      toast.error("Invalid file format", msg);
      return;
    }

    setSelectedFile(file);
    setParseError(null);
    setPreview(null);
    setStatusOverrides({});
    setCommitResult(null);
    setParsing(true);

    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", "preview");

      const res = await fetch("/api/orders/import", {
        method: "POST",
        body: fd,
      });
      const json = await res.json();

      if (!res.ok) {
        setParseError(json.error || "Unable to read Excel file.");
        toast.error("Excel parse error", json.error);
        return;
      }

      const data = json as PreviewResponse;
      setPreview(data);
      setPreviewFilter("all");
      toast.info(
        `Parsed ${data.totalOrders} order(s) (${data.totalProductRows} product row(s))`,
        `${data.validCount} ready, ${data.needsReviewCount} status review, ${data.duplicateCount} duplicate`
      );
    } catch {
      setParseError("Network error while analyzing Excel file.");
      toast.error("Upload failed");
    } finally {
      setParsing(false);
    }
  }

  const evaluatedOrders = useMemo(() => {
    if (!preview) return [];
    return preview.orders.map((ord) => {
      if (ord.importState === "duplicate" || ord.importState === "invalid") {
        return ord;
      }
      const overrideRaw = statusOverrides[ord.groupKey];
      if (overrideRaw) {
        const classified = classifyExcelOrderStatus(overrideRaw);
        if (classified.status) {
          return {
            ...ord,
            order_status: classified.status,
            status_section: classified.section,
            needsStatusReview: false,
            importState: "valid" as const,
          };
        }
      }
      return ord;
    });
  }, [preview, statusOverrides]);

  const summary = useMemo(() => {
    const counts = {
      totalOrders: preview?.totalOrders ?? 0,
      totalProductRows: preview?.totalProductRows ?? 0,
      readyCount: 0,
      Confirmed: 0,
      Processing: 0,
      Delivered: 0,
      Return: 0,
      needsReviewCount: 0,
      duplicateCount: 0,
      invalidCount: 0,
    };

    for (const ord of evaluatedOrders) {
      if (ord.importState === "duplicate") {
        counts.duplicateCount += 1;
      } else if (ord.importState === "invalid") {
        counts.invalidCount += 1;
      } else if (ord.importState === "needs_review") {
        counts.needsReviewCount += 1;
      } else if (ord.importState === "valid") {
        counts.readyCount += 1;
        if (ord.status_section === "Confirmed") counts.Confirmed += 1;
        else if (ord.status_section === "Processing") counts.Processing += 1;
        else if (ord.status_section === "Delivered") counts.Delivered += 1;
        else if (ord.status_section === "Return") counts.Return += 1;
      }
    }
    return counts;
  }, [preview, evaluatedOrders]);

  async function revalidatePreviewList(nextOrders: PreviewOrderWithDbStatus[]) {
    if (!preview) return;
    if (nextOrders.length === 0) {
      resetUpload();
      toast.info("All preview rows removed");
      return;
    }

    const fd = new FormData();
    fd.append("mode", "revalidate");
    fd.append("fileName", preview.fileName);
    fd.append("sheetName", preview.sheetName);
    fd.append("headerRowNumber", String(preview.headerRowNumber));
    fd.append("ordersPayload", JSON.stringify(nextOrders));

    const res = await fetch("/api/orders/import", {
      method: "POST",
      body: fd,
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error("Revalidation failed", json.error);
      return;
    }
    setPreview((prev) =>
      prev
        ? {
            ...(json as PreviewResponse),
            detectedColumns: prev.detectedColumns,
          }
        : (json as PreviewResponse)
    );
  }

  async function handleSavePreviewRowEdit(updatedRow: PreviewOrderWithDbStatus) {
    if (!preview) return;
    const nextOrders = preview.orders.map((ord) =>
      ord.groupKey === updatedRow.groupKey ? updatedRow : ord
    );
    if (updatedRow.order_status) {
      setStatusOverrides((prev) => {
        const next = { ...prev };
        delete next[updatedRow.groupKey];
        return next;
      });
    }
    await revalidatePreviewList(nextOrders);
    toast.success(
      "Preview row updated",
      `${updatedRow.order_number || `#${updatedRow.rowNumber}`} revalidated`
    );
  }

  async function handleRemovePreviewRow(target: PreviewOrderWithDbStatus) {
    if (!preview) return;
    const nextOrders = preview.orders.filter((ord) => ord.groupKey !== target.groupKey);
    setRemovePreviewTarget(null);
    setStatusOverrides((prev) => {
      const next = { ...prev };
      delete next[target.groupKey];
      return next;
    });
    await revalidatePreviewList(nextOrders);
    toast.info(
      "Removed from preview",
      target.order_number || `Row #${target.rowNumber}`
    );
  }

  function handleApplyBulkReviewStatus() {
    if (!bulkReviewStatus) return;
    const reviewOrders = evaluatedOrders.filter((ord) => ord.importState === "needs_review");
    if (reviewOrders.length === 0) return;
    setStatusOverrides((prev) => {
      const next = { ...prev };
      for (const ord of reviewOrders) {
        next[ord.groupKey] = bulkReviewStatus;
      }
      return next;
    });
    toast.success(
      `Assigned "${bulkReviewStatus}" to ${reviewOrders.length} status review order(s)`
    );
    setBulkReviewStatus("");
  }

  async function handleConfirmImport() {
    if (!preview || summary.readyCount === 0 || importing) return;
    setImporting(true);
    const total = preview.orders.length;
    setImportProgress({ done: 0, total });

    const CHUNK_SIZE = 50;
    const aggregated: CommitResponse = {
      fileName: preview.fileName,
      totalOrders: total,
      totalProductRows: preview.totalProductRows,
      importedCount: 0,
      duplicateCount: 0,
      reviewRequiredCount: 0,
      failedCount: 0,
      statusBreakdown: {
        CONFIRMED: 0,
        PROCESSING: 0,
        DELIVERED: 0,
        RETURNED: 0,
      },
      results: [],
    };

    try {
      for (let i = 0; i < total; i += CHUNK_SIZE) {
        const batch = preview.orders.slice(i, i + CHUNK_SIZE);
        const batchOverrides: Record<string, string> = {};
        for (const ord of batch) {
          if (statusOverrides[ord.groupKey]) {
            batchOverrides[ord.groupKey] = statusOverrides[ord.groupKey];
          }
        }

        const fd = new FormData();
        fd.append("mode", "commit");
        fd.append("fileName", preview.fileName);
        fd.append("sheetName", preview.sheetName);
        fd.append("headerRowNumber", String(preview.headerRowNumber));
        fd.append("ordersPayload", JSON.stringify(batch));
        if (Object.keys(batchOverrides).length > 0) {
          fd.append("statusOverrides", JSON.stringify(batchOverrides));
        }

        const res = await fetch("/api/orders/import", {
          method: "POST",
          body: fd,
          cache: "no-store",
        });
        const json = await res.json();

        if (!res.ok) {
          toast.error("Import failed", json.error || "Could not import Excel rows.");
          if (aggregated.importedCount > 0) {
            setCommitResult(aggregated);
            window.dispatchEvent(new Event("yesmyn:orders-updated"));
            router.refresh();
          }
          return;
        }

        const batchRes = json as CommitResponse;
        aggregated.importedCount += batchRes.importedCount ?? 0;
        aggregated.duplicateCount += batchRes.duplicateCount ?? 0;
        aggregated.reviewRequiredCount += batchRes.reviewRequiredCount ?? 0;
        aggregated.failedCount += batchRes.failedCount ?? 0;
        for (const [k, v] of Object.entries(batchRes.statusBreakdown ?? {})) {
          aggregated.statusBreakdown[k] = (aggregated.statusBreakdown[k] ?? 0) + (v ?? 0);
        }
        if (Array.isArray(batchRes.results)) {
          aggregated.results.push(...batchRes.results);
        }

        setImportProgress({ done: Math.min(i + batch.length, total), total });
      }

      setCommitResult(aggregated);
      window.dispatchEvent(new Event("yesmyn:orders-updated"));
      router.refresh();

      if (aggregated.importedCount > 0 && aggregated.failedCount === 0) {
        toast.success(
          `Imported ${aggregated.importedCount} order(s)`,
          `${aggregated.duplicateCount} duplicate · ${aggregated.reviewRequiredCount} review · ${aggregated.failedCount} failed`
        );
      } else if (aggregated.importedCount > 0) {
        toast.info(
          `Imported ${aggregated.importedCount} order(s) with ${aggregated.failedCount} failure(s)`,
          `${aggregated.duplicateCount} duplicate · ${aggregated.reviewRequiredCount} review`
        );
      } else if (aggregated.failedCount > 0) {
        toast.error(
          `Import failed for ${aggregated.failedCount} order(s)`,
          "Review the error breakdown below for details."
        );
      } else {
        toast.info(
          "No new orders imported",
          `${aggregated.duplicateCount} duplicate(s) · ${aggregated.reviewRequiredCount} status review`
        );
      }
    } catch {
      toast.error("Network error during import");
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  }

  function resetUpload() {
    setSelectedFile(null);
    setPreview(null);
    setStatusOverrides({});
    setBulkReviewStatus("");
    setCommitResult(null);
    setImportProgress(null);
    setParseError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  const filteredPreviewOrders = useMemo(() => {
    if (previewFilter === "all") return evaluatedOrders;
    return evaluatedOrders.filter((ord) => ord.importState === previewFilter);
  }, [evaluatedOrders, previewFilter]);

  return (
    <div className="space-y-6">
      {/* Upload Dropzone */}
      <Card className="p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-950">
              Bulk Excel Order Import (.xlsx / .xls)
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Upload your YESMYN Excel sheet directly (Order Date, Order ID, Customer Name, Address, Contact Number, Product Name, Size, Colour, Quantity, Unit Price (LKR), Order Amount (LKR), Payment Status, Courier / Tracking No., Status). Rows sharing the same Order ID are grouped into multi-product orders automatically.
            </p>
          </div>

          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download YESMYN Template</span>
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) processFileForPreview(f);
          }}
          className="hidden"
        />

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) processFileForPreview(f);
          }}
          onClick={() => !parsing && !importing && fileInputRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
            dragging
              ? "border-zinc-950 bg-zinc-50"
              : "border-zinc-200 bg-zinc-50/40 hover:border-zinc-400 hover:bg-zinc-50"
          }`}
        >
          {parsing ? (
            <>
              <Loader2 className="h-8 w-8 animate-spin text-zinc-700" />
              <p className="mt-3 text-sm font-medium text-zinc-950">
                Reading and grouping YESMYN Excel orders...
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Grouping multi-product Order IDs, validating contacts &amp; amounts, and classifying statuses
              </p>
            </>
          ) : (
            <>
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-950 text-white shadow-sm">
                <UploadCloud className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-semibold text-zinc-950">
                {selectedFile
                  ? `Selected: ${selectedFile.name}`
                  : "Click to upload or drag & drop your YESMYN Excel file"}
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Supports <span className="font-mono">.xlsx</span> and{" "}
                <span className="font-mono">.xls</span> · Preserves Order IDs, multi-item orders, leading-zero numbers, and LKR amounts
              </p>
            </>
          )}
        </div>

        {parseError && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <div>
              <div className="font-semibold">Excel Format Error</div>
              <p className="mt-0.5">{parseError}</p>
            </div>
          </div>
        )}
      </Card>

      {/* Final Import Summary */}
      {commitResult && (
        <Card
          className={`p-6 ${
            commitResult.importedCount === 0 && commitResult.failedCount > 0
              ? "border-rose-200 bg-rose-50/30"
              : commitResult.importedCount === 0 || commitResult.failedCount > 0
                ? "border-amber-200 bg-amber-50/30"
                : "border-emerald-200 bg-emerald-50/30"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              {commitResult.importedCount === 0 && commitResult.failedCount > 0 ? (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-700">
                  <AlertCircle className="h-5 w-5" />
                </div>
              ) : commitResult.importedCount === 0 || commitResult.failedCount > 0 ? (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                  <AlertTriangle className="h-5 w-5" />
                </div>
              ) : (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
              )}
              <div>
                <h3 className="text-base font-semibold text-zinc-950">
                  {commitResult.importedCount === 0 && commitResult.failedCount > 0
                    ? `Excel Import Failed (${commitResult.fileName})`
                    : commitResult.importedCount === 0
                      ? `No New Orders Imported (${commitResult.fileName})`
                      : commitResult.failedCount > 0
                        ? `Excel Import Completed with Warnings (${commitResult.fileName})`
                        : `Excel Import Completed (${commitResult.fileName})`}
                </h3>
                <p className="mt-0.5 text-xs text-zinc-600">
                  Processed {commitResult.totalOrders} order(s) ({commitResult.totalProductRows} product row(s)) against the database.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={resetUpload}
              className="rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              Upload Another File
            </button>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-emerald-200 bg-white p-3.5">
              <div className="text-xs text-emerald-700">Imported Orders</div>
              <div className="mt-1 text-2xl font-semibold text-emerald-900">
                {commitResult.importedCount}
              </div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-white p-3.5">
              <div className="text-xs text-amber-700">Duplicates Skipped</div>
              <div className="mt-1 text-2xl font-semibold text-amber-900">
                {commitResult.duplicateCount}
              </div>
            </div>
            <div className="rounded-xl border border-violet-200 bg-white p-3.5">
              <div className="text-xs text-violet-700">Left Unreviewed</div>
              <div className="mt-1 text-2xl font-semibold text-violet-900">
                {commitResult.reviewRequiredCount}
              </div>
            </div>
            <div className="rounded-xl border border-rose-200 bg-white p-3.5">
              <div className="text-xs text-rose-700">Failed / Invalid</div>
              <div className="mt-1 text-2xl font-semibold text-rose-900">
                {commitResult.failedCount}
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-2.5">
            <Link
              href="/orders/confirmed"
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-medium text-indigo-800 hover:bg-indigo-100"
            >
              <span>Confirmed ({commitResult.statusBreakdown.CONFIRMED ?? 0})</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/orders/processing"
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-800 hover:bg-amber-100"
            >
              <span>Processing ({commitResult.statusBreakdown.PROCESSING ?? 0})</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/orders/delivered"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
            >
              <span>Delivered ({commitResult.statusBreakdown.DELIVERED ?? 0})</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/orders/returned"
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800 hover:bg-rose-100"
            >
              <span>Return ({commitResult.statusBreakdown.RETURNED ?? 0})</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {commitResult.results.length > 0 && (
            <div className="mt-5 overflow-hidden rounded-xl border border-zinc-200 bg-white">
              <div className="flex items-center justify-between border-b border-zinc-100 bg-zinc-50 px-4 py-2.5">
                <span className="text-xs font-semibold text-zinc-800">
                  Import Results Breakdown ({commitResult.results.length})
                </span>
                {commitResult.failedCount > 0 && (
                  <span className="text-xs font-medium text-rose-700">
                    {commitResult.failedCount} row(s) reported errors
                  </span>
                )}
              </div>
              <div className="max-h-64 overflow-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold text-zinc-500 uppercase">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Order ID</th>
                      <th className="px-3 py-2">Customer</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Outcome</th>
                      <th className="px-3 py-2">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {commitResult.results.map((r, idx) => (
                      <tr
                        key={`${r.rowNumber}-${r.order_number}-${idx}`}
                        className={r.outcome === "failed" ? "bg-rose-50/40" : ""}
                      >
                        <td className="px-3 py-2 font-mono text-zinc-500">#{r.rowNumber}</td>
                        <td className="px-3 py-2 font-mono font-medium text-zinc-900">
                          {r.order_number}
                        </td>
                        <td className="px-3 py-2 text-zinc-700">
                          {r.customer_name} ({r.itemCount} item{r.itemCount === 1 ? "" : "s"})
                        </td>
                        <td className="px-3 py-2">
                          {r.order_status ? (
                            <StatusBadge status={r.order_status} />
                          ) : (
                            <span className="text-zinc-400">Unresolved</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                              r.outcome === "imported"
                                ? "bg-emerald-100 text-emerald-800"
                                : r.outcome === "duplicate"
                                  ? "bg-amber-100 text-amber-800"
                                  : r.outcome === "needs_review"
                                    ? "bg-violet-100 text-violet-800"
                                    : "bg-rose-100 text-rose-800"
                            }`}
                          >
                            {r.outcome}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-zinc-600">{r.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Preview Table Before Confirmation */}
      {preview && !commitResult && (
        <Card className="overflow-hidden">
          <div className="border-b border-zinc-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-zinc-700" />
                  <h3 className="text-sm font-semibold text-zinc-950">
                    Import Preview · {preview.fileName}
                  </h3>
                  <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600">
                    Sheet: {preview.sheetName} (Header Row {preview.headerRowNumber})
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-500">
                  Review grouped orders, product line items, and any orders requiring status review before confirming import.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={resetUpload}
                  disabled={importing}
                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Clear</span>
                </button>
                <button
                  type="button"
                  disabled={summary.readyCount === 0 || importing}
                  onClick={handleConfirmImport}
                  className="inline-flex items-center gap-2 rounded-xl bg-zinc-950 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-zinc-800 disabled:opacity-50"
                >
                  {importing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>
                    {importing
                      ? importProgress
                        ? `Importing ${importProgress.done} / ${importProgress.total} Orders...`
                        : "Importing Orders..."
                      : `Confirm & Import ${summary.readyCount} Ready Order(s)`}
                  </span>
                </button>
              </div>
            </div>

            {/* Required Preview Metrics Grid */}
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5">
                <div className="text-[11px] text-zinc-500">Total Orders</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-zinc-950">
                  {summary.totalOrders}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5">
                <div className="text-[11px] text-zinc-500">Product Rows</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-zinc-950">
                  {summary.totalProductRows}
                </div>
              </div>
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-2.5">
                <div className="text-[11px] text-indigo-700">Confirmed</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-indigo-950">
                  {summary.Confirmed}
                </div>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-2.5">
                <div className="text-[11px] text-amber-800">Processing</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-amber-950">
                  {summary.Processing}
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5">
                <div className="text-[11px] text-emerald-700">Delivered</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-emerald-950">
                  {summary.Delivered}
                </div>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-2.5">
                <div className="text-[11px] text-rose-700">Return</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-rose-950">
                  {summary.Return}
                </div>
              </div>
              <div className="rounded-xl border border-violet-200 bg-violet-50/70 p-2.5">
                <div className="text-[11px] text-violet-700">Status Review</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-violet-950">
                  {summary.needsReviewCount}
                </div>
              </div>
              <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-2.5">
                <div className="text-[11px] text-orange-700">Duplicates</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-orange-950">
                  {summary.duplicateCount}
                </div>
              </div>
            </div>

            {summary.needsReviewCount > 0 && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-200 bg-violet-50 px-3.5 py-2.5 text-xs text-violet-900">
                <div className="flex items-center gap-2">
                  <HelpCircle className="h-4 w-4 shrink-0 text-violet-600" />
                  <span>
                    <strong>{summary.needsReviewCount}</strong> order(s) have an empty or unrecognized Status cell. Select a status directly in the table below or bulk-assign them before importing.
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={bulkReviewStatus}
                    onChange={(e) => setBulkReviewStatus(e.target.value)}
                    className="h-8 rounded-lg border border-violet-300 bg-white px-2.5 text-xs text-zinc-900 focus:border-zinc-950 focus:outline-none"
                  >
                    <option value="">Assign all Status Review rows to...</option>
                    <option value="Confirmed">Confirmed</option>
                    <option value="Processing">Processing</option>
                    <option value="Delivered">Delivered</option>
                    <option value="Returned">Return</option>
                  </select>
                  <button
                    type="button"
                    disabled={!bulkReviewStatus}
                    onClick={handleApplyBulkReviewStatus}
                    className="rounded-lg bg-violet-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-800 disabled:opacity-40"
                  >
                    Apply
                  </button>
                </div>
              </div>
            )}

            {/* Filter Pills */}
            <div className="mt-4 flex flex-wrap gap-2 border-t border-zinc-100 pt-3 text-xs">
              <button
                type="button"
                onClick={() => setPreviewFilter("all")}
                className={`rounded-lg px-3 py-1.5 font-medium ${
                  previewFilter === "all"
                    ? "bg-zinc-950 text-white"
                    : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
                }`}
              >
                All Orders ({summary.totalOrders})
              </button>
              <button
                type="button"
                onClick={() => setPreviewFilter("valid")}
                className={`rounded-lg px-3 py-1.5 font-medium ${
                  previewFilter === "valid"
                    ? "bg-emerald-600 text-white"
                    : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                }`}
              >
                Ready to Import ({summary.readyCount})
              </button>
              <button
                type="button"
                onClick={() => setPreviewFilter("needs_review")}
                className={`rounded-lg px-3 py-1.5 font-medium ${
                  previewFilter === "needs_review"
                    ? "bg-violet-600 text-white"
                    : "bg-violet-50 text-violet-800 hover:bg-violet-100"
                }`}
              >
                Status Review ({summary.needsReviewCount})
              </button>
              <button
                type="button"
                onClick={() => setPreviewFilter("duplicate")}
                className={`rounded-lg px-3 py-1.5 font-medium ${
                  previewFilter === "duplicate"
                    ? "bg-amber-600 text-white"
                    : "bg-amber-50 text-amber-800 hover:bg-amber-100"
                }`}
              >
                Duplicates ({summary.duplicateCount})
              </button>
              <button
                type="button"
                onClick={() => setPreviewFilter("invalid")}
                className={`rounded-lg px-3 py-1.5 font-medium ${
                  previewFilter === "invalid"
                    ? "bg-rose-600 text-white"
                    : "bg-rose-50 text-rose-800 hover:bg-rose-100"
                }`}
              >
                Invalid ({summary.invalidCount})
              </button>
            </div>
          </div>

          <div className="max-h-[560px] overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
                <tr>
                  <th className="px-3.5 py-2.5">Rows</th>
                  <th className="px-3.5 py-2.5">Order ID &amp; Date</th>
                  <th className="px-3.5 py-2.5">Customer &amp; Contact</th>
                  <th className="px-3.5 py-2.5">Address</th>
                  <th className="px-3.5 py-2.5">Products (Size · Colour · Qty · Price)</th>
                  <th className="px-3.5 py-2.5">Order Amount &amp; Payment</th>
                  <th className="px-3.5 py-2.5">Courier / Tracking</th>
                  <th className="px-3.5 py-2.5">Status / Review</th>
                  <th className="px-3.5 py-2.5">Validation</th>
                  <th className="px-3.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filteredPreviewOrders.map((ord) => (
                  <tr
                    key={ord.groupKey}
                    className={
                      ord.importState === "invalid"
                        ? "bg-rose-50/50"
                        : ord.importState === "duplicate"
                          ? "bg-amber-50/40"
                          : ord.importState === "needs_review"
                            ? "bg-violet-50/40"
                            : "hover:bg-zinc-50"
                    }
                  >
                    <td className="px-3.5 py-3 align-top font-mono text-zinc-500">
                      {ord.rowNumbers.length > 1
                        ? `#${ord.rowNumbers.join(", #")}`
                        : `#${ord.rowNumber}`}
                    </td>

                    <td className="px-3.5 py-3 align-top font-mono font-semibold text-zinc-950">
                      {ord.order_number || (
                        <span className="font-sans font-normal text-zinc-400">
                          Auto (YES-...)
                        </span>
                      )}
                      <div className="mt-0.5 font-sans text-[11px] font-normal text-zinc-400">
                        {ord.order_date}
                      </div>
                    </td>

                    <td className="px-3.5 py-3 align-top">
                      <div className="font-medium text-zinc-950">
                        {ord.customer_name || "—"}
                      </div>
                      <div className="font-mono text-zinc-600">
                        {ord.customer_phone || "—"}
                      </div>
                    </td>

                    <td className="max-w-[200px] px-3.5 py-3 align-top text-zinc-600">
                      <div className="line-clamp-2">{ord.delivery_address || "—"}</div>
                      <div className="mt-0.5 text-[11px] text-zinc-400">
                        {ord.city}, {ord.district}
                      </div>
                    </td>

                    <td className="min-w-[230px] px-3.5 py-3 align-top">
                      {ord.items.length > 1 && (
                        <div className="mb-1.5 inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-700">
                          <Layers className="h-3 w-3" />
                          <span>{ord.items.length} product rows grouped</span>
                        </div>
                      )}
                      <div className="space-y-1">
                        {ord.items.map((item, idx) => (
                          <div
                            key={`${ord.groupKey}-${idx}`}
                            className="rounded-lg border border-zinc-100 bg-white px-2 py-1 text-[11px]"
                          >
                            <span className="font-semibold text-zinc-900">
                              {item.product_name || item.product_code}
                            </span>
                            {" · "}
                            <span className="font-medium text-zinc-700">
                              {item.custom_size_details && item.size === "Custom"
                                ? item.custom_size_details
                                : item.size}
                            </span>
                            {item.colour ? ` · ${item.colour}` : ""}
                            {" · "}
                            <span className="font-mono text-zinc-700">
                              Qty {item.quantity}
                            </span>
                            {item.unit_price > 0 && (
                              <span className="font-mono text-zinc-400">
                                {" "}
                                ({formatLKR(item.unit_price)})
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </td>

                    <td className="px-3.5 py-3 align-top">
                      <div className="font-mono font-semibold text-zinc-950">
                        {formatLKR(ord.grand_total)}
                      </div>
                      <div className="mt-1">
                        <PaymentBadge status={ord.payment_status} />
                      </div>
                    </td>

                    <td className="max-w-[160px] px-3.5 py-3 align-top text-zinc-600">
                      {ord.courier_name && (
                        <div className="font-medium text-zinc-800">{ord.courier_name}</div>
                      )}
                      {ord.tracking_number ? (
                        <div className="font-mono text-[11px] text-zinc-600">
                          {ord.tracking_number}
                        </div>
                      ) : !ord.courier_name ? (
                        <span className="text-zinc-400">—</span>
                      ) : null}
                    </td>

                    <td className="px-3.5 py-3 align-top">
                      {ord.order_status ? (
                        <div className="space-y-1">
                          <StatusBadge status={ord.order_status} />
                          {statusOverrides[ord.groupKey] && (
                            <div className="text-[10px] font-medium text-violet-700">
                              Assigned in review
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <span className="inline-flex rounded-full border border-violet-200 bg-violet-100 px-2 py-0.5 text-[11px] font-medium text-violet-800">
                            {ord.raw_status
                              ? `Review: "${ord.raw_status}"`
                              : "Status Blank"}
                          </span>
                          {ord.importState !== "duplicate" && ord.importState !== "invalid" && (
                            <select
                              aria-label={`Assign status for ${ord.order_number || ord.rowNumber}`}
                              value={statusOverrides[ord.groupKey] ?? ""}
                              onChange={(e) => {
                                const val = e.target.value;
                                setStatusOverrides((prev) => {
                                  const next = { ...prev };
                                  if (val) next[ord.groupKey] = val;
                                  else delete next[ord.groupKey];
                                  return next;
                                });
                              }}
                              className="block h-7 w-full rounded-lg border border-violet-300 bg-white px-2 text-[11px] font-medium text-zinc-900 focus:border-zinc-950 focus:outline-none"
                            >
                              <option value="">Select status...</option>
                              <option value="Confirmed">→ Confirmed</option>
                              <option value="Processing">→ Processing</option>
                              <option value="Delivered">→ Delivered</option>
                              <option value="Return">→ Return</option>
                            </select>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="px-3.5 py-3 align-top">
                      {ord.importState === "valid" && (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Ready
                        </span>
                      )}
                      {ord.importState === "needs_review" && (
                        <span className="inline-flex items-center gap-1 font-medium text-violet-800">
                          <HelpCircle className="h-3.5 w-3.5" />
                          Needs Status Review
                        </span>
                      )}
                      {ord.importState === "duplicate" && (
                        <span className="inline-flex items-center gap-1 font-medium text-amber-800">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Already in DB
                        </span>
                      )}
                      {ord.importState === "invalid" && (
                        <div className="text-rose-700">
                          {ord.errors.map((err, i) => (
                            <div key={i}>• {err}</div>
                          ))}
                        </div>
                      )}
                    </td>

                    <td className="px-3.5 py-3 align-top text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setEditPreviewTarget(ord)}
                          title="Edit preview row before import"
                          aria-label={`Edit preview row ${ord.order_number || ord.rowNumber}`}
                          className="rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRemovePreviewTarget(ord)}
                          title="Remove row from import preview"
                          aria-label={`Remove preview row ${ord.order_number || ord.rowNumber}`}
                          className="rounded-lg border border-zinc-200 bg-white p-1.5 text-rose-600 hover:border-rose-200 hover:bg-rose-50"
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

      <PreviewOrderEditModal
        previewOrder={editPreviewTarget}
        open={Boolean(editPreviewTarget)}
        onClose={() => setEditPreviewTarget(null)}
        onSave={handleSavePreviewRowEdit}
      />

      <ConfirmDialog
        open={Boolean(removePreviewTarget)}
        onClose={() => setRemovePreviewTarget(null)}
        onConfirm={() =>
          removePreviewTarget && handleRemovePreviewRow(removePreviewTarget)
        }
        title="Remove Row from Import Preview"
        message={
          removePreviewTarget
            ? `Remove ${removePreviewTarget.order_number || `Row #${removePreviewTarget.rowNumber}`} (${removePreviewTarget.customer_name || "Customer"}) from this upload batch? No database records are affected.`
            : ""
        }
        confirmLabel="Remove Row"
        destructive
      />
    </div>
  );
}
