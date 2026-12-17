import * as XLSX from "xlsx";
import {
  ORDER_STATUS_CONFIG,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_CONFIG,
} from "@/lib/constants";
import { formatColomboDateTime } from "@/lib/utils/date";
import type { CourierCompany, OrderRecord } from "@/types/database";

export interface CourierWorkbookOptions {
  dispatchDate: string;
  courierName: string;
  courier?: CourierCompany | null;
  orders: OrderRecord[];
}

function autoFitColumns(rows: Array<Array<string | number>>, minWidth = 12, maxWidth = 42) {
  const colWidths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, idx) => {
      const len = String(cell ?? "").length + 3;
      colWidths[idx] = Math.min(maxWidth, Math.max(colWidths[idx] ?? minWidth, len));
    });
  }
  return colWidths.map((wch) => ({ wch }));
}

function applySheetFormatting(
  ws: XLSX.WorkSheet,
  headerRowIndex0Based: number,
  totalCols: number,
  totalRows: number,
  allRows: Array<Array<string | number>>
) {
  ws["!cols"] = autoFitColumns(allRows);
  const lastCol = XLSX.utils.encode_col(totalCols - 1);
  const headerRow1Based = headerRowIndex0Based + 1;
  ws["!autofilter"] = {
    ref: `A${headerRow1Based}:${lastCol}${Math.max(headerRow1Based, totalRows)}`,
  };
  // SheetJS worksheet view freeze metadata
  (ws as Record<string, unknown>)["!freeze"] = {
    xSplit: 0,
    ySplit: headerRow1Based,
    topLeftCell: `A${headerRow1Based + 1}`,
    activePane: "bottomLeft",
    state: "frozen",
  };
  (ws as Record<string, unknown>)["!views"] = [
    {
      state: "frozen",
      ySplit: headerRow1Based,
      xSplit: 0,
      topLeftCell: `A${headerRow1Based + 1}`,
      activePane: "bottomLeft",
    },
  ];
}

export function buildCourierDispatchWorkbook(opts: CourierWorkbookOptions): {
  workbook: XLSX.WorkBook;
  fileName: string;
} {
  const { dispatchDate, courierName, courier, orders } = opts;
  const prefs = courier?.export_preferences ?? {};
  const includeNotes = Boolean(prefs.include_notes_column);
  const title = prefs.sheet_title || "YESMYN – COURIER DISPATCH MANIFEST";

  const headers = [
    "Order Number",
    "Customer Name",
    "Phone Number",
    "Full Address",
    "City",
    "District",
    "Product Code",
    "Size",
    "Quantity",
    "Payment Method",
    "Payment Status",
    "COD Amount",
    "Tracking Number",
    ...(includeNotes ? ["Notes"] : []),
  ];

  const totalCod = orders.reduce(
    (sum, o) => sum + Number(o.cod_collection_amount || 0),
    0
  );

  const metaRows: Array<Array<string | number>> = [
    [title],
    [`Dispatch Date: ${dispatchDate}`, `Courier: ${courierName}`],
    [
      `Total Order Count: ${orders.length}`,
      `Total COD Collection: LKR ${totalCod.toLocaleString("en-LK", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`,
    ],
    [`Generated (Asia/Colombo): ${formatColomboDateTime(new Date().toISOString())}`],
    [],
    headers,
  ];

  const dataRows: Array<Array<string | number>> = orders.map((o) => {
    const methodLabel = PAYMENT_METHOD_LABELS[o.payment_method]?.short ?? o.payment_method;
    const payStatusLabel = PAYMENT_STATUS_CONFIG[o.payment_status]?.label ?? o.payment_status;
    const sizeText =
      o.size === "Custom" && o.custom_size_details
        ? `Custom (${o.custom_size_details})`
        : o.size;
    const codVal =
      o.payment_method === "COD" && Number(o.cod_collection_amount) > 0
        ? Number(o.cod_collection_amount)
        : 0;

    const baseRow: Array<string | number> = [
      o.order_number,
      o.customer_name,
      o.customer_phone,
      o.delivery_address,
      o.city,
      o.district,
      o.product_code,
      sizeText,
      o.quantity,
      methodLabel,
      payStatusLabel,
      codVal,
      o.tracking_number ?? "",
    ];
    if (includeNotes) {
      baseRow.push(o.notes ?? "");
    }
    return baseRow;
  });

  const allRows = [...metaRows, ...dataRows];
  const ws = XLSX.utils.aoa_to_sheet(allRows);
  applySheetFormatting(ws, 5, headers.length, allRows.length, allRows);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Courier Dispatch");

  const fileName = `YESMYN_Courier_${dispatchDate}.xlsx`;
  return { workbook: wb, fileName };
}

