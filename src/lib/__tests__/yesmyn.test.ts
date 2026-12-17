import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  isValidSriLankanPhone,
  normalizeSriLankanPhone,
} from "@/lib/utils/phone";
import { calculateOrderFinancials } from "@/lib/utils/financials";
import {
  formatOrderCopyText,
  formatBulkOrdersCopyText,
} from "@/lib/utils/clipboard";
import {
  getColomboDateString,
  getColomboDayBoundsUtc,
  getColomboMonthStart,
} from "@/lib/utils/date";
import {
  canConfirmOrManagePayments,
  canDeleteOrders,
  canRestoreOrderStatus,
  getAllowedTargetStatuses,
  ROLE_NAV_ACCESS,
} from "@/lib/auth/permissions";
import {
  orderCrudCreateSchema,
  orderCrudUpdateSchema,
  orderFormSchema,
  paymentRecordSchema,
  returnOrderSchema,
} from "@/lib/validations/schemas";
import {
  buildCourierDispatchWorkbook,
  buildDailyDispatchSummaryWorkbook,
  serializeWorkbookWithFreeze,
} from "@/lib/excel/exports";
import { signSessionToken, verifySessionToken } from "@/lib/auth/jwt";
import {
  classifyExcelOrderStatus,
  parseOrderExcelBuffer,
} from "@/lib/excel/order-import";
import {
  buildNormalizedStockKey,
  groupJobSheetItemsByProduct,
} from "@/lib/utils/stock";
import { buildJobSheetPdf } from "@/lib/pdf/job-sheet-pdf";
import {
  isAutomaticChristmasSeason,
  resolveChristmasState,
} from "@/lib/theme/christmas";
import type { JobSheetRecord, OrderRecord } from "@/types/database";

const SAMPLE_ORDER: OrderRecord = {
  id: "11111111-1111-1111-1111-111111111111",
  order_number: "YES-000125",
  submission_token: null,
  order_source: "whatsapp",
  intake_type: "manual",
  external_order_id: null,
  customer_id: "22222222-2222-2222-2222-222222222222",
  customer_address_id: null,
  customer_name: "Kasun Perera",
  customer_phone: "0771234567",
  delivery_address: "No 25, Colombo Road",
  city: "Gampaha",
  district: "Gampaha",
  product_code: "YM-TS01",
  product_name: "Linen Casual Tee",
  size: "L",
  custom_size_details: null,
  quantity: 2,
  product_subtotal: 4000,
  discount: 0,
  delivery_fee: 350,
  grand_total: 4350,
  amount_paid: 0,
  outstanding_balance: 4350,
  cod_collection_amount: 4350,
  payment_method: "COD",
  payment_status: "UNPAID",
  payment_reference: null,
  payment_proof_url: null,
  payment_confirmation_date: null,
  payment_confirmed_by: null,
  order_status: "READY_TO_DISPATCH",
  order_date: "2026-12-13",
  expected_dispatch_date: "2026-12-13",
  courier_id: "33333333-3333-3333-3333-333333333333",
  courier_name: "Domex Courier",
  tracking_number: "DMX-990123",
  courier_reference_number: null,
  dispatched_at: null,
  delivered_at: null,
  returned_at: null,
  cancelled_at: null,
  last_exported_at: null,
  export_count: 0,
  notes: "Call before delivery",
  created_by: null,
  updated_by: null,
  created_at: "2026-12-13T09:00:00.000Z",
  updated_at: "2026-12-13T09:00:00.000Z",
};

describe("Sri Lankan Phone Validation & Normalization", () => {
  it("normalizes +94, 94, spaces, and 9-digit numbers to 0XXXXXXXXX", () => {
    expect(normalizeSriLankanPhone("+94 77 123 4567")).toBe("0771234567");
    expect(normalizeSriLankanPhone("94711234567")).toBe("0711234567");
    expect(normalizeSriLankanPhone("771234567")).toBe("0771234567");
    expect(normalizeSriLankanPhone("011-234-5678")).toBe("0112345678");
  });

  it("validates authentic Sri Lankan mobile and landline prefixes", () => {
    expect(isValidSriLankanPhone("0771234567")).toBe(true);
    expect(isValidSriLankanPhone("+94761234567")).toBe(true);
    expect(isValidSriLankanPhone("0112500500")).toBe(true);
    expect(isValidSriLankanPhone("0812223334")).toBe(true);
    expect(isValidSriLankanPhone("0791234567")).toBe(false);
    expect(isValidSriLankanPhone("12345")).toBe(false);
  });
});

