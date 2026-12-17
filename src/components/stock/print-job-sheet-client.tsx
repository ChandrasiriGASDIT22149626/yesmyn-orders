"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { JobSheetDocument } from "@/components/stock/job-sheet-document";
import { downloadJobSheetPdf } from "@/lib/pdf/job-sheet-pdf";
import type { JobSheetRecord } from "@/types/database";

export function PrintJobSheetClient({
  jobSheet,
}: {
  jobSheet: JobSheetRecord;
}) {
  return (
    <div className="min-h-screen bg-zinc-100 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[210mm] items-center justify-between gap-3 px-4 print:hidden">
        <Link
          href="/stock/job-sheets"
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Job Sheets</span>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => downloadJobSheetPdf(jobSheet)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download PDF</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print A4</span>
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-[210mm] bg-white shadow-sm print:max-w-none print:shadow-none">
        <JobSheetDocument jobSheet={jobSheet} />
      </div>
    </div>
  );
}