export function buildDailyDispatchSummaryWorkbook(opts: {
  dispatchDate: string;
  orders: OrderRecord[];
}): { workbook: XLSX.WorkBook; fileName: string } {
  const { dispatchDate, orders } = opts;
  const byCourier = new Map<
    string,
    { courier: string; total: number; ready: number; dispatched: number; codTotal: number; valueTotal: number }
  >();

  for (const o of orders) {
    const name = o.courier_name || "Unassigned Courier";
    const cur = byCourier.get(name) ?? {
      courier: name,
      total: 0,
      ready: 0,
      dispatched: 0,
      codTotal: 0,
      valueTotal: 0,
    };
    cur.total += 1;
    if (o.order_status === "READY_TO_DISPATCH") cur.ready += 1;
    if (o.order_status === "DISPATCHED") cur.dispatched += 1;
    cur.codTotal += Number(o.cod_collection_amount || 0);
    cur.valueTotal += Number(o.grand_total || 0);
    byCourier.set(name, cur);
  }

  const headers = [
    "Courier Provider",
    "Total Orders",
    "Ready to Dispatch",
    "Dispatched",
    "Total COD Collection (LKR)",
    "Total Order Value (LKR)",
  ];

  const summaryRows: Array<Array<string | number>> = Array.from(byCourier.values()).map(
    (r) => [r.courier, r.total, r.ready, r.dispatched, r.codTotal, r.valueTotal]
  );

  const metaRows: Array<Array<string | number>> = [
    ["YESMYN – DAILY DISPATCH SUMMARY REPORT"],
    [`Dispatch Date: ${dispatchDate}`, `Total Orders: ${orders.length}`],
    [],
    headers,
  ];
  const allRows = [...metaRows, ...summaryRows];
  const ws = XLSX.utils.aoa_to_sheet(allRows);
  applySheetFormatting(ws, 3, headers.length, allRows.length, allRows);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Dispatch Summary");

  return {
    workbook: wb,
    fileName: `YESMYN_Dispatch_Summary_${dispatchDate}.xlsx`,
  };
}

export function buildOrdersReportWorkbook(opts: {
  title: string;
  subtitle: string;
  fileName: string;
  orders: Array<
    OrderRecord & {
      return_reason?: string | null;
      return_date?: string | null;
      return_notes?: string | null;
    }
  >;
  includeReturnColumns?: boolean;
}): { workbook: XLSX.WorkBook; fileName: string } {
  const { title, subtitle, fileName, orders, includeReturnColumns = false } = opts;
  const headers = [
    "Order Number",
    "Order Date",
    "Expected Dispatch",
    "Source",
    "Customer Name",
    "Phone",
    "Address",
    "City",
    "District",
    "Product Code",
    "Size",
    "Qty",
    "Grand Total (LKR)",
    "Paid (LKR)",
    "Balance (LKR)",
    "COD Amount (LKR)",
    "Payment Method",
    "Payment Status",
    "Order Status",
    "Courier",
    "Tracking Number",
    ...(includeReturnColumns ? ["Return Date", "Return Reason", "Return Notes"] : []),
  ];

  const metaRows: Array<Array<string | number>> = [
    [title],
    [subtitle, `Total Records: ${orders.length}`],
    [],
    headers,
  ];

  const dataRows = orders.map((o) => {
    const base: Array<string | number> = [
      o.order_number,
      o.order_date,
      o.expected_dispatch_date,
      o.order_source.toUpperCase(),
      o.customer_name,
      o.customer_phone,
      o.delivery_address,
      o.city,
      o.district,
      o.product_code,
      o.size,
      o.quantity,
      Number(o.grand_total || 0),
      Number(o.amount_paid || 0),
      Number(o.outstanding_balance || 0),
      Number(o.cod_collection_amount || 0),
      PAYMENT_METHOD_LABELS[o.payment_method]?.short ?? o.payment_method,
      PAYMENT_STATUS_CONFIG[o.payment_status]?.label ?? o.payment_status,
      ORDER_STATUS_CONFIG[o.order_status]?.label ?? o.order_status,
      o.courier_name ?? "",
      o.tracking_number ?? "",
    ];
    if (includeReturnColumns) {
      base.push(o.return_date ?? "", o.return_reason ?? "", o.return_notes ?? "");
    }
    return base;
  });

  const allRows = [...metaRows, ...dataRows];
  const ws = XLSX.utils.aoa_to_sheet(allRows);
  applySheetFormatting(ws, 3, headers.length, allRows.length, allRows);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Orders");

  return { workbook: wb, fileName };
}

