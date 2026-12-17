import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { createOrderTx } from "@/lib/db/services";
import { requireApiStaff } from "@/lib/auth/session";
import { canCreateOrders } from "@/lib/auth/permissions";
import { ACTIVE_PENDING_STATUSES, ALL_ORDER_STATUSES, ORDER_SIZES } from "@/lib/constants";
import { deriveProductCode } from "@/lib/excel/order-import";
import { orderCrudCreateSchema, orderFormSchema } from "@/lib/validations/schemas";
import { normalizeSriLankanPhone } from "@/lib/utils/phone";
import type {
  OrderItemRecord,
  OrderRecord,
  OrderSize,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  StaffRole,
} from "@/types/database";

const createOrderBodySchema = orderFormSchema.and(
  z.object({
    submission_token: z.string().uuid().optional().nullable(),
  })
);

export const dynamic = "force-dynamic";

const VALID_PAYMENT_STATUSES: PaymentStatus[] = [
  "PAID",
  "UNPAID",
  "PARTIALLY_PAID",
  "VERIFICATION_PENDING",
  "REFUNDED",
];
const VALID_PAYMENT_METHODS: PaymentMethod[] = ["COD", "BANK_TRANSFER", "CASH", "OTHER"];
const VALID_ORDER_SOURCES: OrderSource[] = [
  "website",
  "facebook",
  "instagram",
  "whatsapp",
  "other",
];

function getRoleOrderVisibilityFilter(role: StaffRole): Prisma.OrderWhereInput | null {
  if (role === "dispatch_staff") {
    return {
      order_status: {
        in: [
          "NEW",
          "CONFIRMED",
          "PROCESSING",
          "READY_TO_DISPATCH",
          "DISPATCHED",
          "DELIVERED",
          "RETURNED",
          "DELIVERY_FAILED",
          "ON_HOLD",
        ],
      },
    };
  }
  if (role === "delivery_manager") {
    return {
      order_status: {
        in: ["READY_TO_DISPATCH", "DISPATCHED", "DELIVERED", "RETURNED", "DELIVERY_FAILED"],
      },
    };
  }
  return null;
}