describe("Asia/Colombo Timezone Date Utilities", () => {
  it("resolves Colombo calendar dates across UTC midnight boundaries", () => {
    // 2026-12-13T20:00:00Z is already 2026-12-14 01:30 in Asia/Colombo (+05:30)
    const utcEvening = new Date("2026-12-13T20:00:00.000Z");
    expect(getColomboDateString(utcEvening)).toBe("2026-12-14");
    expect(getColomboMonthStart(utcEvening)).toBe("2026-12-01");
  });

  it("computes exact UTC bounds for a Colombo day", () => {
    const bounds = getColomboDayBoundsUtc("2026-12-13");
    expect(bounds.startIso).toBe("2026-12-12T18:30:00.000Z");
    expect(bounds.endIso).toBe("2026-12-13T18:29:59.999Z");
  });
});

describe("Financial & COD Calculations", () => {
  it("calculates grand total, outstanding balance, and COD collection amount", () => {
    const unpaidCod = calculateOrderFinancials({
      productSubtotal: 5000,
      discount: 500,
      deliveryFee: 350,
      amountPaid: 0,
      paymentMethod: "COD",
      paymentStatus: "UNPAID",
    });
    expect(unpaidCod.grandTotal).toBe(4850);
    expect(unpaidCod.outstandingBalance).toBe(4850);
    expect(unpaidCod.codCollectionAmount).toBe(4850);

    const partialCod = calculateOrderFinancials({
      productSubtotal: 5000,
      discount: 0,
      deliveryFee: 350,
      amountPaid: 1000,
      paymentMethod: "COD",
      paymentStatus: "PARTIALLY_PAID",
    });
    expect(partialCod.outstandingBalance).toBe(4350);
    expect(partialCod.codCollectionAmount).toBe(4350);

    const bankTransfer = calculateOrderFinancials({
      productSubtotal: 5000,
      discount: 0,
      deliveryFee: 350,
      amountPaid: 0,
      paymentMethod: "BANK_TRANSFER",
      paymentStatus: "VERIFICATION_PENDING",
    });
    expect(bankTransfer.codCollectionAmount).toBe(0);
  });
});

describe("Quick Copy Customer Details Formatting", () => {
  it("formats structured customer and order details cleanly", () => {
    const text = formatOrderCopyText(SAMPLE_ORDER);
    expect(text).toContain("Order No: YES-000125");
    expect(text).toContain("Customer: Kasun Perera");
    expect(text).toContain("Phone: 0771234567");
    expect(text).toContain("Address: No 25, Colombo Road, Gampaha");
    expect(text).toContain("District: Gampaha");
    expect(text).toContain("Product Code: YM-TS01");
    expect(text).toContain("Size: L");
    expect(text).toContain("Quantity: 2");
    expect(text).toContain("Payment: COD / Unpaid");
  });

  it("joins multiple selected orders cleanly for bulk copy", () => {
    const bulk = formatBulkOrdersCopyText([SAMPLE_ORDER, { ...SAMPLE_ORDER, order_number: "YES-000126" }]);
    expect(bulk).toContain("YES-000125");
    expect(bulk).toContain("YES-000126");
    expect(bulk).toContain("---");
  });
});

