"use client";

import React, { useState } from "react";
import { FileSpreadsheet, PlusCircle } from "lucide-react";
import { OrderForm } from "@/components/orders/order-form";
import { ExcelUploadClient } from "@/components/orders/excel-upload-client";
import type { CourierCompany } from "@/types/database";

export function AddOrderWorkspace({
  couriers,
  defaultDeliveryFee,
  initialMode = "manual",
}: {
  couriers: CourierCompany[];
  defaultDeliveryFee: number;
  initialMode?: "manual" | "excel";
}) {
  const [mode, setMode] = useState<"manual" | "excel">(initialMode);

  return (
    <div className="space-y-6">
      <div className="inline-flex rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-sm">
        <button
          type="button"
          onClick={() => setMode("manual")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-medium transition ${
            mode === "manual"
              ? "bg-zinc-950 text-white shadow-sm"
              : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950"
          }`}
        >
          <PlusCircle className="h-4 w-4" />
          <span>Manual Single Order</span>
        </button>

        <button
          type="button"
          onClick={() => setMode("excel")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-medium transition ${
            mode === "excel"
              ? "bg-zinc-950 text-white shadow-sm"
              : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950"
          }`}
        >
          <FileSpreadsheet className="h-4 w-4" />
          <span>Upload Excel Orders (.xlsx / .xls)</span>
        </button>
      </div>

      {mode === "manual" ? (
        <OrderForm
          mode="create"
          couriers={couriers}
          defaultDeliveryFee={defaultDeliveryFee}
          onSuccess={undefined}
        />
      ) : (
        <ExcelUploadClient />
      )}
    </div>
  );
}