export async function GET(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  await connectToDatabase();
  const sp = request.nextUrl.searchParams;

  const view = sp.get("view") ?? "all";
  const search = (sp.get("search") ?? "").trim();
  const dateFrom = sp.get("dateFrom") ?? "";
  const dateTo = sp.get("dateTo") ?? "";
  const size = sp.get("size") ?? "";
  const productCode = sp.get("productCode") ?? "";
  const paymentStatus = sp.get("paymentStatus") ?? "";
  const paymentMethod = sp.get("paymentMethod") ?? "";
  const orderStatus = sp.get("orderStatus") ?? "";
  const orderSource = sp.get("orderSource") ?? "";
  const courierId = sp.get("courierId") ?? "";
  const dispatchDate = sp.get("dispatchDate") ?? "";
  const orderDate = sp.get("orderDate") ?? "";
  const sortDir: "asc" | "desc" = sp.get("sort") === "oldest" ? "asc" : "desc";
  const page = Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1);
  const pageSize = Math.min(
    200,
    Math.max(1, Number.parseInt(sp.get("pageSize") ?? "25", 10) || 25)
  );

  const conditions: Prisma.OrderWhereInput[] = [];
  const roleFilter = getRoleOrderVisibilityFilter(auth.profile.role);
  if (roleFilter) {
    conditions.push(roleFilter);
  }

  if (view === "pending") {
    conditions.push({ order_status: { in: ACTIVE_PENDING_STATUSES } });
  } else if (view === "confirmed") {
    conditions.push({ order_status: "CONFIRMED" });
  } else if (view === "processing") {
    conditions.push({ order_status: "PROCESSING" });
  } else if (view === "delivered") {
    conditions.push({ order_status: "DELIVERED" });
  } else if (view === "returned") {
    conditions.push({ order_status: "RETURNED" });
  }

  if (search) {
    conditions.push({
      OR: [
        { order_number: { contains: search, mode: "insensitive" } },
        { customer_name: { contains: search, mode: "insensitive" } },
        { customer_phone: { contains: search, mode: "insensitive" } },
        { product_code: { contains: search, mode: "insensitive" } },
        { product_name: { contains: search, mode: "insensitive" } },
        { colour: { contains: search, mode: "insensitive" } },
        { tracking_number: { contains: search, mode: "insensitive" } },
        { courier_name: { contains: search, mode: "insensitive" } },
        {
          items: {
            some: {
              OR: [
                { product_name: { contains: search, mode: "insensitive" } },
                { product_code: { contains: search, mode: "insensitive" } },
                { colour: { contains: search, mode: "insensitive" } },
              ],
            },
          },
        },
      ],
    });
  }

  if (dateFrom || dateTo) {
    if (view === "delivered") {
      const range: Prisma.DateTimeNullableFilter = {};
      if (dateFrom) range.gte = new Date(`${dateFrom}T00:00:00.000+05:30`);
      if (dateTo) range.lte = new Date(`${dateTo}T23:59:59.999+05:30`);
      conditions.push({ delivered_at: range });
    } else if (view === "returned") {
      const range: Prisma.DateTimeNullableFilter = {};
      if (dateFrom) range.gte = new Date(`${dateFrom}T00:00:00.000+05:30`);
      if (dateTo) range.lte = new Date(`${dateTo}T23:59:59.999+05:30`);
      conditions.push({ returned_at: range });
    } else {
      const range: Prisma.StringFilter = {};
      if (dateFrom) range.gte = dateFrom;
      if (dateTo) range.lte = dateTo;
      conditions.push({ order_date: range });
    }
  }

  if (orderDate) conditions.push({ order_date: orderDate });
  if (dispatchDate) conditions.push({ expected_dispatch_date: dispatchDate });
  if (size && ORDER_SIZES.includes(size as OrderSize)) {
    conditions.push({ size: size as OrderSize });
  }
  if (productCode) {
    conditions.push({
      product_code: { contains: productCode.trim(), mode: "insensitive" },
    });
  }
  if (paymentStatus && VALID_PAYMENT_STATUSES.includes(paymentStatus as PaymentStatus)) {
    conditions.push({ payment_status: paymentStatus as PaymentStatus });
  }
  if (paymentMethod && VALID_PAYMENT_METHODS.includes(paymentMethod as PaymentMethod)) {
    conditions.push({ payment_method: paymentMethod as PaymentMethod });
  }
  if (orderStatus && ALL_ORDER_STATUSES.includes(orderStatus as OrderStatus)) {
    conditions.push({ order_status: orderStatus as OrderStatus });
  }
  if (orderSource && VALID_ORDER_SOURCES.includes(orderSource as OrderSource)) {
    conditions.push({ order_source: orderSource as OrderSource });
  }
  if (courierId === "unassigned") {
    conditions.push({ courier_id: null });
  } else if (courierId) {
    conditions.push({ courier_id: courierId });
  }

  const where: Prisma.OrderWhereInput = conditions.length > 0 ? { AND: conditions } : {};

  const [docs, totalCount] = await Promise.all([
    prisma.order.findMany({
      where,
      include: { items: true },
      orderBy: { created_at: sortDir },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.order.count({ where }),
  ]);

  const orders = docs.map((d) => serializeDoc<OrderRecord>(d));

  let returnMap: Record<string, unknown> = {};
  if (view === "returned" && orders.length > 0) {
    const returns = await prisma.returnRecord.findMany({
      where: {
        order_id: { in: orders.map((o) => o.id) },
        is_active: true,
      },
    });
    returnMap = Object.fromEntries(
      returns.map((r) => [String(r.order_id), serializeDoc(r)])
    );
  }

  return NextResponse.json(
    {
      orders: orders.map((o) => ({
        ...o,
        active_return: returnMap[o.id] ?? null,
      })),
      totalCount,
      page,
      pageSize,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    }
  );
}

export async function POST(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canCreateOrders(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: your role cannot create orders." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);

  // Support both multi-product CreateOrderModal payloads and legacy single-order OrderForm payloads
  const multiParsed =
    body && Array.isArray((body as Record<string, unknown>).items)
      ? orderCrudCreateSchema.safeParse(body)
      : null;

  if (multiParsed) {
    if (!multiParsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: multiParsed.error.flatten() },
        { status: 422 }
      );
    }
    const v = multiParsed.data;
    const mappedItems: OrderItemRecord[] = v.items.map((item) => {
      const qty = Math.max(1, Number(item.quantity || 1));
      const unit = Math.max(0, Number(item.unit_price || 0));
      const pCode = deriveProductCode(item.product_code || "", item.product_name);
      return {
        id: item.id || crypto.randomUUID(),
        product_code: pCode || "YESMYN",
        product_name: item.product_name.trim(),
        size: item.size,
        size_label: item.size_label?.trim() || item.size,
        colour: item.colour?.trim() || null,
        quantity: qty,
        unit_price: Math.round(unit * 100) / 100,
        line_total: Math.round(qty * unit * 100) / 100,
      };
    });

    const itemsSum =
      Math.round(mappedItems.reduce((s, i) => s + i.line_total, 0) * 100) / 100;
    const subtotal =
      v.grand_total !== undefined
        ? Math.max(0, Math.round((v.grand_total + v.discount - v.delivery_fee) * 100) / 100)
        : itemsSum;
    const targetGrandTotal = Math.max(
      0,
      Math.round((subtotal - v.discount + v.delivery_fee) * 100) / 100
    );
    const amountPaid =
      v.amount_paid !== undefined
        ? v.amount_paid
        : v.payment_status === "PAID"
          ? targetGrandTotal
          : 0;
    const firstItem = mappedItems[0];
    const totalQty = mappedItems.reduce((s, i) => s + i.quantity, 0);
    const distinctNames = Array.from(
      new Set(mappedItems.map((i) => i.product_name).filter(Boolean))
    );
    const distinctColours = Array.from(
      new Set(mappedItems.map((i) => i.colour).filter(Boolean) as string[])
    );

    try {
      const createdOrder = await createOrderTx({
        order_number: v.order_number?.trim() || null,
        submission_token: v.submission_token ?? null,
        order_source: v.order_source,
        intake_type: "manual",
        external_order_id: null,
        customer_id: v.customer_id || null,
        customer_name: v.customer_name,
        customer_phone: normalizeSriLankanPhone(v.customer_phone),
        delivery_address: v.delivery_address,
        city: v.city?.trim() || v.district?.trim() || "Colombo",
        district: v.district?.trim() || "Colombo",
        product_code: firstItem.product_code,
        product_name: distinctNames.join(", "),
        size: firstItem.size,
        custom_size_details: firstItem.size === "Custom" ? firstItem.size_label || null : null,
        colour: distinctColours.join(", ") || null,
        quantity: totalQty,
        items: mappedItems,
        product_subtotal: subtotal,
        discount: v.discount,
        delivery_fee: v.delivery_fee,
        amount_paid: amountPaid,
        payment_method: v.payment_method,
        payment_status: v.payment_status,
        order_date: v.order_date,
        expected_dispatch_date: v.expected_dispatch_date || v.order_date,
        courier_id: v.courier_id || null,
        courier_name: v.courier_name || null,
        tracking_number: v.tracking_number || null,
        initial_status: v.order_status,
        return_reason: v.return_reason || null,
        notes: v.notes || null,
        actor_id: auth.userId,
        actor_name: auth.profile.full_name,
        actor_role: auth.profile.role,
      });

      return NextResponse.json({ order: createdOrder }, { status: 201 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create order";
      const code = (err as { code?: string })?.code;
      if (msg.startsWith("DUPLICATE_ORDER_NUMBER:") || code === "P2002") {
        const dupId = msg.startsWith("DUPLICATE_ORDER_NUMBER:")
          ? msg.split(":")[1]
          : v.order_number;
        return NextResponse.json(
          {
            error: `Order ID "${dupId}" already exists. Enter a unique Order ID or leave blank to auto-generate.`,
          },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: msg }, { status: 400 });
    }
  }

  const parsed = createOrderBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const v = parsed.data;
  try {
    const createdOrder = await createOrderTx({
      submission_token: v.submission_token ?? null,
      order_source: v.order_source,
      intake_type: "manual",
      external_order_id: v.external_order_id || null,
      customer_id: v.customer_id || null,
      customer_name: v.customer_name,
      customer_phone: normalizeSriLankanPhone(v.customer_phone),
      delivery_address: v.delivery_address,
      city: v.city,
      district: v.district,
      product_code: v.product_code,
      product_name: v.product_name || null,
      size: v.size,
      custom_size_details: v.custom_size_details || null,
      quantity: v.quantity,
      product_subtotal: v.product_subtotal,
      discount: v.discount,
      delivery_fee: v.delivery_fee,
      amount_paid: v.amount_paid,
      payment_method: v.payment_method,
      payment_status: v.payment_status,
      payment_reference: v.payment_reference || null,
      payment_proof_url: v.payment_proof_url || null,
      order_date: v.order_date,
      expected_dispatch_date: v.expected_dispatch_date,
      courier_id: v.courier_id || null,
      tracking_number: v.tracking_number || null,
      notes: v.notes || null,
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
    });

    return NextResponse.json({ order: createdOrder }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create order" },
      { status: 400 }
    );
  }
}