describe("RBAC Permissions & Workflow Rules", () => {
  it("exposes order management sections and removes deprecated nav sections", () => {
    const deprecatedSections = [
      "customers",
      "couriers",
      "courier_dispatch",
      "reports",
      "staff",
      "settings",
    ];
    for (const roleKey of Object.keys(ROLE_NAV_ACCESS) as Array<keyof typeof ROLE_NAV_ACCESS>) {
      for (const removed of deprecatedSections) {
        expect(ROLE_NAV_ACCESS[roleKey]).not.toContain(removed);
      }
      expect(ROLE_NAV_ACCESS[roleKey]).toContain("delivered_orders");
      expect(ROLE_NAV_ACCESS[roleKey]).toContain("returned_orders");
    }
    for (const roleKey of ["admin", "supervisor", "order_staff", "dispatch_staff"] as const) {
      expect(ROLE_NAV_ACCESS[roleKey]).toContain("confirmed_orders");
      expect(ROLE_NAV_ACCESS[roleKey]).toContain("processing_orders");
    }
    expect(ROLE_NAV_ACCESS.admin).toContain("dashboard");
    expect(ROLE_NAV_ACCESS.admin).toContain("new_order");
    expect(ROLE_NAV_ACCESS.order_staff).toContain("new_order");
    expect(ROLE_NAV_ACCESS.delivery_manager).not.toContain("new_order");
  });

  it("restricts payment confirmation and status transitions by role", () => {
    expect(canConfirmOrManagePayments("admin")).toBe(true);
    expect(canConfirmOrManagePayments("supervisor", true)).toBe(true);
    expect(canConfirmOrManagePayments("supervisor", false)).toBe(false);
    expect(canConfirmOrManagePayments("order_staff")).toBe(false);
    expect(canConfirmOrManagePayments("delivery_manager")).toBe(false);

    expect(getAllowedTargetStatuses("dispatch_staff", "READY_TO_DISPATCH")).toContain("DISPATCHED");
    expect(getAllowedTargetStatuses("dispatch_staff", "READY_TO_DISPATCH")).not.toContain("DELIVERED");
    expect(getAllowedTargetStatuses("delivery_manager", "DISPATCHED")).toContain("DELIVERED");
    expect(getAllowedTargetStatuses("delivery_manager", "DISPATCHED")).toContain("RETURNED");
    expect(canRestoreOrderStatus("delivery_manager", "DELIVERED")).toBe(true);
    expect(canDeleteOrders("admin")).toBe(true);
    expect(canDeleteOrders("supervisor")).toBe(true);
    expect(canDeleteOrders("order_staff")).toBe(true);
    expect(canDeleteOrders("dispatch_staff")).toBe(false);
    expect(canDeleteOrders("delivery_manager")).toBe(false);
  });
});

describe("Form Validation Schemas", () => {
  it("requires custom size details when size is Custom", () => {
    const invalid = orderFormSchema.safeParse({
      order_source: "instagram",
      customer_name: "Dilani Jayawardena",
      customer_phone: "0771234567",
      delivery_address: "No 12, Kandy Road",
      city: "Kadawatha",
      district: "Gampaha",
      product_code: "YM-DR10",
      size: "Custom",
      custom_size_details: "",
      quantity: 1,
      product_subtotal: 4500,
      discount: 0,
      delivery_fee: 350,
      amount_paid: 0,
      payment_method: "COD",
      payment_status: "UNPAID",
      order_date: "2026-12-13",
      expected_dispatch_date: "2026-12-13",
    });
    expect(invalid.success).toBe(false);
  });

  it("validates return and payment schemas", () => {
    expect(
      returnOrderSchema.safeParse({
        return_reason: "Customer Unavailable",
        return_date: "2026-12-13",
      }).success
    ).toBe(true);

    expect(
      paymentRecordSchema.safeParse({
        transaction_type: "PAYMENT",
        amount: 4350,
        payment_method: "BANK_TRANSFER",
        payment_status: "PAID",
        reference_number: "BOC-112233",
        confirm_payment: true,
      }).success
    ).toBe(true);

    expect(
      orderCrudUpdateSchema.safeParse({
        order_number: "YM-1001",
        customer_name: "Nimali Perera",
        customer_phone: "0771234567",
        delivery_address: "No 12, Galle Road, Dehiwala",
        order_date: "2026-12-17",
        items: [
          {
            product_name: "YS002V1",
            size: "XL",
            colour: "Pink",
            quantity: 1,
            unit_price: 2750,
          },
          {
            product_name: "YS004V1",
            size: "L",
            colour: "Blue",
            quantity: 1,
            unit_price: 2500,
          },
        ],
        grand_total: 5250,
        payment_method: "COD",
        payment_status: "UNPAID",
        courier_name: "Domex",
        tracking_number: "DMX-1001",
        order_status: "CONFIRMED",
      }).success
    ).toBe(true);

    expect(
      orderCrudCreateSchema.safeParse({
        order_number: "",
        customer_name: "Dilani Perera",
        customer_phone: "0771234567",
        delivery_address: "No 18, Temple Rd, Nugegoda",
        order_date: "2026-12-17",
        items: [
          {
            product_name: "YS002V1",
            size: "XL",
            colour: "Pink",
            quantity: 1,
            unit_price: 2750,
          },
          {
            product_name: "YS004V1",
            size: "L",
            colour: "Blue",
            quantity: 1,
            unit_price: 2500,
          },
        ],
        grand_total: 5250,
        payment_method: "COD",
        payment_status: "UNPAID",
        order_status: "CONFIRMED",
      }).success
    ).toBe(true);
  });
});