export function buildGenericTableWorkbook(opts: {
  title: string;
  subtitle: string;
  sheetName: string;
  fileName: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}): { workbook: XLSX.WorkBook; fileName: string } {
  const { title, subtitle, sheetName, fileName, headers, rows } = opts;
  const metaRows: Array<Array<string | number>> = [
    [title],
    [subtitle, `Total Rows: ${rows.length}`],
    [],
    headers,
  ];
  const allRows = [...metaRows, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(allRows);
  applySheetFormatting(ws, 3, headers.length, allRows.length, allRows);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  return { workbook: wb, fileName };
}

/**
 * Serializes a SheetJS workbook to .xlsx bytes and injects OpenXML frozen-pane
 * XML into sheet1.xml when `!freeze` is configured (since SheetJS CE omits pane XML).
 */
export function serializeWorkbookWithFreeze(wb: XLSX.WorkBook): Uint8Array {
  const rawBytes = XLSX.write(wb, {
    type: "array",
    bookType: "xlsx",
  }) as ArrayBuffer | Uint8Array;

  const firstSheetName = wb.SheetNames[0];
  const firstSheet = firstSheetName
    ? (wb.Sheets[firstSheetName] as Record<string, unknown> | undefined)
    : undefined;
  const freeze = firstSheet?.["!freeze"] as
    | { ySplit?: number; topLeftCell?: string }
    | undefined;

  if (!freeze?.ySplit) {
    return rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  }

  try {
    const cfb = XLSX.CFB.read(new Uint8Array(rawBytes), { type: "array" });
    const entry = XLSX.CFB.find(cfb, "/xl/worksheets/sheet1.xml");
    if (entry && entry.content) {
      const decoder = new TextDecoder("utf-8");
      const encoder = new TextEncoder();
      const xml = decoder.decode(new Uint8Array(entry.content));
      const ySplit = freeze.ySplit;
      const topLeft = freeze.topLeftCell || `A${ySplit + 1}`;
      const paneXml = `<sheetView workbookViewId="0"><pane ySplit="${ySplit}" topLeftCell="${topLeft}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="${topLeft}" sqref="${topLeft}"/></sheetView>`;
      const updatedXml = xml.replace(
        /<sheetView\b[^>]*workbookViewId="0"[^>]*\/>/,
        paneXml
      );
      entry.content = Array.from(encoder.encode(updatedXml));
      entry.size = entry.content.length;
      const out = XLSX.CFB.write(cfb, { type: "array", fileType: "zip" });
      return out instanceof Uint8Array ? out : new Uint8Array(out);
    }
  } catch {
    // Fallback cleanly to standard SheetJS output
  }

  return rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
}

export function downloadWorkbook(wb: XLSX.WorkBook, fileName: string) {
  const bytes = serializeWorkbookWithFreeze(wb);
  const blob = new Blob([bytes as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
