import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { connectToDatabase, prisma } from "@/lib/db/prisma";
import { bulkCreateOrdersBatch, type BulkImportOrderEntry } from "@/lib/db/services";
import { requireApiStaff } from "@/lib/auth/session";
import { canCreateOrders } from "@/lib/auth/permissions";
import { calculateOrderFinancials } from "@/lib/utils/financials";
import { isValidSriLankanPhone, normalizeSriLankanPhone } from "@/lib/utils/phone";
import {
  classifyExcelOrderStatus,
  deriveProductCode,
  parseOrderExcelBuffer,
  type ParsedImportOrderGroup,
} from "@/lib/excel/order-import";
import type { OrderItemRecord, OrderStatus } from "@/types/database";

export interface PreviewOrderWithDbStatus extends ParsedImportOrderGroup {
  duplicateInDb: boolean;
  duplicateInBatch?: boolean;
  importState: "valid" | "needs_review" | "duplicate" | "invalid";
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

async function normalizeAndEnrichPreviewOrders(
  orders: ParsedImportOrderGroup[]
): Promise<PreviewOrderWithDbStatus[]> {
  const candidateNumbers = Array.from(
    new Set(orders.map((o) => String(o.order_number ?? "").trim()).filter(Boolean))
  );

  const existingUpperSet = new Set<string>();
  for (let i = 0; i < candidateNumbers.length; i += 200) {
    const chunk = candidateNumbers.slice(i, i + 200);
    const existingDocs = await prisma.order.findMany({
      where: {
        OR: chunk.map((num) => ({
          order_number: { equals: num, mode: "insensitive" },
        })),
      },
      select: { order_number: true },
    });
    for (const d of existingDocs) {
      existingUpperSet.add(String(d.order_number).trim().toUpperCase());
    }
  }

  const seenBatchNumbers = new Set<string>();

  return orders.map((order) => {
    const order_number = String(order.order_number ?? "").trim();
    const customer_name = String(order.customer_name ?? "").trim();
    const customer_phone = normalizeSriLankanPhone(String(order.customer_phone ?? "").trim());
    const delivery_address = String(order.delivery_address ?? "").trim();
    const city = String(order.city ?? "").trim() || String(order.district ?? "").trim() || "Colombo";
    const district = String(order.district ?? "").trim() || "Colombo";

    const normalizedItems = (order.items ?? []).map((item, idx) => {
      const qty = Math.max(1, Math.round(Number(item.quantity || 1)));
      const unit = Math.max(0, roundMoney(Number(item.unit_price || 0)));
      const pName = String(item.product_name ?? item.product_code ?? "").trim();
      const pCode = deriveProductCode(String(item.product_code ?? ""), pName);
      const lineTotal =
        unit > 0
          ? roundMoney(unit * qty)
          : Math.max(0, roundMoney(Number(item.line_total || 0)));

      return {
        ...item,
        rowNumber: item.rowNumber ?? order.rowNumber + idx,
        product_name: pName,
        product_code: pCode || "YESMYN",
        colour: String(item.colour ?? "").trim(),
        custom_size_details: String(item.custom_size_details ?? "").trim(),
        quantity: qty,
        unit_price: unit,
        line_total: lineTotal,
        row_order_amount: Math.max(0, roundMoney(Number(item.row_order_amount ?? lineTotal))),
      };
    });

    const totalQty = normalizedItems.reduce((sum, it) => sum + it.quantity, 0);
    const itemsSum = roundMoney(
      normalizedItems.reduce((sum, it) => sum + it.line_total, 0)
    );
    const discount = Math.max(0, roundMoney(Number(order.discount ?? 0)));
    const delivery_fee = Math.max(0, roundMoney(Number(order.delivery_fee ?? 0)));
    const desiredGrandTotal =
      order.grand_total !== undefined && order.grand_total >= 0
        ? roundMoney(Number(order.grand_total))
        : itemsSum;
    const product_subtotal = Math.max(
      0,
      roundMoney(desiredGrandTotal + discount - delivery_fee)
    );
    const amount_paid =
      order.payment_status === "PAID"
        ? Math.max(0, roundMoney(product_subtotal - discount + delivery_fee))
        : Math.max(0, roundMoney(Number(order.amount_paid ?? 0)));

    const financials = calculateOrderFinancials({
      productSubtotal: product_subtotal,
      discount,
      deliveryFee: delivery_fee,
      amountPaid: amount_paid,
      paymentMethod: order.payment_method ?? "COD",
      paymentStatus: order.payment_status ?? "UNPAID",
    });

    const raw_status = String(order.raw_status ?? "").trim();
    const classified = order.order_status
      ? classifyExcelOrderStatus(order.order_status)
      : classifyExcelOrderStatus(raw_status);
    const needsStatusReview = classified.status === null;

    const errors: string[] = [];
    const warnings: string[] = [];

    if (customer_name.length < 2) {
      errors.push("Customer Name is required");
    }
    if (!customer_phone || !isValidSriLankanPhone(customer_phone)) {
      errors.push("Valid Sri Lankan Contact Number is required");
    }
    if (delivery_address.length < 3) {
      errors.push("Address is required");
    }
    if (normalizedItems.length === 0) {
      errors.push("At least one product item is required");
    } else if (normalizedItems.some((i) => !i.product_name && !i.product_code)) {
      errors.push("Product Name is required on every item row");
    }
    if (needsStatusReview) {
      warnings.push(
        raw_status
          ? `Unknown status "${raw_status}" requires status review`
          : "Status cell is blank — select a status before importing"
      );
    }

    let duplicateInBatch = false;
    if (order_number) {
      const upper = order_number.toUpperCase();
      if (seenBatchNumbers.has(upper)) {
        duplicateInBatch = true;
      } else {
        seenBatchNumbers.add(upper);
      }
    }

    const duplicateInDb = Boolean(
      order_number && existingUpperSet.has(order_number.toUpperCase())
    );
    const isInvalid = errors.length > 0;
    const importState: PreviewOrderWithDbStatus["importState"] =
      duplicateInDb || duplicateInBatch
        ? "duplicate"
        : isInvalid
          ? "invalid"
          : needsStatusReview
            ? "needs_review"
            : "valid";

    const distinctProductNames = Array.from(
      new Set(normalizedItems.map((i) => i.product_name).filter(Boolean))
    );
    const distinctColours = Array.from(
      new Set(normalizedItems.map((i) => i.colour).filter(Boolean))
    );

    return {
      ...order,
      order_number,
      customer_name,
      customer_phone,
      delivery_address,
      city,
      district,
      product_code: normalizedItems[0]?.product_code || order.product_code || "YESMYN",
      product_name: distinctProductNames.join(", ") || order.product_name,
      size: normalizedItems[0]?.size || order.size || "M",
      custom_size_details:
        normalizedItems[0]?.custom_size_details || order.custom_size_details || "",
      colour: distinctColours.join(", "),
      quantity: Math.max(1, totalQty),
      items: normalizedItems,
      product_subtotal: financials.productSubtotal,
      discount: financials.discount,
      delivery_fee: financials.deliveryFee,
      grand_total: financials.grandTotal,
      amount_paid: financials.amountPaid,
      cod_collection_amount: financials.codCollectionAmount,
      raw_status,
      order_status: classified.status,
      status_section: classified.section,
      needsStatusReview,
      errors,
      warnings,
      duplicateInDb,
      duplicateInBatch,
      importState,
    };
  });
}

function buildPreviewSummaryPayload(
  meta: {
    fileName: string;
    sheetName: string;
    headerRowNumber: number;
    detectedColumns: Record<string, string>;
  },
  previewOrders: PreviewOrderWithDbStatus[]
) {
  const validOrders = previewOrders.filter((o) => o.importState === "valid");
  const needsReviewOrders = previewOrders.filter((o) => o.importState === "needs_review");
  const duplicateOrders = previewOrders.filter((o) => o.importState === "duplicate");
  const invalidOrders = previewOrders.filter((o) => o.importState === "invalid");
  const totalProductRows = previewOrders.reduce(
    (sum, o) => sum + (o.items?.length ?? 1),
    0
  );

  return {
    ...meta,
    totalOrders: previewOrders.length,
    totalProductRows,
    validCount: validOrders.length,
    needsReviewCount: needsReviewOrders.length,
    duplicateCount: duplicateOrders.length,
    invalidCount: invalidOrders.length,
    confirmedCount: validOrders.filter((o) => o.status_section === "Confirmed").length,
    processingCount: validOrders.filter((o) => o.status_section === "Processing").length,
    deliveredCount: validOrders.filter((o) => o.status_section === "Delivered").length,
    returnCount: validOrders.filter((o) => o.status_section === "Return").length,
    orders: previewOrders,
  };
}

export async function POST(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canCreateOrders(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: your role cannot import orders." },
      { status: 403 }
    );
  }

  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json(
      { error: "Expected multipart/form-data request." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  const mode = String(formData.get("mode") ?? "preview"); // "preview" | "revalidate" | "commit"
  const rawOverrides = formData.get("statusOverrides");
  const rawOrdersPayload = formData.get("ordersPayload");

  let statusOverrides: Record<string, string> = {};
  if (typeof rawOverrides === "string" && rawOverrides.trim()) {
    try {
      const parsed = JSON.parse(rawOverrides);
      if (parsed && typeof parsed === "object") {
        statusOverrides = parsed as Record<string, string>;
      }
    } catch {
      return NextResponse.json(
        { error: "Invalid statusOverrides payload." },
        { status: 400 }
      );
    }
  }

  let parsedPayloadOrders: ParsedImportOrderGroup[] | null = null;
  if (typeof rawOrdersPayload === "string" && rawOrdersPayload.trim()) {
    try {
      const decoded = JSON.parse(rawOrdersPayload);
      if (!Array.isArray(decoded)) {
        return NextResponse.json(
          { error: "ordersPayload must be an array." },
          { status: 400 }
        );
      }
      parsedPayloadOrders = decoded as ParsedImportOrderGroup[];
    } catch {
      return NextResponse.json(
        { error: "Invalid ordersPayload JSON." },
        { status: 400 }
      );
    }
  }

  await connectToDatabase();

  // Stage A helper: revalidate edited/filtered preview rows live against PostgreSQL
  if (mode === "revalidate") {
    if (!parsedPayloadOrders) {
      return NextResponse.json(
        { error: "ordersPayload is required for revalidation." },
        { status: 400 }
      );
    }
    const enriched = await normalizeAndEnrichPreviewOrders(parsedPayloadOrders);
    return NextResponse.json(
      buildPreviewSummaryPayload(
        {
          fileName: String(formData.get("fileName") ?? "Edited Preview"),
          sheetName: String(formData.get("sheetName") ?? "Orders"),
          headerRowNumber: Number(formData.get("headerRowNumber") ?? 1),
          detectedColumns: {},
        },
        enriched
      )
    );
  }

  // Parse from uploaded Excel file when ordersPayload was not sent directly
  let parsedMeta = {
    fileName: file instanceof File ? file.name : String(formData.get("fileName") ?? "Excel Import"),
    sheetName: String(formData.get("sheetName") ?? "Orders"),
    headerRowNumber: Number(formData.get("headerRowNumber") ?? 1),
    detectedColumns: {} as Record<string, string>,
  };
  let baseOrders: ParsedImportOrderGroup[];

  if (parsedPayloadOrders) {
    baseOrders = parsedPayloadOrders;
  } else {
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Please select an Excel file (.xlsx or .xls)." },
        { status: 400 }
      );
    }
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith(".xlsx") && !lowerName.endsWith(".xls")) {
      return NextResponse.json(
        { error: "Unsupported file format. Only .xlsx and .xls Excel files are accepted." },
        { status: 400 }
      );
    }
    const arrayBuffer = await file.arrayBuffer();
    let parsedWorkbook;
    try {
      parsedWorkbook = parseOrderExcelBuffer(arrayBuffer);
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to parse Excel workbook." },
        { status: 422 }
      );
    }
    parsedMeta = {
      fileName: file.name,
      sheetName: parsedWorkbook.sheetName,
      headerRowNumber: parsedWorkbook.headerRowNumber,
      detectedColumns: parsedWorkbook.detectedColumns as Record<string, string>,
    };
    baseOrders = parsedWorkbook.orders;
  }

  const previewOrders = await normalizeAndEnrichPreviewOrders(baseOrders);

  if (mode === "preview") {
    return NextResponse.json(buildPreviewSummaryPayload(parsedMeta, previewOrders));
  }

  // Commit mode: import all valid / reviewed non-duplicate rows cleanly into PostgreSQL
  const validOrders = previewOrders.filter((o) => o.importState === "valid");
  const needsReviewOrders = previewOrders.filter((o) => o.importState === "needs_review");
  const duplicateOrders = previewOrders.filter((o) => o.importState === "duplicate");
  const invalidOrders = previewOrders.filter((o) => o.importState === "invalid");

  let importedCount = 0;
  let duplicateCount = duplicateOrders.length;
  let failedCount = invalidOrders.length;
  let reviewRequiredCount = 0;

  const statusBreakdown: Record<string, number> = {
    CONFIRMED: 0,
    PROCESSING: 0,
    DELIVERED: 0,
    RETURNED: 0,
    OTHER: 0,
  };

  const results: Array<{
    rowNumber: number;
    order_number: string;
    customer_name: string;
    itemCount: number;
    order_status: OrderStatus | null;
    outcome: "imported" | "duplicate" | "needs_review" | "failed";
    message: string;
  }> = [];

  for (const ord of duplicateOrders) {
    results.push({
      rowNumber: ord.rowNumber,
      order_number: ord.order_number || "—",
      customer_name: ord.customer_name || "—",
      itemCount: ord.items.length,
      order_status: ord.order_status,
      outcome: "duplicate",
      message: ord.duplicateInBatch
        ? `Duplicate Order ID ${ord.order_number} within import batch`
        : `Order ${ord.order_number} already exists in database`,
    });
  }

  for (const ord of invalidOrders) {
    results.push({
      rowNumber: ord.rowNumber,
      order_number: ord.order_number || "—",
      customer_name: ord.customer_name || "—",
      itemCount: ord.items.length,
      order_status: ord.order_status,
      outcome: "failed",
      message: ord.errors.join("; "),
    });
  }

  const candidateOrdersToImport = [...validOrders, ...needsReviewOrders];
  const batchEntries: BulkImportOrderEntry[] = [];

  for (const ord of candidateOrdersToImport) {
    let resolvedStatus: OrderStatus | null = ord.order_status;
    const overrideVal = statusOverrides[ord.groupKey] ?? statusOverrides[ord.order_number];
    if (overrideVal) {
      const classifiedOverride = classifyExcelOrderStatus(overrideVal);
      if (classifiedOverride.status) {
        resolvedStatus = classifiedOverride.status;
      }
    }

    if (!resolvedStatus) {
      reviewRequiredCount += 1;
      results.push({
        rowNumber: ord.rowNumber,
        order_number: ord.order_number || "—",
        customer_name: ord.customer_name,
        itemCount: ord.items.length,
        order_status: null,
        outcome: "needs_review",
        message: "Requires status review before import (Status was empty or unknown)",
      });
      continue;
    }

    const orderItems: OrderItemRecord[] = ord.items.map((item) => ({
      id: crypto.randomUUID(),
      product_code: item.product_code,
      product_name: item.product_name,
      size: item.size,
      size_label: item.custom_size_details || item.size,
      colour: item.colour || null,
      quantity: item.quantity,
      unit_price: item.unit_price,
      line_total: item.line_total,
    }));

    batchEntries.push({
      rowNumber: ord.rowNumber,
      order_number: ord.order_number || null,
      order_source: ord.order_source,
      customer_name: ord.customer_name,
      customer_phone: ord.customer_phone,
      delivery_address: ord.delivery_address,
      city: ord.city,
      district: ord.district,
      product_code: ord.product_code,
      product_name: ord.product_name || null,
      size: ord.size,
      custom_size_details: ord.custom_size_details || null,
      colour: ord.colour || null,
      quantity: ord.quantity,
      items: orderItems,
      product_subtotal: ord.product_subtotal,
      discount: ord.discount,
      delivery_fee: ord.delivery_fee,
      amount_paid: ord.amount_paid,
      payment_method: ord.payment_method,
      payment_status: ord.payment_status,
      payment_reference: ord.payment_reference || null,
      order_date: ord.order_date,
      expected_dispatch_date: ord.expected_dispatch_date,
      courier_name: ord.courier_name || null,
      tracking_number: ord.tracking_number || null,
      initial_status: resolvedStatus,
      return_reason: ord.return_reason || null,
      return_date: ord.return_date || null,
      notes: ord.notes || null,
    });
  }

  let stockSummary = { allocatedUnits: 0, shortageUnits: 0, releasedUnits: 0 };

  if (batchEntries.length > 0) {
    const batchRes = await bulkCreateOrdersBatch({
      orders: batchEntries,
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
    });
    importedCount += batchRes.importedCount;
    duplicateCount += batchRes.duplicateCount;
    failedCount += batchRes.failedCount;
    stockSummary = batchRes.stockSummary;
    for (const [k, v] of Object.entries(batchRes.statusBreakdown)) {
      statusBreakdown[k] = (statusBreakdown[k] ?? 0) + v;
    }
    results.push(...batchRes.results);
  }

  const totalProductRows = previewOrders.reduce(
    (sum, o) => sum + (o.items?.length ?? 1),
    0
  );

  return NextResponse.json({
    fileName: parsedMeta.fileName,
    totalOrders: previewOrders.length,
    totalProductRows,
    importedCount,
    duplicateCount,
    reviewRequiredCount,
    failedCount,
    statusBreakdown,
    stockSummary,
    results,
  });
}