describe("SheetJS Courier Excel Workbook Generation", () => {
  it("creates YESMYN_Courier_YYYY-MM-DD.xlsx with headers, column widths, autofilter, and frozen row", () => {
    const { workbook, fileName } = buildCourierDispatchWorkbook({
      dispatchDate: "2026-12-13",
      courierName: "Domex Courier",
      orders: [SAMPLE_ORDER],
    });

    expect(fileName).toBe("YESMYN_Courier_2026-12-13.xlsx");
    expect(workbook.SheetNames).toContain("Courier Dispatch");

    const ws = workbook.Sheets["Courier Dispatch"];
    expect(ws["!cols"]?.length).toBeGreaterThanOrEqual(13);
    expect(ws["!autofilter"]?.ref).toBe("A6:M7");
    expect((ws as Record<string, unknown>)["!freeze"]).toBeTruthy();

    // Verify workbook serializes cleanly with genuine OpenXML frozen header row and parses back
    const buf = serializeWorkbookWithFreeze(workbook);
    expect(buf.byteLength).toBeGreaterThan(1000);

    const zip = XLSX.CFB.read(buf, { type: "array" });
    const sheetXmlEntry = XLSX.CFB.find(zip, "/xl/worksheets/sheet1.xml");
    const sheetXml = new TextDecoder("utf-8").decode(new Uint8Array(sheetXmlEntry.content));
    expect(sheetXml).toContain('state="frozen"');
    expect(sheetXml).toContain('ySplit="6"');

    const parsed = XLSX.read(buf, { type: "array" });
    const rows = XLSX.utils.sheet_to_json<string[]>(parsed.Sheets["Courier Dispatch"], {
      header: 1,
    });
    expect(rows[0]?.[0]).toContain("YESMYN");
    expect(rows[5]).toContain("Order Number");
    expect(rows[5]).toContain("COD Amount");
    expect(rows[6]?.[0]).toBe("YES-000125");
    expect(rows[6]?.[1]).toBe("Kasun Perera");
  });

  it("builds Daily Dispatch Summary workbook accurately", () => {
    const { workbook, fileName } = buildDailyDispatchSummaryWorkbook({
      dispatchDate: "2026-12-13",
      orders: [SAMPLE_ORDER],
    });
    expect(fileName).toBe("YESMYN_Dispatch_Summary_2026-12-13.xlsx");
    const rows = XLSX.utils.sheet_to_json<Array<string | number>>(
      workbook.Sheets["Dispatch Summary"],
      { header: 1 }
    );
    expect(rows[3]).toContain("Courier Provider");
    expect(rows[4]?.[0]).toBe("Domex Courier");
    expect(rows[4]?.[1]).toBe(1);
    expect(rows[4]?.[4]).toBe(4350);
  });
});

describe("Edge JWT Session Signing & Verification", () => {
  it("signs and verifies staff session tokens accurately", async () => {
    process.env.AUTH_SECRET = "test_secret_key_for_yesmyn_unit_tests_32chars";
    const token = await signSessionToken({
      sub: "user-123",
      role: "admin",
      email: "admin@yesmyn.lk",
    });
    const decoded = await verifySessionToken(token);
    expect(decoded).toEqual({
      sub: "user-123",
      role: "admin",
      email: "admin@yesmyn.lk",
    });
    expect(await verifySessionToken("tampered.token.value")).toBeNull();
  });
});

