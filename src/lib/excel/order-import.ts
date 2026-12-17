import * as XLSX from "xlsx";
import { ORDER_SIZES, SRI_LANKAN_DISTRICTS } from "@/lib/constants";
import { getColomboDateString } from "@/lib/utils/date";
import { calculateOrderFinancials } from "@/lib/utils/financials";
import { isValidSriLankanPhone, normalizeSriLankanPhone } from "@/lib/utils/phone";
import type {
  OrderSize,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from "@/types/database";

export type ImportCanonicalField =
  | "order_number"
  | "order_date"
  | "expected_dispatch_date"
  | "order_source"
  | "customer_name"
  | "customer_phone"
  | "delivery_address"
  | "city"
  | "district"
  | "product_code"
  | "product_name"
  | "size"
  | "colour"
  | "custom_size_details"
  | "quantity"
  | "unit_price"
  | "product_subtotal"
  | "discount"
  | "delivery_fee"
  | "grand_total"
  | "amount_paid"
  | "cod_amount"
  | "payment_method"
  | "payment_status"
  | "payment_reference"
  | "courier_tracking"
  | "courier_name"
  | "tracking_number"
  | "order_status"
  | "return_reason"
  | "return_date"
  | "notes";

const HEADER_ALIASES: Record<ImportCanonicalField, string[]> = {
  order_date: ["order date", "date", "created date", "order_date", "ordered date"],
  order_number: [
    "order id",
    "order number",
    "order no",
    "order #",
    "order_number",
    "orderno",
    "orderid",
    "invoice number",
    "invoice no",
    "invoice #",
    "invoice_number",
    "invoiceno",
    "invoice",
    "ref no",
  ],
  expected_dispatch_date: [
    "expected dispatch",
    "expected dispatch date",
    "dispatch date",
    "expected_dispatch_date",
    "ship date",
  ],
  order_source: ["source", "order source", "channel", "order_source", "platform"],
  customer_name: [
    "customer name",
    "customer",
    "full name",
    "name",
    "client name",
    "recipient",
    "recipient name",
    "buyer",
    "customer_name",
  ],
  customer_phone: [
    "contact number",
    "contact no",
    "phone number",
    "phone",
    "mobile",
    "mobile number",
    "contact",
    "tel",
    "telephone",
    "customer phone",
    "customer_phone",
    "phone no",
  ],
  delivery_address: [
    "address",
    "full address",
    "delivery address",
    "street address",
    "shipping address",
    "delivery_address",
    "address line",
  ],
  city: ["city", "town", "suburb", "area"],
  district: ["district", "province", "region"],
  product_code: [
    "product code",
    "dress code",
    "item code",
    "sku",
    "code",
    "product_code",
  ],
  product_name: [
    "product name",
    "product",
    "item name",
    "dress name",
    "item",
    "description",
    "product description",
    "product_name",
  ],
  size: ["size", "dress size", "garment size"],
  colour: ["colour", "color", "shade", "variant", "product colour", "product color"],
  custom_size_details: ["custom size", "custom size details", "measurements", "size notes"],
  quantity: ["quantity", "qty", "units", "pcs", "count"],
  unit_price: ["unit price", "unit price lkr", "price per unit", "rate", "selling price"],
  product_subtotal: ["product subtotal", "subtotal", "item total", "unit total"],
  discount: ["discount", "disc"],
  delivery_fee: ["delivery fee", "shipping fee", "delivery", "courier charge", "shipping"],
  grand_total: [
    "order amount",
    "order amount lkr",
    "grand total",
    "grand total lkr",
    "total",
    "total amount",
    "order total",
    "amount",
  ],
  amount_paid: ["amount paid", "paid amount", "advance", "paid lkr"],
  cod_amount: ["cod amount", "cod amount lkr", "cod", "cod collection", "cod to collect"],
  payment_method: ["payment method", "pay method", "method", "payment_method", "payment type"],
  payment_status: ["payment status", "pay status", "payment_status", "payment"],
  payment_reference: ["payment reference", "payment ref", "slip no", "receipt no"],
  courier_tracking: [
    "courier tracking no",
    "courier tracking number",
    "courier / tracking no",
    "courier / tracking",
    "courier tracking",
    "courier and tracking",
    "courier & tracking",
  ],
  courier_name: ["courier", "courier provider", "courier company", "courier name", "courier_name"],
  tracking_number: [
    "tracking number",
    "tracking no",
    "waybill",
    "tracking",
    "tracking_number",
  ],
  order_status: [
    "status",
    "order status",
    "delivery status",
    "order_status",
    "current status",
    "state",
  ],
  return_reason: ["return reason", "reason", "return_reason"],
  return_date: ["return date", "return_date"],
  notes: ["notes", "note", "remarks", "remark", "comments", "comment", "return notes"],
};

export interface ParsedImportProductRow {
  rowNumber: number;
  product_name: string;
  product_code: string;
  size: OrderSize;
  custom_size_details: string;
  colour: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  row_order_amount: number;
}

export interface ParsedImportOrderGroup {
  groupKey: string;
  rowNumber: number;
  rowNumbers: number[];
  order_number: string;
  order_date: string;
  expected_dispatch_date: string;
  order_source: OrderSource;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  city: string;
  district: string;
  /** Primary display code (first item) */
  product_code: string;
  /** Primary display name / summary across items */
  product_name: string;
  size: OrderSize;
  custom_size_details: string;
  colour: string;
  quantity: number;
  items: ParsedImportProductRow[];
  product_subtotal: number;
  discount: number;
  delivery_fee: number;
  grand_total: number;
  amount_paid: number;
  cod_collection_amount: number;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  payment_reference: string;
  courier_name: string;
  tracking_number: string;
  courier_tracking_raw: string;
  raw_status: string;
  order_status: OrderStatus | null;
  status_section: "Confirmed" | "Processing" | "Delivered" | "Return" | "Other" | "Needs Review";
  needsStatusReview: boolean;
  return_reason: string;
  return_date: string;
  notes: string;
  errors: string[];
  warnings: string[];
}

export interface ParsedExcelWorkbookResult {
  sheetName: string;
  headerRowNumber: number;
  detectedColumns: Partial<Record<ImportCanonicalField, string>>;
  orders: ParsedImportOrderGroup[];
  totalOrders: number;
  totalProductRows: number;
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

function normalizeHeader(raw: unknown): string {
  return String(raw ?? "")
    .replace(/\u00a0/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\((?:lkr|rs\.?)\)/gi, "")
    .replace(/[*:#/\\.]+/g, " ")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchHeaderToField(headerCell: string): ImportCanonicalField | null {
  const norm = normalizeHeader(headerCell);
  if (!norm) return null;

  for (const [field, aliases] of Object.entries(HEADER_ALIASES) as Array<
    [ImportCanonicalField, string[]]
  >) {
    if (aliases.includes(norm)) {
      return field;
    }
  }

  return null;
}

/**
 * Classifies an Excel status string (case-insensitive, tolerant of spaces/spelling)
 * into YESMYN OrderStatus and dashboard section.
 * Empty or unknown values return status: null and section: "Needs Review" so they
 * are never silently discarded or guessed.
 */
export function classifyExcelOrderStatus(rawStatus: unknown): {
  status: OrderStatus | null;
  section: ParsedImportOrderGroup["status_section"];
} {
  const norm = String(rawStatus ?? "")
    .replace(/\u00a0/g, " ")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");

  if (!norm) {
    return { status: null, section: "Needs Review" };
  }

  if (
    [
      "confirmed",
      "confirm",
      "confimed",
      "comfirmed",
      "confrmed",
      "conf",
      "order confirmed",
      "confirmed order",
      "approved",
    ].includes(norm)
  ) {
    return { status: "CONFIRMED", section: "Confirmed" };
  }

  if (
    [
      "processing",
      "process",
      "proccessing",
      "procesing",
      "in progress",
      "in process",
      "packing",
      "packed",
      "preparing",
      "prep",
    ].includes(norm)
  ) {
    return { status: "PROCESSING", section: "Processing" };
  }

  if (
    [
      "delivered",
      "deliverd",
      "delievered",
      "delivred",
      "deliver",
      "completed",
      "complete",
    ].includes(norm)
  ) {
    return { status: "DELIVERED", section: "Delivered" };
  }

  if (
    [
      "return",
      "returned",
      "retun",
      "retuned",
      "retured",
      "returnd",
      "returns",
      "rto",
      "parcel returned",
    ].includes(norm)
  ) {
    return { status: "RETURNED", section: "Return" };
  }

  if (["new", "received"].includes(norm)) {
    return { status: "NEW", section: "Other" };
  }

  if (["ready to dispatch", "ready", "ready for dispatch"].includes(norm)) {
    return { status: "READY_TO_DISPATCH", section: "Other" };
  }

  if (["dispatched", "dispatch", "shipped", "sent"].includes(norm)) {
    return { status: "DISPATCHED", section: "Other" };
  }

  if (["cancelled", "canceled", "cancel"].includes(norm)) {
    return { status: "CANCELLED", section: "Other" };
  }

  if (["on hold", "hold"].includes(norm)) {
    return { status: "ON_HOLD", section: "Other" };
  }

  if (["delivery failed", "failed", "failed delivery"].includes(norm)) {
    return { status: "DELIVERY_FAILED", section: "Other" };
  }

  return { status: null, section: "Needs Review" };
}

interface CellReadResult {
  raw: unknown;
  text: string;
}

function readWorksheetCell(ws: XLSX.WorkSheet, r: number, c: number): CellReadResult {
  const addr = XLSX.utils.encode_cell({ r, c });
  const cell = ws[addr] as XLSX.CellObject | undefined;
  if (!cell) return { raw: "", text: "" };

  const formatted =
    typeof cell.w === "string" && !/\de[+-]\d+/i.test(cell.w) ? cell.w.trim() : "";

  if (cell.t === "s") {
    return { raw: cell.v ?? "", text: String(cell.v ?? "").trim() };
  }
  if (cell.t === "d" && cell.v instanceof Date) {
    return { raw: cell.v, text: getColomboDateString(cell.v) };
  }
  if (cell.t === "n") {
    return {
      raw: cell.v ?? "",
      text: formatted || String(cell.v ?? ""),
    };
  }
  if (cell.t === "b") {
    return { raw: cell.v, text: String(cell.v) };
  }
  return { raw: cell.v ?? "", text: formatted || String(cell.v ?? "").trim() };
}

function parseExcelDateCell(cell: CellReadResult, fallbackDate: string): string {
  const raw = cell.raw;
  if ((raw === null || raw === undefined || raw === "") && !cell.text) {
    return fallbackDate;
  }

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return getColomboDateString(raw);
  }

  if (typeof raw === "number" && Number.isFinite(raw) && raw > 1000 && raw < 250000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const mm = String(parsed.m).padStart(2, "0");
      const dd = String(parsed.d).padStart(2, "0");
      return `${parsed.y}-${mm}-${dd}`;
    }
  }

  const str = (cell.text || String(raw ?? "")).trim();
  if (!str) return fallbackDate;

  if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(str)) {
    const m = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) {
      return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    }
  }

  // DD/MM/YYYY or MM/DD/YYYY or DD-MM-YYYY
  const dmy = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmy) {
    const p1 = Number.parseInt(dmy[1], 10);
    const p2 = Number.parseInt(dmy[2], 10);
    let year = dmy[3];
    if (year.length === 2) year = `20${year}`;

    // If p2 > 12 (e.g. 12/17/2026), interpret as MM/DD/YYYY
    const isMdy = p2 > 12 && p1 <= 12;
    const dd = String(isMdy ? p2 : p1).padStart(2, "0");
    const mm = String(isMdy ? p1 : p2).padStart(2, "0");
    return `${year}-${mm}-${dd}`;
  }

  const parsedDate = new Date(str);
  if (!Number.isNaN(parsedDate.getTime())) {
    return getColomboDateString(parsedDate);
  }

  return fallbackDate;
}

