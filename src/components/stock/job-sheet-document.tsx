"use client";

import React from "react";
import { groupJobSheetItemsByProduct } from "@/lib/utils/stock";
import type { JobSheetRecord } from "@/types/database";

export function JobSheetDocument({
  jobSheet,
  className = "",
}: {
  jobSheet: JobSheetRecord;
  className?: string;
}) {
  const sections = groupJobSheetItemsByProduct(jobSheet.items ?? []);

  return (
    <div
      className={`mx-auto w-full max-w-[210mm] bg-white px-[14mm] py-[14mm] text-black print:max-w-none print:p-0 ${className}`}
    >
      {/* Top Heading */}
      <div className="mb-7 text-center">
        <div className="text-2xl font-bold tracking-wide text-black">YESMYN</div>
        <div className="mt-1.5 text-sm font-bold tracking-wide text-black">
          JOB SHEET | NO. {jobSheet.job_sheet_number}
        </div>
      </div>

      {/* Product Sections */}
      <div className="space-y-6">
        {sections.map((sec) => (
          <div key={sec.sectionKey} className="break-inside-avoid">
            <div className="mb-1.5 text-xs font-bold tracking-wide text-black uppercase">
              {sec.product_name} | STYLE: {sec.style_code}
            </div>

            <table className="w-full border-collapse border border-black text-xs text-black">
              <thead>
                <tr>
                  <th className="w-[26%] border border-black px-3 py-2 text-center font-bold">
                    SIZE
                  </th>
                  <th className="w-[48%] border border-black px-3 py-2 text-center font-bold">
                    COLOR
                  </th>
                  <th className="w-[26%] border border-black px-3 py-2 text-center font-bold">
                    QTY
                  </th>
                </tr>
              </thead>
              <tbody>
                {sec.rows.map((row) => (
                  <tr key={row.id}>
                    <td className="border border-black px-3 py-2 text-center">
                      {row.size}
                    </td>
                    <td className="border border-black px-3 py-2 text-center">
                      {row.colour}
                    </td>
                    <td className="border border-black px-3 py-2 text-center">
                      {row.quantity}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-1 text-[11px] font-medium text-black uppercase">
              {sec.product_name} TOTAL: {sec.total_qty} PCS
            </div>
          </div>
        ))}
      </div>

      {/* Total Production & Signatures */}
      <div className="mt-7 break-inside-avoid">
        <div className="grid grid-cols-2 items-center border border-black px-6 py-3 text-sm font-bold text-black">
          <div className="text-center tracking-wide">TOTAL PRODUCTION</div>
          <div className="text-center">{jobSheet.total_quantity} PCS</div>
        </div>

        <div className="mt-9 grid grid-cols-2 gap-x-10 gap-y-6 px-1 text-[11px] text-black">
          <div className="flex items-end gap-1.5">
            <span className="whitespace-nowrap">PREPARED BY:</span>
            <span className="min-w-[130px] flex-1 border-b border-black pb-0.5 text-center font-medium">
              {jobSheet.prepared_by || ""}
            </span>
          </div>
          <div className="flex items-end gap-1.5">
            <span className="whitespace-nowrap">DATE:</span>
            <span className="min-w-[130px] flex-1 border-b border-black pb-0.5 text-center font-medium">
              {jobSheet.generated_date || ""}
            </span>
          </div>
          <div className="flex items-end gap-1.5">
            <span className="whitespace-nowrap">CHECKED BY:</span>
            <span className="min-w-[130px] flex-1 border-b border-black pb-0.5 text-center font-medium">
              {jobSheet.checked_by || ""}
            </span>
          </div>
          <div className="flex items-end gap-1.5">
            <span className="whitespace-nowrap">APPROVED BY:</span>
            <span className="min-w-[130px] flex-1 border-b border-black pb-0.5 text-center font-medium">
              {jobSheet.approved_by || ""}
            </span>
          </div>
        </div>

        <div className="mt-8 text-[11px] font-medium text-black">YESMYN</div>
      </div>
    </div>
  );
}