describe("YESMYN Excel Order Import & Status Classification", () => {
  it("classifies status text case-insensitively and marks blank/unknown as Needs Review", () => {
    expect(classifyExcelOrderStatus("Delivered")).toEqual({
      status: "DELIVERED",
      section: "Delivered",
    });
    expect(classifyExcelOrderStatus("  delivered  ")).toEqual({
      status: "DELIVERED",
      section: "Delivered",
    });
    expect(classifyExcelOrderStatus("Confirmed")).toEqual({
      status: "CONFIRMED",
      section: "Confirmed",
    });
    expect(classifyExcelOrderStatus("confirmed")).toEqual({
      status: "CONFIRMED",
      section: "Confirmed",
    });
    expect(classifyExcelOrderStatus("Processing")).toEqual({
      status: "PROCESSING",
      section: "Processing",
    });
    expect(classifyExcelOrderStatus("processing")).toEqual({
      status: "PROCESSING",
      section: "Processing",
    });
    expect(classifyExcelOrderStatus("Return")).toEqual({
      status: "RETURNED",
      section: "Return",
    });
    expect(classifyExcelOrderStatus("returned")).toEqual({
      status: "RETURNED",
      section: "Return",
    });
    expect(classifyExcelOrderStatus("Returned")).toEqual({
      status: "RETURNED",
      section: "Return",
    });
    expect(classifyExcelOrderStatus("UnknownStatus")).toEqual({
      status: null,
      section: "Needs Review",
    });
    expect(classifyExcelOrderStatus("")).toEqual({
      status: null,
      section: "Needs Review",
    });
  });

  it("parses exact 14-column YESMYN Excel format, groups multi-product Order IDs, preserves phone leading zeros, currency, Excel dates, and flags blank statuses", () => {
    const wb = XLSX.utils.book_new();
    // Add an initial Summary sheet before the actual Orders sheet to verify multi-sheet detection
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([["YESMYN OVERVIEW"], ["Monthly Dashboard Summary"]]),
      "Summary"
    );

    const exact14Headers = [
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

    const sheetData: Array<Array<string | number>> = [
      exact14Headers,
      // 3 products under ONE Order ID: YM-1001
      [
        46373, // Excel date serial -> 2026-12-17
        "YM-1001",
        "Nimali Perera",
        "No 12, Galle Road, Dehiwala",
        "0771234567",
        "YS002V1",
        "XL",
        "Pink",
        1,
        "LKR 2,750.00",
        "LKR 2,750.00",
        "Unpaid",
        "Domex / DMX-9001",
        "Confirmed",
      ],
      [
        46373,
        "YM-1001",
        "Nimali Perera",
        "No 12, Galle Road, Dehiwala",
        "0771234567",
        "YS004V1",
        "L",
        "Cream",
        1,
        "LKR 2,500.00",
        "LKR 2,500.00",
        "Unpaid",
        "Domex / DMX-9001",
        "Confirmed",
      ],
      [
        46373,
        "YM-1001",
        "Nimali Perera",
        "No 12, Galle Road, Dehiwala",
        "0771234567",
        "YS004V1",
        "L",
        "Blue",
        1,
        "LKR 2,500.00",
        "LKR 2,500.00",
        "Unpaid",
        "Domex / DMX-9001",
        "Confirmed",
      ],
      // Processing order with slash date and blank optional colour
      [
        "17/12/2026",
        "YM-1002",
        "Kasun Silva",
        "No 45, Kandy Road, Kadawatha",
        "0112345678",
        "YS009V2 Linen Shirt",
        "M",
        "",
        2,
        2400,
        "LKR 4,800.00",
        "Paid",
        "Koombiyo - KMB223",
        "  processing ",
      ],
      // Delivered order with Paid status (independent) and blank courier
      [
        "2026-12-16",
        "YM-1003",
        "Tharushi Fernando",
        "No 88, Peradeniya Road, Kandy",
        "0765554433",
        "YS011V1 Midi Dress",
        "S",
        "Sage Green",
        1,
        "LKR 3,950.00",
        "LKR 3,950.00",
        "Unpaid",
        "",
        "delivered",
      ],
      // Returned order
      [
        "2026-12-15",
        "00198",
        "Sahan Jayawardena",
        "No 19, Main Street, Galle",
        "0751122334",
        "YS015V3 Oversized Tee",
        "XL",
        "Black",
        1,
        "LKR 2,750.00",
        "LKR 2,750.00",
        "Paid",
        "Prompt / PR-771",
        "Returned",
      ],
      // Blank Status row -> should require status review (NOT discarded, NOT guessed)
      [
        "2026-12-17",
        "YM-1005",
        "Amaya Rodrigo",
        "No 5, Beach Road, Matara",
        "0778899001",
        "YS020V1 Summer Top",
        "M",
        "White",
        1,
        "LKR 2,100.00",
        "LKR 2,100.00",
        "Unpaid",
        "",
        "",
      ],
    ];

    const ws = XLSX.utils.aoa_to_sheet(sheetData);
    // Preserve leading zeros explicitly on Order ID & Contact Number
    for (let r = 1; r < sheetData.length; r++) {
      for (const c of [1, 4]) {
        const ref = XLSX.utils.encode_cell({ r, c });
        if (ws[ref]) {
          ws[ref].t = "s";
          ws[ref].z = "@";
        }
      }
    }
    XLSX.utils.book_append_sheet(wb, ws, "Orders Sheet");
    const buffer = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

    const parsed = parseOrderExcelBuffer(buffer);

    expect(parsed.sheetName).toBe("Orders Sheet");
    expect(parsed.totalProductRows).toBe(7);
    expect(parsed.totalOrders).toBe(5);
    expect(parsed.orders).toHaveLength(5);

    // Order 1: 3 grouped products under YM-1001
    const ord1 = parsed.orders[0];
    expect(ord1.order_number).toBe("YM-1001");
    expect(ord1.order_date).toBe("2026-12-17");
    expect(ord1.customer_phone).toBe("0771234567");
    expect(ord1.order_status).toBe("CONFIRMED");
    expect(ord1.status_section).toBe("Confirmed");
    expect(ord1.courier_name).toBe("Domex");
    expect(ord1.tracking_number).toBe("DMX-9001");
    expect(ord1.items).toHaveLength(3);
    expect(ord1.quantity).toBe(3);
    expect(ord1.grand_total).toBe(7750);
    expect(ord1.items[0]).toMatchObject({
      product_name: "YS002V1",
      size: "XL",
      colour: "Pink",
      quantity: 1,
      unit_price: 2750,
    });
    expect(ord1.items[1]).toMatchObject({
      product_name: "YS004V1",
      size: "L",
      colour: "Cream",
      quantity: 1,
      unit_price: 2500,
    });
    expect(ord1.items[2]).toMatchObject({
      product_name: "YS004V1",
      size: "L",
      colour: "Blue",
      quantity: 1,
      unit_price: 2500,
    });

    // Order 2: Processing + landline leading zero + DD/MM/YYYY date
    const ord2 = parsed.orders[1];
    expect(ord2.order_date).toBe("2026-12-17");
    expect(ord2.customer_phone).toBe("0112345678");
    expect(ord2.order_status).toBe("PROCESSING");
    expect(ord2.courier_name).toBe("Koombiyo");
    expect(ord2.tracking_number).toBe("KMB223");
    expect(ord2.payment_status).toBe("PAID");
    expect(ord2.grand_total).toBe(4800);

    // Order 3: Delivered keeps Payment Status = UNPAID independently
    const ord3 = parsed.orders[2];
    expect(ord3.order_status).toBe("DELIVERED");
    expect(ord3.payment_status).toBe("UNPAID");

    // Order 4: Returned + preserves leading zero Order ID "00198"
    const ord4 = parsed.orders[3];
    expect(ord4.order_number).toBe("00198");
    expect(ord4.order_status).toBe("RETURNED");
    expect(ord4.status_section).toBe("Return");

    // Order 5: Blank status -> needsStatusReview = true, NOT discarded
    const ord5 = parsed.orders[4];
    expect(ord5.order_number).toBe("YM-1005");
    expect(ord5.order_status).toBeNull();
    expect(ord5.status_section).toBe("Needs Review");
    expect(ord5.needsStatusReview).toBe(true);
    expect(ord5.errors).toEqual([]);
  });

  it("also parses legacy .xls (biff8) workbooks with the YESMYN columns accurately", () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      [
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
      ],
      [
        "2026-12-17",
        "INV-1001",
        "Dilani Perera",
        "10 Temple Rd, Nugegoda",
        "+94 77 334 4556",
        "YS002V1",
        "M",
        "Rose",
        1,
        "LKR 2,750.00",
        "LKR 2,750.00",
        "Unpaid",
        "Domex / DMX-555",
        "Returned",
      ],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
    const xlsBuffer = XLSX.write(wb, { type: "array", bookType: "xls" }) as ArrayBuffer;

    const parsed = parseOrderExcelBuffer(xlsBuffer);
    expect(parsed.totalOrders).toBe(1);
    expect(parsed.orders[0].errors).toEqual([]);
    expect(parsed.orders[0].order_number).toBe("INV-1001");
    expect(parsed.orders[0].customer_phone).toBe("0773344556");
    expect(parsed.orders[0].colour).toBe("Rose");
    expect(parsed.orders[0].grand_total).toBe(2750);
    expect(parsed.orders[0].order_status).toBe("RETURNED");
    expect(parsed.orders[0].status_section).toBe("Return");
  });
});