function parseMoneyCell(cell: CellReadResult): number {
  if (typeof cell.raw === "number") {
    return Number.isFinite(cell.raw) ? Math.max(0, roundMoney(cell.raw)) : 0;
  }
  const src = cell.text || String(cell.raw ?? "");
  const cleaned = src
    .replace(/LKR|Rs\.?/gi, "")
    .replace(/[,\s]/g, "")
    .trim();
  if (!cleaned || cleaned === "-") return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) ? Math.max(0, roundMoney(num)) : 0;
}

function parseSizeCell(raw: unknown): { size: OrderSize; customDetails: string } {
  const val = String(raw ?? "").trim();
  if (!val) return { size: "Custom", customDetails: "Standard" };

  const upper = val.toUpperCase();
  const exact = ORDER_SIZES.find((s) => s.toUpperCase() === upper);
  if (exact) {
    return { size: exact, customDetails: exact === "Custom" ? "Custom fit" : "" };
  }
  if (upper.startsWith("CUSTOM")) {
    const details = val.replace(/^custom\s*[-:(]?\s*/i, "").replace(/\)$/, "").trim();
    return { size: "Custom", customDetails: details || "Custom measurements" };
  }
  if (upper === "2XL" || upper === "XX-LARGE") return { size: "XXL", customDetails: "" };
  if (upper === "FREE" || upper === "FREE SIZE" || upper === "FS") {
    return { size: "Custom", customDetails: "Free Size" };
  }
  return { size: "Custom", customDetails: val };
}

function parsePhoneText(cell: CellReadResult): { normalized: string; extraNote: string } {
  const candidate = (cell.text || String(cell.raw ?? "")).trim();
  if (!candidate) return { normalized: "", extraNote: "" };

  // Handle "0771234567 / 0719876543" by taking primary number cleanly
  const parts = candidate
    .split(/[/,;|\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (let i = 0; i < parts.length; i++) {
    const norm = normalizeSriLankanPhone(parts[i]);
    if (isValidSriLankanPhone(norm)) {
      const rest = parts.filter((_, idx) => idx !== i);
      return {
        normalized: norm,
        extraNote: rest.length > 0 ? `Alt phone: ${rest.join(", ")}` : "",
      };
    }
  }

  return { normalized: normalizeSriLankanPhone(parts[0] ?? candidate), extraNote: "" };
}

function parseOrderSourceCell(raw: unknown): OrderSource {
  const norm = String(raw ?? "").trim().toLowerCase();
  if (norm.includes("web") || norm.includes("site")) return "website";
  if (norm.includes("fb") || norm.includes("face")) return "facebook";
  if (norm.includes("ig") || norm.includes("insta")) return "instagram";
  if (norm.includes("wa") || norm.includes("whats")) return "whatsapp";
  if (norm) return "other";
  return "whatsapp";
}

function parsePaymentMethodAndStatus(
  rawMethod: unknown,
  rawPayStatus: unknown
): { method: PaymentMethod; status: PaymentStatus } {
  const methodStr = String(rawMethod ?? "").trim().toLowerCase();
  const statusStr = String(rawPayStatus ?? "").trim().toLowerCase();
  const combined = `${methodStr} ${statusStr}`.trim();

  let method: PaymentMethod = "COD";
  if (
    combined.includes("bank") ||
    combined.includes("transfer") ||
    combined.includes("slip") ||
    combined.includes("koko") ||
    combined.includes("mintpay") ||
    combined.includes("card")
  ) {
    method = combined.includes("bank") || combined.includes("transfer") || combined.includes("slip")
      ? "BANK_TRANSFER"
      : "OTHER";
  } else if (
    combined.includes("cash") &&
    !combined.includes("delivery") &&
    !combined.includes("cod")
  ) {
    method = "CASH";
  } else {
    method = "COD";
  }

  let status: PaymentStatus = "UNPAID";
  if (combined.includes("refund")) {
    status = "REFUNDED";
  } else if (combined.includes("partial")) {
    status = "PARTIALLY_PAID";
  } else if (combined.includes("verif") || combined.includes("await")) {
    status = "VERIFICATION_PENDING";
  } else if (
    combined.includes("unpaid") ||
    combined.includes("not paid") ||
    combined.includes("cod") ||
    combined.includes("cash on delivery") ||
    combined === "pending"
  ) {
    status = "UNPAID";
  } else if (combined.includes("paid") || combined.includes("settled") || combined.includes("done")) {
    status = "PAID";
  }

  return { method, status };
}

function parseCourierTrackingCell(
  combinedRaw: string,
  courierCol: string,
  trackingCol: string
): { courierName: string; trackingNumber: string; rawCombined: string } {
  const cleanCombined = combinedRaw.trim();
  let courierName = courierCol.trim();
  let trackingNumber = trackingCol.trim();

  if (cleanCombined && !courierName && !trackingNumber) {
    // Support e.g. "Domex / DMX12345", "Koombiyo - KMB998", "Prompt: PR001"
    const sepMatch = cleanCombined.match(/^([A-Za-z][A-Za-z\s.&]+?)\s*[/|:]\s*(.+)$/);
    const dashWordTracking = cleanCombined.match(
      /^([A-Za-z][A-Za-z\s.&]{2,}?)\s+-\s+([A-Za-z0-9-]+)$/
    );
    if (sepMatch) {
      courierName = sepMatch[1].trim();
      trackingNumber = sepMatch[2].trim();
    } else if (dashWordTracking) {
      courierName = dashWordTracking[1].trim();
      trackingNumber = dashWordTracking[2].trim();
    } else if (/\d/.test(cleanCombined)) {
      // Contains digits -> treat as tracking number (or courier + space + tracking)
      const spaceMatch = cleanCombined.match(/^([A-Za-z]{3,}(?:\s+[A-Za-z]{2,})?)\s+([A-Za-z]*\d[\w-]*)$/);
      if (spaceMatch) {
        courierName = spaceMatch[1].trim();
        trackingNumber = spaceMatch[2].trim();
      } else {
        trackingNumber = cleanCombined;
      }
    } else {
      courierName = cleanCombined;
    }
  }

  return {
    courierName,
    trackingNumber,
    rawCombined: cleanCombined || [courierName, trackingNumber].filter(Boolean).join(" / "),
  };
}

export function deriveProductCode(explicitCode: string, productName: string): string {
  if (explicitCode.trim()) return explicitCode.trim().toUpperCase();
  const clean = productName.trim();
  if (!clean) return "";

  // If Product Name starts with an alphanumeric model code like "YS002V1" or "YS002V1 - Linen Dress"
  const leadingToken = clean.split(/[\s–—-]+/)[0]?.trim() ?? "";
  if (leadingToken && /[A-Za-z]/.test(leadingToken) && /\d/.test(leadingToken)) {
    return leadingToken.toUpperCase().slice(0, 32);
  }

  return clean
    .toUpperCase()
    .replace(/\s+/g, "-")
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 32) || clean.toUpperCase().slice(0, 32);
}

function inferDistrictAndCity(
  address: string,
  rawCity: string,
  rawDistrict: string
): { city: string; district: string } {
  let district = rawDistrict.trim();
  let city = rawCity.trim();

  if (district) {
    const matched = SRI_LANKAN_DISTRICTS.find(
      (d) => d.toLowerCase() === district.toLowerCase()
    );
    if (matched) district = matched;
  }

  if (!district) {
    const hay = `${city} ${address}`.toLowerCase();
    const inferred = SRI_LANKAN_DISTRICTS.find((d) => hay.includes(d.toLowerCase()));
    if (inferred) district = inferred;
  }

  if (!city) {
    const parts = address
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      city = parts[parts.length - 1];
    } else if (district) {
      city = district;
    }
  }

  return {
    city: city || district || "Colombo",
    district: district || "Colombo",
  };
}