describe("Stock Normalization, Job Sheet Grouping & A4 PDF Generation", () => {
  it("normalizes Style + Size (2XL/XXL) + Colour keys consistently", () => {
    const stockKey = buildNormalizedStockKey({
      style_code: " ys002v1 ",
      product_name: "Angel Trumpets",
      size: "2XL",
      colour: " Peach ",
    });
    const orderKey = buildNormalizedStockKey({
      style_code: "YS002V1",
      product_name: "YS002V1",
      size: "XXL",
      colour: "peach",
    });

    expect(stockKey.composite_key).toBe(orderKey.composite_key);
    expect(stockKey.size_key).toBe("XXL");
    expect(stockKey.colour_key).toBe("peach");

    const unspecified = buildNormalizedStockKey({
      style_code: "",
      product_name: "Epic Leaf",
      size: "M",
      colour: "Brown",
    });
    expect(unspecified.style_code).toBe("Not specified");
    expect(unspecified.style_key).toBe("NOT_SPECIFIED::EPIC LEAF");
  });

  it("groups job sheet items by product and builds valid single & multi-page A4 PDFs", () => {
    const sampleSheet: JobSheetRecord = {
      id: "js-1",
      job_sheet_number: "YS-JS-001",
      generated_date: "2026-12-17",
      total_quantity: 4,
      product_count: 3,
      status: "PENDING",
      prepared_by: "Admin",
      checked_by: null,
      approved_by: null,
      notes: null,
      created_by: null,
      updated_by: null,
      created_at: "2026-12-17T10:00:00.000Z",
      updated_at: "2026-12-17T10:00:00.000Z",
      items: [
        {
          id: "1",
          job_sheet_id: "js-1",
          product_name: "FLORAL",
          style_code: "Y004V1",
          style_key: "Y004V1",
          size: "XS",
          size_key: "XS",
          colour: "Navy Blue",
          colour_key: "navy blue",
          quantity: 1,
          sort_order: 0,
        },
        {
          id: "2",
          job_sheet_id: "js-1",
          product_name: "FLORAL",
          style_code: "Y004V1",
          style_key: "Y004V1",
          size: "S",
          size_key: "S",
          colour: "Cream",
          colour_key: "cream",
          quantity: 1,
          sort_order: 1,
        },
        {
          id: "3",
          job_sheet_id: "js-1",
          product_name: "ANGEL TRUMPETS",
          style_code: "Y002V1",
          style_key: "Y002V1",
          size: "2XL",
          size_key: "XXL",
          colour: "Peach",
          colour_key: "peach",
          quantity: 1,
          sort_order: 2,
        },
        {
          id: "4",
          job_sheet_id: "js-1",
          product_name: "EPIC LEAF",
          style_code: "Not specified",
          style_key: "NOT_SPECIFIED::EPIC LEAF",
          size: "M",
          size_key: "M",
          colour: "Brown",
          colour_key: "brown",
          quantity: 1,
          sort_order: 3,
        },
      ],
    };

    const sections = groupJobSheetItemsByProduct(sampleSheet.items ?? []);
    expect(sections).toHaveLength(3);
    expect(sections[0].total_qty).toBe(2);

    const pdf = buildJobSheetPdf(sampleSheet);
    expect(pdf.getNumberOfPages()).toBe(1);
    const pdfBytes = pdf.output("arraybuffer");
    expect(pdfBytes.byteLength).toBeGreaterThan(1500);

    // Multi-page pagination check for 35 items
    const manyItems = Array.from({ length: 35 }, (_, idx) => ({
      id: `row-${idx}`,
      job_sheet_id: "js-2",
      product_name: `PRODUCT ${Math.floor(idx / 5)}`,
      style_code: `YS0${Math.floor(idx / 5)}V1`,
      style_key: `YS0${Math.floor(idx / 5)}V1`,
      size: ["XS", "S", "M", "L", "XL"][idx % 5],
      size_key: ["XS", "S", "M", "L", "XL"][idx % 5],
      colour: `Colour ${idx}`,
      colour_key: `colour ${idx}`,
      quantity: 2,
      sort_order: idx,
    }));
    const multiPdf = buildJobSheetPdf({
      ...sampleSheet,
      job_sheet_number: "YS-JS-002",
      total_quantity: 70,
      product_count: 7,
      items: manyItems,
    });
    expect(multiPdf.getNumberOfPages()).toBeGreaterThan(1);
  });
});