interface RawParsedRow {
  rowNumber: number;
  orderNumber: string;
  orderDate: string;
  expectedDispatchDate: string;
  hasExplicitOrderDate: boolean;
  orderSource: OrderSource;
  customerName: string;
  customerPhone: string;
  phoneExtraNote: string;
  deliveryAddress: string;
  rawCity: string;
  rawDistrict: string;
  productName: string;
  productCode: string;
  size: OrderSize;
  customSizeDetails: string;
  colour: string;
  quantity: number;
  quantityValid: boolean;
  unitPrice: number;
  rawSubtotal: number;
  discount: number;
  deliveryFee: number;
  hasExplicitDeliveryFee: boolean;
  rowOrderAmount: number;
  rawCod: number;
  rawPaid: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  hasExplicitPaymentStatus: boolean;
  paymentReference: string;
  courierName: string;
  trackingNumber: string;
  courierTrackingRaw: string;
  rawStatus: string;
  returnReason: string;
  returnDate: string;
  notes: string;
}

/**
 * Parses an Excel (.xlsx or .xls) workbook across all sheets, auto-detects YESMYN headers
 * (including the exact 14-column YESMYN format), groups multiple product rows sharing the
 * same Order ID into one order with separate items, and classifies statuses.
 */
export function parseOrderExcelBuffer(
  buffer: ArrayBuffer | Uint8Array,
  _defaultDeliveryFee = 0
): ParsedExcelWorkbookResult {
  void _defaultDeliveryFee;
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: "array", cellDates: false });
  } catch {
    throw new Error("Could not read Excel file. Ensure it is a valid .xlsx or .xls file.");
  }

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error("The uploaded Excel workbook contains no sheets.");
  }

  // Scan ALL worksheets & top 40 rows to find the best matching YESMYN order header row
  let bestSheetName = "";
  let bestWs: XLSX.WorkSheet | null = null;
  let bestRange: XLSX.Range | null = null;
  let bestHeaderRowIdx = -1;
  let bestMatchCount = 0;
  let bestFieldMap = new Map<number, ImportCanonicalField>();

  for (const sheetName of workbook.SheetNames) {
    const ws = workbook.Sheets[sheetName];
    if (!ws || !ws["!ref"]) continue;
    const range = XLSX.utils.decode_range(ws["!ref"]);
    const scanEndRow = Math.min(range.e.r, range.s.r + 39);

    for (let r = range.s.r; r <= scanEndRow; r++) {
      const currentMap = new Map<number, ImportCanonicalField>();
      const usedFields = new Set<ImportCanonicalField>();

      for (let c = range.s.c; c <= range.e.c; c++) {
        const cellText = readWorksheetCell(ws, r, c).text;
        const matched = matchHeaderToField(cellText);
        if (matched && !usedFields.has(matched)) {
          currentMap.set(c, matched);
          usedFields.add(matched);
        }
      }

      const hasCoreCol =
        usedFields.has("order_number") ||
        usedFields.has("customer_name") ||
        usedFields.has("customer_phone") ||
        usedFields.has("product_name") ||
        usedFields.has("product_code");

      if (hasCoreCol && currentMap.size > bestMatchCount) {
        bestMatchCount = currentMap.size;
        bestSheetName = sheetName;
        bestWs = ws;
        bestRange = range;
        bestHeaderRowIdx = r;
        bestFieldMap = currentMap;
      }
    }
  }

  if (!bestWs || !bestRange || bestHeaderRowIdx === -1 || bestMatchCount < 3) {
    throw new Error(
      "Could not detect YESMYN order columns. Expected columns such as Order Date, Order ID, Customer Name, Address, Contact Number, Product Name, Size, Colour, Quantity, Unit Price (LKR), Order Amount (LKR), Payment Status, Courier / Tracking No., and Status."
    );
  }

  const detectedColumns: Partial<Record<ImportCanonicalField, string>> = {};
  bestFieldMap.forEach((field, colIdx) => {
    detectedColumns[field] = readWorksheetCell(bestWs!, bestHeaderRowIdx, colIdx).text;
  });

  const colForField = new Map<ImportCanonicalField, number>();
  bestFieldMap.forEach((field, colIdx) => {
    colForField.set(field, colIdx);
  });

  const readField = (r: number, field: ImportCanonicalField): CellReadResult => {
    const colIdx = colForField.get(field);
    if (colIdx === undefined) return { raw: "", text: "" };
    return readWorksheetCell(bestWs!, r, colIdx);
  };

  const todayLk = getColomboDateString();
  const rawRows: RawParsedRow[] = [];

  for (let r = bestHeaderRowIdx + 1; r <= bestRange.e.r; r++) {
    let rowHasContent = false;
    for (let c = bestRange.s.c; c <= bestRange.e.c; c++) {
      if (readWorksheetCell(bestWs, r, c).text !== "") {
        rowHasContent = true;
        break;
      }
    }
    if (!rowHasContent) continue;

    const orderIdCell = readField(r, "order_number");
    const custNameCell = readField(r, "customer_name");
    const phoneCell = readField(r, "customer_phone");
    const productNameCell = readField(r, "product_name");
    const productCodeCell = readField(r, "product_code");

    const orderNumber = orderIdCell.text.trim();
    const customerName = custNameCell.text.trim();
    const { normalized: customerPhone, extraNote: phoneExtraNote } = parsePhoneText(phoneCell);
    const deliveryAddress = readField(r, "delivery_address").text.trim();
    const productNameRaw = productNameCell.text.trim();
    const explicitProductCode = productCodeCell.text.trim();

    // Skip empty or summary/total footer rows
    if (!orderNumber && !customerName && !customerPhone && !productNameRaw && !explicitProductCode) {
      continue;
    }
    if (
      !orderNumber &&
      !customerPhone &&
      !deliveryAddress &&
      /^(total|grand total|summary)\b/i.test(customerName || productNameRaw)
    ) {
      continue;
    }

    const rawCity = readField(r, "city").text.trim();
    const rawDistrict = readField(r, "district").text.trim();

    const productCode = deriveProductCode(explicitProductCode, productNameRaw);
    const productName = productNameRaw || explicitProductCode;
    const { size, customDetails } = parseSizeCell(readField(r, "size").text);
    const customSizeInput = readField(r, "custom_size_details").text.trim();
    const customSizeDetails = customSizeInput || customDetails;
    const colour = readField(r, "colour").text.trim();

    const qtyRaw = readField(r, "quantity").text.trim();
    const qtyNum = qtyRaw === "" ? 1 : Number.parseInt(qtyRaw, 10);
    const quantityValid = Number.isFinite(qtyNum) && qtyNum >= 1;
    const quantity = quantityValid ? qtyNum : 1;

    const unitPrice = parseMoneyCell(readField(r, "unit_price"));
    const rawSubtotal = parseMoneyCell(readField(r, "product_subtotal"));
    const discount = parseMoneyCell(readField(r, "discount"));
    const deliveryFeeCell = readField(r, "delivery_fee");
    const hasExplicitDeliveryFee = deliveryFeeCell.text.trim() !== "";
    const deliveryFee = hasExplicitDeliveryFee ? parseMoneyCell(deliveryFeeCell) : 0;
    const rowOrderAmount = parseMoneyCell(readField(r, "grand_total"));
    const rawCod = parseMoneyCell(readField(r, "cod_amount"));
    const rawPaid = parseMoneyCell(readField(r, "amount_paid"));

    const payMethodCell = readField(r, "payment_method");
    const payStatusCell = readField(r, "payment_status");
    const hasExplicitPaymentStatus =
      payMethodCell.text.trim() !== "" || payStatusCell.text.trim() !== "";
    const { method: paymentMethod, status: paymentStatus } = parsePaymentMethodAndStatus(
      payMethodCell.text,
      payStatusCell.text
    );

    const orderDateCell = readField(r, "order_date");
    const hasExplicitOrderDate = orderDateCell.text.trim() !== "";
    const orderDate = parseExcelDateCell(orderDateCell, todayLk);
    const expectedDispatchDate = parseExcelDateCell(
      readField(r, "expected_dispatch_date"),
      orderDate
    );

    const { courierName, trackingNumber, rawCombined: courierTrackingRaw } =
      parseCourierTrackingCell(
        readField(r, "courier_tracking").text,
        readField(r, "courier_name").text,
        readField(r, "tracking_number").text
      );

    rawRows.push({
      rowNumber: r + 1,
      orderNumber,
      orderDate,
      expectedDispatchDate,
      hasExplicitOrderDate,
      orderSource: parseOrderSourceCell(readField(r, "order_source").text),
      customerName,
      customerPhone,
      phoneExtraNote,
      deliveryAddress,
      rawCity,
      rawDistrict,
      productName,
      productCode,
      size,
      customSizeDetails,
      colour,
      quantity,
      quantityValid,
      unitPrice,
      rawSubtotal,
      discount,
      deliveryFee,
      hasExplicitDeliveryFee,
      rowOrderAmount,
      rawCod,
      rawPaid,
      paymentMethod,
      paymentStatus,
      hasExplicitPaymentStatus,
      paymentReference: readField(r, "payment_reference").text.trim(),
      courierName,
      trackingNumber,
      courierTrackingRaw,
      rawStatus: readField(r, "order_status").text.trim(),
      returnReason: readField(r, "return_reason").text.trim(),
      returnDate: parseExcelDateCell(readField(r, "return_date"), orderDate),
      notes: readField(r, "notes").text.trim(),
    });
  }

  if (rawRows.length === 0) {
    throw new Error("No order rows were found below the Excel header row.");
  }

  // Group rows sharing the same non-empty Order ID into a single multi-item order
  const groupOrder: string[] = [];
  const groupsMap = new Map<string, RawParsedRow[]>();

  for (const row of rawRows) {
    const key = row.orderNumber
      ? `ORD:${row.orderNumber.toUpperCase()}`
      : `ROW:${row.rowNumber}`;
    if (!groupsMap.has(key)) {
      groupOrder.push(key);
      groupsMap.set(key, []);
    }
    groupsMap.get(key)!.push(row);
  }

  const orders: ParsedImportOrderGroup[] = [];

  for (const key of groupOrder) {
    const rows = groupsMap.get(key)!;
    const first = rows[0];

    const pickFirst = (getter: (r: RawParsedRow) => string): string => {
      for (const r of rows) {
        const val = getter(r);
        if (val) return val;
      }
      return "";
    };

    const order_number = pickFirst((r) => r.orderNumber);
    const customer_name = pickFirst((r) => r.customerName);
    const customer_phone = pickFirst((r) => r.customerPhone);
    const delivery_address = pickFirst((r) => r.deliveryAddress);
    const rawCity = pickFirst((r) => r.rawCity);
    const rawDistrict = pickFirst((r) => r.rawDistrict);
    const { city, district } = inferDistrictAndCity(delivery_address, rawCity, rawDistrict);

    const order_date =
      rows.find((r) => r.hasExplicitOrderDate)?.orderDate ?? first.orderDate;
    const expected_dispatch_date =
      rows.find((r) => r.expectedDispatchDate)?.expectedDispatchDate ?? order_date;
    const order_source = first.orderSource;

    const courier_name = pickFirst((r) => r.courierName);
    const tracking_number = pickFirst((r) => r.trackingNumber);
    const courier_tracking_raw = pickFirst((r) => r.courierTrackingRaw);
    const payment_reference = pickFirst((r) => r.paymentReference);
    const return_reason = pickFirst((r) => r.returnReason);
    const return_date =
      rows.find((r) => r.returnReason || r.returnDate !== r.orderDate)?.returnDate ??
      order_date;

    const paymentRow = rows.find((r) => r.hasExplicitPaymentStatus) ?? first;
    const payment_method = paymentRow.paymentMethod;
    const payment_status = paymentRow.paymentStatus;

    const raw_status = pickFirst((r) => r.rawStatus);
    const classified = classifyExcelOrderStatus(raw_status);
    const needsStatusReview = classified.status === null;

    const extraNotes = Array.from(
      new Set([
        ...rows.map((r) => r.notes).filter(Boolean),
        ...rows.map((r) => r.phoneExtraNote).filter(Boolean),
      ])
    ).join(" | ");

    // Build product item list
    const items: ParsedImportProductRow[] = rows.map((r) => {
      const computedLine =
        r.unitPrice > 0
          ? roundMoney(r.unitPrice * r.quantity)
          : r.rawSubtotal > 0
            ? r.rawSubtotal
            : r.rowOrderAmount;
      const derivedUnitPrice =
        r.unitPrice > 0
          ? r.unitPrice
          : r.quantity > 0 && computedLine > 0
            ? roundMoney(computedLine / r.quantity)
            : 0;

      return {
        rowNumber: r.rowNumber,
        product_name: r.productName || r.productCode,
        product_code: r.productCode || deriveProductCode("", r.productName),
        size: r.size,
        custom_size_details: r.customSizeDetails,
        colour: r.colour,
        quantity: r.quantity,
        unit_price: derivedUnitPrice,
        line_total: roundMoney(computedLine),
        row_order_amount: r.rowOrderAmount,
      };
    });

    const totalQty = items.reduce((sum, item) => sum + item.quantity, 0);
    const itemsSubtotal = roundMoney(items.reduce((sum, item) => sum + item.line_total, 0));

    // Resolve Order Amount (handles both per-row line totals and order-level total repeated/once)
    const rowAmounts = rows.map((r) => r.rowOrderAmount);
    const nonZeroAmounts = rowAmounts.filter((a) => a > 0);
    let resolvedOrderTotal = itemsSubtotal;

    if (rows.length === 1) {
      resolvedOrderTotal =
        rowAmounts[0] > 0
          ? rowAmounts[0]
          : items[0].line_total > 0
            ? items[0].line_total
            : rows[0].rawSubtotal || rows[0].rawCod;
    } else if (nonZeroAmounts.length > 0) {
      const allAmountsEqual = nonZeroAmounts.every((a) => Math.abs(a - nonZeroAmounts[0]) < 0.01);
      const firstLineOnly =
        items[0].unit_price > 0
          ? roundMoney(items[0].unit_price * items[0].quantity)
          : 0;
      const sumAmounts = roundMoney(nonZeroAmounts.reduce((s, a) => s + a, 0));

      if (nonZeroAmounts.length === 1 && itemsSubtotal > 0 && nonZeroAmounts[0] >= itemsSubtotal - 0.01) {
        // Order Amount was entered on one row as the whole order total
        resolvedOrderTotal = nonZeroAmounts[0];
      } else if (
        allAmountsEqual &&
        itemsSubtotal > 0 &&
        firstLineOnly > 0 &&
        nonZeroAmounts[0] > firstLineOnly + 0.01 &&
        Math.abs(nonZeroAmounts[0] - itemsSubtotal) <= Math.max(nonZeroAmounts[0] * 0.25, 1000)
      ) {
        // Same combined Order Amount repeated on every item row
        resolvedOrderTotal = nonZeroAmounts[0];
      } else if (sumAmounts > 0) {
        resolvedOrderTotal = sumAmounts;
      }
    }

    const discount = roundMoney(rows.reduce((s, r) => s + r.discount, 0));
    const explicitDeliveryRow = rows.find((r) => r.hasExplicitDeliveryFee);
    const delivery_fee = explicitDeliveryRow ? explicitDeliveryRow.deliveryFee : 0;

    let product_subtotal = itemsSubtotal;
    if (resolvedOrderTotal > 0 && product_subtotal === 0) {
      product_subtotal = Math.max(0, roundMoney(resolvedOrderTotal + discount - delivery_fee));
    } else if (
      resolvedOrderTotal > product_subtotal &&
      !explicitDeliveryRow &&
      discount === 0
    ) {
      // Preserve exact Order Amount (LKR) when Order Amount exceeds unit sum without explicit delivery col
      product_subtotal = resolvedOrderTotal;
    }

    const rawPaidTotal = rows.reduce((s, r) => s + r.rawPaid, 0);
    const targetGrandTotal = Math.max(0, roundMoney(product_subtotal - discount + delivery_fee));
    const amount_paid =
      rawPaidTotal > 0
        ? Math.min(rawPaidTotal, targetGrandTotal)
        : payment_status === "PAID"
          ? targetGrandTotal
          : 0;

    const financials = calculateOrderFinancials({
      productSubtotal: product_subtotal,
      discount,
      deliveryFee: delivery_fee,
      amountPaid: amount_paid,
      paymentMethod: payment_method,
      paymentStatus: payment_status,
    });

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
    if (items.some((i) => !i.product_name && !i.product_code)) {
      errors.push("Product Name is required on every item row");
    }
    if (rows.some((r) => !r.quantityValid)) {
      errors.push("Quantity must be at least 1");
    }

    if (needsStatusReview) {
      warnings.push(
        raw_status
          ? `Unknown status "${raw_status}" requires status review`
          : "Status cell is blank — select a status before importing"
      );
    }

    // Primary fields represent the first product or combined summary cleanly
    const distinctProductNames = Array.from(
      new Set(items.map((i) => i.product_name).filter(Boolean))
    );
    const distinctColours = Array.from(
      new Set(items.map((i) => i.colour).filter(Boolean))
    );

    orders.push({
      groupKey: key,
      rowNumber: first.rowNumber,
      rowNumbers: rows.map((r) => r.rowNumber),
      order_number,
      order_date,
      expected_dispatch_date,
      order_source,
      customer_name,
      customer_phone,
      delivery_address,
      city,
      district,
      product_code: items[0].product_code || "YESMYN",
      product_name:
        distinctProductNames.length > 1
          ? distinctProductNames.join(", ")
          : items[0].product_name,
      size: items[0].size,
      custom_size_details: items[0].custom_size_details,
      colour: distinctColours.join(", "),
      quantity: totalQty,
      items,
      product_subtotal: financials.productSubtotal,
      discount: financials.discount,
      delivery_fee: financials.deliveryFee,
      grand_total: financials.grandTotal,
      amount_paid: financials.amountPaid,
      cod_collection_amount: financials.codCollectionAmount,
      payment_method,
      payment_status,
      payment_reference,
      courier_name,
      tracking_number,
      courier_tracking_raw,
      raw_status,
      order_status: classified.status,
      status_section: classified.section,
      needsStatusReview,
      return_reason,
      return_date,
      notes: extraNotes,
      errors,
      warnings,
    });
  }

  return {
    sheetName: bestSheetName,
    headerRowNumber: bestHeaderRowIdx + 1,
    detectedColumns,
    orders,
    totalOrders: orders.length,
    totalProductRows: rawRows.length,
  };
}