describe("Automatic Christmas Mode & Snowfall State Resolution", () => {
  it("activates automatically Dec 1 – Dec 31 in Asia/Colombo and turns OFF Jan 1 – Nov 30", () => {
    // 2026-11-30T18:30:00Z is 2026-12-01 00:00:00 in Asia/Colombo (+05:30)
    expect(isAutomaticChristmasSeason(new Date("2026-11-30T18:30:00.000Z"))).toBe(true);
    // 2026-11-30T18:29:59Z is 2026-11-30 23:59:59 in Asia/Colombo
    expect(isAutomaticChristmasSeason(new Date("2026-11-30T18:29:59.000Z"))).toBe(false);
    // 2026-12-31T18:29:59Z is 2026-12-31 23:59:59 in Asia/Colombo
    expect(isAutomaticChristmasSeason(new Date("2026-12-31T18:29:59.000Z"))).toBe(true);
    // 2026-12-31T18:30:00Z is 2027-01-01 00:00:00 in Asia/Colombo
    expect(isAutomaticChristmasSeason(new Date("2026-12-31T18:30:00.000Z"))).toBe(false);
  });

  it("handles Admin manual overrides and independent snowfall preferences", () => {
    // Auto in December with default snowfall -> both ON
    expect(
      resolveChristmasState({ override: "auto", snowfallPref: true, autoSeason: true })
    ).toEqual({ isChristmasActive: true, isSnowfallActive: true });

    // Admin turns Snowfall OFF independently in December
    expect(
      resolveChristmasState({ override: "auto", snowfallPref: false, autoSeason: true })
    ).toEqual({ isChristmasActive: true, isSnowfallActive: false });

    // Admin manually turns Christmas Mode OFF in December -> disables snowfall too
    expect(
      resolveChristmasState({ override: "off", snowfallPref: true, autoSeason: true })
    ).toEqual({ isChristmasActive: false, isSnowfallActive: false });

    // Admin manually turns Christmas Mode ON outside December -> restores saved snowfall pref
    expect(
      resolveChristmasState({ override: "on", snowfallPref: true, autoSeason: false })
    ).toEqual({ isChristmasActive: true, isSnowfallActive: true });

    expect(
      resolveChristmasState({ override: "on", snowfallPref: false, autoSeason: false })
    ).toEqual({ isChristmasActive: true, isSnowfallActive: false });
  });
});
