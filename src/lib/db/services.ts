import crypto from "crypto";
import type { Prisma } from "@prisma/client";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import {
  releaseOrderItemAllocationsTx,
  releaseOrderStockBeforeDeleteTx,
  syncOrderStockAndProductionTx,
  type StockSyncResult,
} from "@/lib/db/stock-services";
import { getOrCreateSystemSettings } from "@/lib/auth/session";
import { getColomboDateString } from "@/lib/utils/date";
import { calculateOrderFinancials } from "@/lib/utils/financials";
import { isValidSriLankanPhone, normalizeSriLankanPhone } from "@/lib/utils/phone";
import {
  canConfirmOrManagePayments,
  canCreateOrders,
  canDeleteOrders,
  canEditOrderDetails,
  canExportCourierSheets,
  canRestoreOrderStatus,
  getAllowedTargetStatuses,
} from "@/lib/auth/permissions";
import type {
  IntakeType,
  OrderItemRecord,
  OrderRecord,
  OrderSize,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  StaffRole,
} from "@/types/database";

type DbClient = Prisma.TransactionClient | typeof prisma;

async function runInTransaction<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  await connectToDatabase();
  return prisma.$transaction((tx) => fn(tx), {
    maxWait: 10000,
    timeout: 30000,
  });
}

export async function getNextYesmynOrderNumber(
  prefix = "YES-",
  db: DbClient = prisma
): Promise<string> {
  for (let attempt = 0; attempt < 25; attempt++) {
    const counter = await db.counter.upsert({
      where: { id: "order_number" },
      create: { id: "order_number", seq: 1 },
      update: { seq: { increment: 1 } },
    });
    const candidate = `${prefix}${String(counter.seq).padStart(6, "0")}`;
    const exists = await db.order.findFirst({
      where: { order_number: { equals: candidate, mode: "insensitive" } },
      select: { id: true },
    });
    if (!exists) {
      return candidate;
    }
  }
  throw new Error("Could not allocate a unique order number.");
}

export async function refreshCustomerStats(
  customerId: string,
  db: DbClient = prisma
) {
  if (!customerId) return;
  const orders = await db.order.findMany({
    where: { customer_id: customerId },
    select: { order_status: true, grand_total: true, created_at: true },
  });

  let totalOrders = 0;
  let totalPurchaseValue = 0;
  let lastOrderAt: Date | null = null;

  for (const o of orders) {
    if (o.order_status !== "CANCELLED") {
      totalOrders += 1;
    }
    if (o.order_status !== "CANCELLED" && o.order_status !== "RETURNED") {
      totalPurchaseValue += Number(o.grand_total || 0);
    }
    const createdAt = o.created_at ? new Date(o.created_at) : null;
    if (createdAt && (!lastOrderAt || createdAt > lastOrderAt)) {
      lastOrderAt = createdAt;
    }
  }

  await db.customer.update({
    where: { id: customerId },
    data: {
      total_orders: totalOrders,
      total_purchase_value: Math.round(totalPurchaseValue * 100) / 100,
      last_order_at: lastOrderAt,
    },
  });
}

export interface CreateOrderInput {
  order_number?: string | null;
  submission_token?: string | null;
  order_source: OrderSource;
  intake_type: IntakeType;
  external_order_id?: string | null;
  customer_id?: string | null;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  city: string;
  district: string;
  product_code: string;
  product_name?: string | null;
  size: OrderSize;
  custom_size_details?: string | null;
  colour?: string | null;
  quantity: number;
  items?: OrderItemRecord[];
  product_subtotal: number;
  discount: number;
  delivery_fee: number;
  amount_paid: number;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  payment_reference?: string | null;
  payment_proof_url?: string | null;
  order_date?: string;
  expected_dispatch_date?: string;
  courier_id?: string | null;
  courier_name?: string | null;
  tracking_number?: string | null;
  initial_status?: OrderStatus;
  return_reason?: string | null;
  return_date?: string | null;
  notes?: string | null;
  actor_id: string | null;
  actor_name: string;
  actor_role?: StaffRole;
  bypass_role_check?: boolean;
}

export async function createOrderTx(input: CreateOrderInput): Promise<OrderRecord> {
  if (!input.bypass_role_check) {
    if (!input.actor_role || !canCreateOrders(input.actor_role)) {
      throw new Error("Permission denied: your role cannot create orders.");
    }
  }

  const normPhone = normalizeSriLankanPhone(input.customer_phone);
  if (!isValidSriLankanPhone(normPhone)) {
    throw new Error("Invalid Sri Lankan phone number.");
  }

  const settings = await getOrCreateSystemSettings();
  const todayLk = getColomboDateString();

  return runInTransaction(async (tx) => {
    // 1. Idempotency check via submission_token
    if (input.submission_token) {
      const existingByToken = await tx.order.findUnique({
        where: { submission_token: input.submission_token },
        include: { items: true },
      });
      if (existingByToken) {
        return serializeDoc<OrderRecord>(existingByToken);
      }
    }

    // 2. Duplicate external import check
    const cleanExternalId = input.external_order_id?.trim() || null;
    if (cleanExternalId) {
      const existingByExt = await tx.order.findFirst({
        where: {
          order_source: input.order_source,
          external_order_id: cleanExternalId,
        },
        include: { items: true },
      });
      if (existingByExt) {
        return serializeDoc<OrderRecord>(existingByExt);
      }
    }

    // 3. Find or create normalized Customer without creating duplicates
    let customerDoc = input.customer_id
      ? await tx.customer.findUnique({
          where: { id: input.customer_id },
          include: { addresses: true },
        })
      : null;

    if (!customerDoc) {
      customerDoc = await tx.customer.findUnique({
        where: { phone: normPhone },
        include: { addresses: true },
      });
    }

    let addressId: string | null = null;
    if (!customerDoc) {
      const newCustId = crypto.randomUUID();
      addressId = crypto.randomUUID();
      customerDoc = await tx.customer.create({
        data: {
          id: newCustId,
          full_name: input.customer_name.trim(),
          phone: normPhone,
          created_by: input.actor_id,
          addresses: {
            create: {
              id: addressId,
              label: "Primary",
              address_line: input.delivery_address.trim(),
              city: input.city.trim(),
              district: input.district.trim(),
              is_default: true,
            },
          },
        },
        include: { addresses: true },
      });
    } else {
      if (input.customer_name.trim() && input.customer_name.trim() !== customerDoc.full_name) {
        await tx.customer.update({
          where: { id: customerDoc.id },
          data: { full_name: input.customer_name.trim() },
        });
      }

      const existingAddr = customerDoc.addresses.find(
        (a) =>
          a.address_line.toLowerCase() === input.delivery_address.trim().toLowerCase() &&
          a.city.toLowerCase() === input.city.trim().toLowerCase() &&
          a.district.toLowerCase() === input.district.trim().toLowerCase()
      );
      if (existingAddr) {
        addressId = existingAddr.id;
      } else {
        addressId = crypto.randomUUID();
        const isFirst = customerDoc.addresses.length === 0;
        await tx.customerAddress.create({
          data: {
            id: addressId,
            customer_id: customerDoc.id,
            label: isFirst ? "Primary" : `Delivery #${customerDoc.addresses.length + 1}`,
            address_line: input.delivery_address.trim(),
            city: input.city.trim(),
            district: input.district.trim(),
            is_default: isFirst,
          },
        });
      }
    }

    // 4. Resolve courier id / name (preserving Excel courier name if provided)
    let courierName: string | null = input.courier_name?.trim() || null;
    let cleanCourierId = input.courier_id || null;
    if (cleanCourierId) {
      const courier = await tx.courierCompany.findUnique({
        where: { id: cleanCourierId },
        select: { name: true },
      });
      if (courier) courierName = String(courier.name);
    } else if (courierName) {
      const matchedCourier = await tx.courierCompany.findFirst({
        where: { name: { equals: courierName, mode: "insensitive" } },
        select: { id: true, name: true },
      });
      if (matchedCourier) {
        cleanCourierId = matchedCourier.id;
        courierName = matchedCourier.name;
      }
    }

    // 5. Calculate financials & preserve or generate atomic order number
    const fin = calculateOrderFinancials({
      productSubtotal: input.product_subtotal,
      discount: input.discount,
      deliveryFee: input.delivery_fee,
      amountPaid: input.amount_paid,
      paymentMethod: input.payment_method,
      paymentStatus: input.payment_status,
    });

    const explicitOrderNumber = input.order_number?.trim() || null;
    if (explicitOrderNumber) {
      const dupOrder = await tx.order.findFirst({
        where: { order_number: { equals: explicitOrderNumber, mode: "insensitive" } },
        select: { id: true },
      });
      if (dupOrder) {
        throw new Error(`DUPLICATE_ORDER_NUMBER:${explicitOrderNumber}`);
      }
    }

    const orderNumber =
      explicitOrderNumber ||
      (await getNextYesmynOrderNumber(settings.order_prefix || "YES-", tx));
    const orderId = crypto.randomUUID();
    const now = new Date();
    const initialStatus: OrderStatus = input.initial_status ?? "NEW";

    const normalizedItems: OrderItemRecord[] =
      input.items && input.items.length > 0
        ? input.items.map((item) => ({
            id: item.id || crypto.randomUUID(),
            product_code: item.product_code.trim(),
            product_name: item.product_name.trim(),
            size: item.size,
            size_label: item.size_label ?? null,
            colour: item.colour?.trim() || null,
            quantity: Math.max(1, item.quantity),
            unit_price: Math.max(0, Number(item.unit_price || 0)),
            line_total: Math.max(0, Number(item.line_total || 0)),
          }))
        : [
            {
              id: crypto.randomUUID(),
              product_code: input.product_code.trim().toUpperCase(),
              product_name: input.product_name?.trim() || input.product_code.trim(),
              size: input.size,
              size_label: input.custom_size_details?.trim() || input.size,
              colour: input.colour?.trim() || null,
              quantity: Math.max(1, input.quantity),
              unit_price:
                input.quantity > 0
                  ? Math.round((fin.productSubtotal / input.quantity) * 100) / 100
                  : fin.productSubtotal,
              line_total: fin.productSubtotal,
            },
          ];

    const totalQty =
      normalizedItems.length > 0
        ? normalizedItems.reduce((sum, item) => sum + item.quantity, 0)
        : input.quantity;
    const primaryColour =
      input.colour?.trim() ||
      Array.from(
        new Set(normalizedItems.map((i) => i.colour).filter(Boolean) as string[])
      ).join(", ") ||
      null;

    const orderDoc = await tx.order.create({
      data: {
        id: orderId,
        order_number: orderNumber,
        submission_token: input.submission_token || null,
        order_source: input.order_source,
        intake_type: input.intake_type,
        external_order_id: cleanExternalId,
        customer_id: customerDoc.id,
        customer_address_id: addressId,
        customer_name: input.customer_name.trim(),
        customer_phone: normPhone,
        delivery_address: input.delivery_address.trim(),
        city: input.city.trim(),
        district: input.district.trim(),
        product_code: input.product_code.trim().toUpperCase(),
        product_name: input.product_name?.trim() || null,
        size: input.size,
        custom_size_details: input.custom_size_details?.trim() || null,
        colour: primaryColour,
        quantity: totalQty,
        product_subtotal: fin.productSubtotal,
        discount: fin.discount,
        delivery_fee: fin.deliveryFee,
        grand_total: fin.grandTotal,
        amount_paid: fin.amountPaid,
        outstanding_balance: fin.outstandingBalance,
        cod_collection_amount: fin.codCollectionAmount,
        payment_method: input.payment_method,
        payment_status: input.payment_status,
        payment_reference: input.payment_reference?.trim() || null,
        payment_proof_url: input.payment_proof_url?.trim() || null,
        payment_confirmation_date: input.payment_status === "PAID" ? now : null,
        payment_confirmed_by: input.payment_status === "PAID" ? input.actor_id : null,
        order_status: initialStatus,
        order_date: input.order_date || todayLk,
        expected_dispatch_date: input.expected_dispatch_date || todayLk,
        courier_id: cleanCourierId,
        courier_name: courierName,
        tracking_number: input.tracking_number?.trim() || null,
        dispatched_at: ["DISPATCHED", "DELIVERED", "RETURNED"].includes(initialStatus)
          ? now
          : null,
        delivered_at: initialStatus === "DELIVERED" ? now : null,
        returned_at: initialStatus === "RETURNED" ? now : null,
        cancelled_at: initialStatus === "CANCELLED" ? now : null,
        notes: input.notes?.trim() || null,
        created_by: input.actor_id,
        updated_by: input.actor_id,
        items: {
          create: normalizedItems.map((item) => ({
            id: item.id,
            product_code: item.product_code,
            product_name: item.product_name,
            size: item.size,
            size_label: item.size_label ?? null,
            colour: item.colour ?? null,
            quantity: item.quantity,
            unit_price: item.unit_price,
            line_total: item.line_total,
          })),
        },
      },
      include: { items: true },
    });

    // 6. Status history
    await tx.orderStatusHistory.create({
      data: {
        order_id: orderId,
        previous_status: null,
        new_status: initialStatus,
        is_restore: false,
        notes:
          input.intake_type === "auto_import"
            ? `Imported automatically (${initialStatus})`
            : explicitOrderNumber
              ? `Imported from Excel (${initialStatus})`
              : "Order created",
        changed_by: input.actor_id,
        changed_by_name: input.actor_name,
        changed_by_role: input.actor_role ?? null,
        changed_at: now,
      },
    });

    // 6b. Create ReturnRecord automatically if imported directly with RETURNED status
    if (initialStatus === "RETURNED") {
      await tx.returnRecord.create({
        data: {
          order_id: orderId,
          return_reason: input.return_reason?.trim() || "Imported as Returned",
          return_date: input.return_date || input.order_date || todayLk,
          return_notes: input.notes?.trim() || null,
          courier_id: cleanCourierId,
          courier_name: courierName,
          is_active: true,
          recorded_by: input.actor_id,
          created_at: now,
        },
      });
    }

    // 7. Initial payment transaction if amount_paid > 0
    if (fin.amountPaid > 0) {
      await tx.paymentTransaction.create({
        data: {
          order_id: orderId,
          amount: fin.amountPaid,
          transaction_type: "PAYMENT",
          payment_method: input.payment_method,
          payment_status_after: input.payment_status,
          reference_number: input.payment_reference?.trim() || null,
          proof_url: input.payment_proof_url?.trim() || null,
          notes: "Initial payment recorded at order creation",
          recorded_by: input.actor_id,
          recorded_by_name: input.actor_name,
          confirmed_by: input.payment_status === "PAID" ? input.actor_id : null,
          transaction_date: now,
        },
      });
    }

    // 8. Staff activity log
    await tx.staffActivityLog.create({
      data: {
        staff_id: input.actor_id,
        staff_name: input.actor_name,
        action_type:
          input.intake_type === "auto_import"
            ? "WEBSITE_ORDER_IMPORTED"
            : "ORDER_CREATED",
        entity_type: "order",
        entity_id: orderId,
        order_id: orderId,
        order_number: orderNumber,
        description: `${input.actor_name} created order ${orderNumber} for ${orderDoc.customer_name} (${orderDoc.product_code})`,
        metadata: {
          source: orderDoc.order_source,
          intake_type: orderDoc.intake_type,
          grand_total: fin.grandTotal,
        },
        created_at: now,
      },
    });

    // 9. Automatic stock checking & production requirement calculation
    await syncOrderStockAndProductionTx(
      orderId,
      tx,
      { actor_id: input.actor_id, actor_name: input.actor_name },
      { isInitialCreation: true }
    );

    // 10. Refresh customer aggregates
    await refreshCustomerStats(customerDoc.id, tx);

    return serializeDoc<OrderRecord>(orderDoc);
  });
}

export async function updateOrderDetailsTx(params: {
  order_id: string;
  actor_id: string;
  actor_name: string;
  actor_role: StaffRole;
  order_number?: string | null;
  order_source?: OrderSource;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  city?: string;
  district?: string;
  product_code?: string;
  product_name?: string | null;
  size?: OrderSize;
  custom_size_details?: string | null;
  colour?: string | null;
  quantity?: number;
  items?: OrderItemRecord[];
  product_subtotal?: number;
  discount?: number;
  delivery_fee?: number;
  grand_total?: number;
  payment_method?: PaymentMethod;
  payment_status?: PaymentStatus;
  order_date: string;
  expected_dispatch_date?: string;
  courier_id?: string | null;
  courier_name?: string | null;
  tracking_number?: string | null;
  courier_reference_number?: string | null;
  order_status?: OrderStatus;
  return_reason?: string | null;
  notes?: string | null;
}): Promise<OrderRecord> {
  if (!canEditOrderDetails(params.actor_role)) {
    throw new Error("Permission denied: your role cannot edit order details.");
  }

  const normPhone = normalizeSriLankanPhone(params.customer_phone);
  if (!isValidSriLankanPhone(normPhone)) {
    throw new Error("Invalid Sri Lankan phone number.");
  }

  const settings = await getOrCreateSystemSettings();

  return runInTransaction(async (tx) => {
    const orderDoc = await tx.order.findUnique({
      where: { id: params.order_id },
      include: { items: true },
    });
    if (!orderDoc) throw new Error("Order not found.");

    // Check Order ID uniqueness if explicitly changed
    let nextOrderNumberValue = orderDoc.order_number;
    const nextOrderNumber = params.order_number?.trim();
    if (
      nextOrderNumber &&
      nextOrderNumber.toUpperCase() !== String(orderDoc.order_number).toUpperCase()
    ) {
      const conflict = await tx.order.findFirst({
        where: {
          id: { not: orderDoc.id },
          order_number: { equals: nextOrderNumber, mode: "insensitive" },
        },
        select: { id: true },
      });
      if (conflict) {
        throw new Error(`Order ID "${nextOrderNumber}" already exists.`);
      }
      nextOrderNumberValue = nextOrderNumber;
    }

    // Resolve courier (matching selected ID or preserving edited/free-text courier name)
    let courierName: string | null =
      params.courier_name !== undefined
        ? params.courier_name?.trim() || null
        : (orderDoc.courier_name ?? null);
    let cleanCourierId: string | null =
      params.courier_id !== undefined
        ? params.courier_id || null
        : (orderDoc.courier_id ?? null);

    if (params.courier_id) {
      const c = await tx.courierCompany.findUnique({
        where: { id: params.courier_id },
        select: { name: true },
      });
      if (c) courierName = String(c.name);
    } else if (courierName && !params.courier_id) {
      const matched = await tx.courierCompany.findFirst({
        where: { name: { equals: courierName, mode: "insensitive" } },
        select: { id: true, name: true },
      });
      if (matched) {
        cleanCourierId = matched.id;
        courierName = matched.name;
      } else {
        cleanCourierId = null;
      }
    }

    // Resolve items array cleanly
    let normalizedItems: OrderItemRecord[] = [];
    if (params.items && params.items.length > 0) {
      normalizedItems = params.items.map((item) => {
        const qty = Math.max(1, Math.round(Number(item.quantity || 1)));
        const unit = Math.max(0, Number(item.unit_price || 0));
        const derivedCode =
          item.product_code?.trim() ||
          item.product_name
            .trim()
            .split(/[\s–—-]+/)[0]
            ?.toUpperCase()
            .replace(/[^A-Z0-9_-]/g, "")
            .slice(0, 32) ||
          "YESMYN";
        return {
          id: item.id || crypto.randomUUID(),
          product_code: derivedCode,
          product_name: item.product_name.trim(),
          size: item.size,
          size_label: item.size_label?.trim() || item.size,
          colour: item.colour?.trim() || null,
          quantity: qty,
          unit_price: Math.round(unit * 100) / 100,
          line_total:
            item.line_total !== undefined && item.line_total > 0
              ? Math.round(Number(item.line_total) * 100) / 100
              : Math.round(unit * qty * 100) / 100,
        };
      });
    } else if (orderDoc.items && orderDoc.items.length <= 1) {
      const qty = Math.max(1, Number(params.quantity ?? orderDoc.quantity ?? 1));
      const pName =
        params.product_name !== undefined
          ? params.product_name?.trim() || ""
          : String(orderDoc.product_name ?? "");
      const pCode = (params.product_code?.trim() || pName || String(orderDoc.product_code))
        .toUpperCase()
        .slice(0, 32);
      const subtotal = Number(
        params.product_subtotal ?? orderDoc.product_subtotal ?? 0
      );
      normalizedItems = [
        {
          id: orderDoc.items?.[0]?.id || crypto.randomUUID(),
          product_code: pCode,
          product_name: pName || pCode,
          size: (params.size ?? orderDoc.size) as OrderSize,
          size_label:
            params.custom_size_details !== undefined
              ? params.custom_size_details?.trim() || null
              : (orderDoc.custom_size_details ?? null),
          colour:
            params.colour !== undefined
              ? params.colour?.trim() || null
              : (orderDoc.colour ?? null),
          quantity: qty,
          unit_price: qty > 0 ? Math.round((subtotal / qty) * 100) / 100 : subtotal,
          line_total: Math.round(subtotal * 100) / 100,
        },
      ];
    } else {
      normalizedItems = (orderDoc.items ?? []) as OrderItemRecord[];
    }

    const totalQty =
      normalizedItems.length > 0
        ? normalizedItems.reduce((sum, i) => sum + i.quantity, 0)
        : Math.max(1, Number(params.quantity ?? orderDoc.quantity ?? 1));

    const itemsSum =
      Math.round(
        normalizedItems.reduce((sum, i) => sum + Number(i.line_total || 0), 0) * 100
      ) / 100;

    const nextDiscount = Number(params.discount ?? orderDoc.discount ?? 0);
    const nextDeliveryFee = Number(params.delivery_fee ?? orderDoc.delivery_fee ?? 0);
    let nextSubtotal =
      params.product_subtotal !== undefined
        ? Number(params.product_subtotal)
        : itemsSum > 0
          ? itemsSum
          : Number(orderDoc.product_subtotal ?? 0);

    if (params.grand_total !== undefined) {
      nextSubtotal = Math.max(
        0,
        Math.round((Number(params.grand_total) + nextDiscount - nextDeliveryFee) * 100) / 100
      );
    }

    const nextPaymentMethod: PaymentMethod =
      params.payment_method ?? (orderDoc.payment_method as PaymentMethod);
    let nextPaymentStatus: PaymentStatus = orderDoc.payment_status as PaymentStatus;
    let nextAmountPaid = Number(orderDoc.amount_paid || 0);
    let nextPaymentConfirmationDate = orderDoc.payment_confirmation_date;
    let nextPaymentConfirmedBy = orderDoc.payment_confirmed_by;

    if (params.payment_status && params.payment_status !== orderDoc.payment_status) {
      if (
        !canConfirmOrManagePayments(
          params.actor_role,
          settings.allow_supervisor_payment_confirm
        )
      ) {
        throw new Error(
          "Permission denied: only Admin or authorized Supervisor can change payment status."
        );
      }
      nextPaymentStatus = params.payment_status;
      const estimatedGrand = Math.max(
        0,
        Math.round((nextSubtotal - nextDiscount + nextDeliveryFee) * 100) / 100
      );
      if (nextPaymentStatus === "PAID" && nextAmountPaid === 0) {
        nextAmountPaid = estimatedGrand;
      } else if (nextPaymentStatus === "UNPAID" || nextPaymentStatus === "REFUNDED") {
        nextAmountPaid = 0;
      }
      if (nextPaymentStatus === "PAID") {
        nextPaymentConfirmationDate = new Date();
        nextPaymentConfirmedBy = params.actor_id;
      }
    }

    const fin = calculateOrderFinancials({
      productSubtotal: nextSubtotal,
      discount: nextDiscount,
      deliveryFee: nextDeliveryFee,
      amountPaid: nextAmountPaid,
      paymentMethod: nextPaymentMethod,
      paymentStatus: nextPaymentStatus,
    });

    const primaryItem = normalizedItems[0];
    const primaryProductCode = (
      params.product_code?.trim() ||
      primaryItem?.product_code ||
      String(orderDoc.product_code)
    ).toUpperCase();
    const distinctNames = Array.from(
      new Set(normalizedItems.map((i) => i.product_name).filter(Boolean))
    );
    const distinctColours = Array.from(
      new Set(normalizedItems.map((i) => i.colour).filter(Boolean) as string[])
    );

    const nextNotes =
      params.notes !== undefined ? params.notes?.trim() || null : orderDoc.notes;

    // Handle optional status change right from Edit Order modal
    const now = new Date();
    const prevStatus = orderDoc.order_status as OrderStatus;
    const requestedStatus = params.order_status;
    let nextOrderStatus: OrderStatus = prevStatus;
    let nextDispatchedAt = orderDoc.dispatched_at;
    let nextDeliveredAt = orderDoc.delivered_at;
    let nextReturnedAt = orderDoc.returned_at;
    let nextCancelledAt = orderDoc.cancelled_at;

    if (requestedStatus && requestedStatus !== prevStatus) {
      const allowedNormal = getAllowedTargetStatuses(params.actor_role, prevStatus).includes(
        requestedStatus
      );
      const allowedRestore = canRestoreOrderStatus(params.actor_role, prevStatus);
      if (!allowedNormal && !allowedRestore) {
        throw new Error(
          `Permission denied: role ${params.actor_role} cannot change status from ${prevStatus} to ${requestedStatus}.`
        );
      }

      if (requestedStatus === "RETURNED") {
        await tx.returnRecord.create({
          data: {
            order_id: orderDoc.id,
            return_reason: params.return_reason?.trim() || "Marked as Returned",
            return_date: getColomboDateString(),
            return_notes: nextNotes,
            courier_id: cleanCourierId,
            courier_name: courierName,
            is_active: true,
            recorded_by: params.actor_id,
            created_at: now,
          },
        });
        nextReturnedAt = now;
      } else if (prevStatus === "RETURNED") {
        await tx.returnRecord.updateMany({
          where: { order_id: orderDoc.id, is_active: true },
          data: { is_active: false, restored_at: now, restored_by: params.actor_id },
        });
        nextReturnedAt = null;
      }

      if (requestedStatus === "DELIVERED") {
        nextDeliveredAt = now;
      } else if (prevStatus === "DELIVERED") {
        nextDeliveredAt = null;
      }

      if (requestedStatus === "DISPATCHED" && !nextDispatchedAt) {
        nextDispatchedAt = now;
      }
      if (requestedStatus === "CANCELLED") {
        nextCancelledAt = now;
      } else if (prevStatus === "CANCELLED") {
        nextCancelledAt = null;
      }

      nextOrderStatus = requestedStatus;

      await tx.orderStatusHistory.create({
        data: {
          order_id: orderDoc.id,
          previous_status: prevStatus,
          new_status: requestedStatus,
          is_restore: false,
          notes: `Updated via Edit Order (${prevStatus} → ${requestedStatus})`,
          changed_by: params.actor_id,
          changed_by_name: params.actor_name,
          changed_by_role: params.actor_role,
          changed_at: now,
        },
      });
    }

    const existingItemIds = new Set(orderDoc.items.map((it) => it.id));
    const nextItemIds = new Set(normalizedItems.map((it) => it.id));
    const removedItemIds = orderDoc.items
      .filter((it) => !nextItemIds.has(it.id))
      .map((it) => it.id);

    if (removedItemIds.length > 0) {
      await releaseOrderItemAllocationsTx(
        removedItemIds,
        nextOrderNumberValue,
        tx,
        { actor_id: params.actor_id, actor_name: params.actor_name }
      );
      await tx.orderItem.deleteMany({
        where: { id: { in: removedItemIds } },
      });
    }

    for (const item of normalizedItems) {
      if (existingItemIds.has(item.id)) {
        await tx.orderItem.update({
          where: { id: item.id },
          data: {
            product_code: item.product_code,
            product_name: item.product_name,
            size: item.size,
            size_label: item.size_label ?? null,
            colour: item.colour ?? null,
            quantity: item.quantity,
            unit_price: item.unit_price,
            line_total: item.line_total,
          },
        });
      } else {
        await tx.orderItem.create({
          data: {
            id: item.id || crypto.randomUUID(),
            order_id: orderDoc.id,
            product_code: item.product_code,
            product_name: item.product_name,
            size: item.size,
            size_label: item.size_label ?? null,
            colour: item.colour ?? null,
            quantity: item.quantity,
            unit_price: item.unit_price,
            line_total: item.line_total,
          },
        });
      }
    }

    const updatedOrder = await tx.order.update({
      where: { id: orderDoc.id },
      data: {
        order_number: nextOrderNumberValue,
        order_source: params.order_source ?? orderDoc.order_source,
        customer_name: params.customer_name.trim(),
        customer_phone: normPhone,
        delivery_address: params.delivery_address.trim(),
        city: params.city?.trim() || orderDoc.city || "Colombo",
        district: params.district?.trim() || orderDoc.district || "Colombo",
        product_code: primaryProductCode,
        product_name:
          distinctNames.length > 1
            ? distinctNames.join(", ")
            : (params.product_name !== undefined
                ? params.product_name?.trim() || primaryItem?.product_name || null
                : primaryItem?.product_name || orderDoc.product_name || null),
        size: (primaryItem?.size ?? params.size ?? orderDoc.size) as OrderSize,
        custom_size_details:
          primaryItem?.size === "Custom"
            ? primaryItem.size_label || null
            : params.custom_size_details !== undefined
              ? params.custom_size_details?.trim() || null
              : orderDoc.custom_size_details,
        colour:
          distinctColours.length > 0
            ? distinctColours.join(", ")
            : params.colour !== undefined
              ? params.colour?.trim() || null
              : null,
        quantity: totalQty,
        product_subtotal: fin.productSubtotal,
        discount: fin.discount,
        delivery_fee: fin.deliveryFee,
        grand_total: fin.grandTotal,
        amount_paid: fin.amountPaid,
        outstanding_balance: fin.outstandingBalance,
        cod_collection_amount: fin.codCollectionAmount,
        payment_method: nextPaymentMethod,
        payment_status: nextPaymentStatus,
        payment_confirmation_date: nextPaymentConfirmationDate,
        payment_confirmed_by: nextPaymentConfirmedBy,
        order_status: nextOrderStatus,
        order_date: params.order_date,
        expected_dispatch_date:
          params.expected_dispatch_date || orderDoc.expected_dispatch_date || params.order_date,
        courier_id: cleanCourierId,
        courier_name: courierName,
        tracking_number:
          params.tracking_number !== undefined
            ? params.tracking_number?.trim() || null
            : orderDoc.tracking_number,
        courier_reference_number:
          params.courier_reference_number !== undefined
            ? params.courier_reference_number?.trim() || null
            : orderDoc.courier_reference_number,
        dispatched_at: nextDispatchedAt,
        delivered_at: nextDeliveredAt,
        returned_at: nextReturnedAt,
        cancelled_at: nextCancelledAt,
        notes: nextNotes,
        updated_by: params.actor_id,
      },
      include: { items: true },
    });

    await syncOrderStockAndProductionTx(updatedOrder.id, tx, {
      actor_id: params.actor_id,
      actor_name: params.actor_name,
    });

    await tx.staffActivityLog.create({
      data: {
        staff_id: params.actor_id,
        staff_name: params.actor_name,
        action_type: "ORDER_UPDATED",
        entity_type: "order",
        entity_id: updatedOrder.id,
        order_id: updatedOrder.id,
        order_number: updatedOrder.order_number,
        description: `${params.actor_name} edited order ${updatedOrder.order_number} (${updatedOrder.product_code})`,
        metadata: {
          product_code: updatedOrder.product_code,
          grand_total: fin.grandTotal,
          item_count: normalizedItems.length,
        },
        created_at: now,
      },
    });

    await refreshCustomerStats(updatedOrder.customer_id, tx);
    return serializeDoc<OrderRecord>(updatedOrder);
  });
}

export async function deleteOrderTx(params: {
  order_id: string;
  actor_id: string;
  actor_name: string;
  actor_role: StaffRole;
}): Promise<{ deleted: true; id: string; order_number: string }> {
  if (!canDeleteOrders(params.actor_role)) {
    throw new Error("Permission denied: your role cannot delete orders.");
  }

  return runInTransaction(async (tx) => {
    const orderDoc = await tx.order.findUnique({
      where: { id: params.order_id },
      select: { id: true, order_number: true, customer_id: true, customer_name: true },
    });
    if (!orderDoc) throw new Error("Order not found.");

    const orderNumber = String(orderDoc.order_number);
    const customerId = String(orderDoc.customer_id);
    const customerName = String(orderDoc.customer_name);

    await releaseOrderStockBeforeDeleteTx(orderDoc.id, orderNumber, tx, {
      actor_id: params.actor_id,
      actor_name: params.actor_name,
    });

    await tx.order.delete({ where: { id: orderDoc.id } });

    await tx.staffActivityLog.create({
      data: {
        staff_id: params.actor_id,
        staff_name: params.actor_name,
        action_type: "ORDER_DELETED",
        entity_type: "order",
        entity_id: orderDoc.id,
        order_id: null,
        order_number: orderNumber,
        description: `${params.actor_name} deleted order ${orderNumber} (${customerName})`,
        metadata: { order_number: orderNumber, customer_name: customerName },
        created_at: new Date(),
      },
    });

    if (customerId) {
      await refreshCustomerStats(customerId, tx);
    }

    return { deleted: true, id: String(orderDoc.id), order_number: orderNumber };
  });
}

export async function updateOrderStatusTx(params: {
  order_id: string;
  new_status: OrderStatus;
  actor_id: string;
  actor_name: string;
  actor_role: StaffRole;
  notes?: string | null;
  is_restore?: boolean;
  return_reason?: string | null;
  return_date?: string | null;
  return_notes?: string | null;
  tracking_number?: string | null;
  courier_reference_number?: string | null;
}): Promise<OrderRecord> {
  return runInTransaction(async (tx) => {
    const orderDoc = await tx.order.findUnique({
      where: { id: params.order_id },
      include: { items: true },
    });
    if (!orderDoc) throw new Error("Order not found.");

    const prevStatus = orderDoc.order_status as OrderStatus;
    if (prevStatus === params.new_status) {
      return serializeDoc<OrderRecord>(orderDoc);
    }

    // Strict server-side RBAC check
    const allowedNormal = getAllowedTargetStatuses(params.actor_role, prevStatus).includes(
      params.new_status
    );
    const allowedRestore =
      Boolean(params.is_restore) && canRestoreOrderStatus(params.actor_role, prevStatus);

    if (!allowedNormal && !allowedRestore) {
      throw new Error(
        `Permission denied: role ${params.actor_role} cannot change order status from ${prevStatus} to ${params.new_status}.`
      );
    }

    const now = new Date();
    if (params.new_status === "RETURNED") {
      if (!params.return_reason?.trim()) {
        throw new Error("Return reason is required when marking an order as Returned.");
      }
      await tx.returnRecord.create({
        data: {
          order_id: orderDoc.id,
          return_reason: params.return_reason.trim(),
          return_date: params.return_date || getColomboDateString(),
          return_notes: params.return_notes?.trim() || null,
          courier_id: orderDoc.courier_id,
          courier_name: orderDoc.courier_name,
          is_active: true,
          recorded_by: params.actor_id,
          created_at: now,
        },
      });
    }

    if (prevStatus === "RETURNED" && params.new_status !== "RETURNED") {
      await tx.returnRecord.updateMany({
        where: { order_id: orderDoc.id, is_active: true },
        data: {
          is_active: false,
          restored_at: now,
          restored_by: params.actor_id,
        },
      });
    }

    // Update status ONLY (never auto-modify payment_status!)
    const updatedOrder = await tx.order.update({
      where: { id: orderDoc.id },
      data: {
        order_status: params.new_status,
        tracking_number: params.tracking_number?.trim() || orderDoc.tracking_number,
        courier_reference_number:
          params.courier_reference_number?.trim() || orderDoc.courier_reference_number,
        dispatched_at:
          params.new_status === "DISPATCHED" && !orderDoc.dispatched_at
            ? now
            : orderDoc.dispatched_at,
        delivered_at:
          params.new_status === "DELIVERED"
            ? now
            : prevStatus === "DELIVERED"
              ? null
              : orderDoc.delivered_at,
        returned_at:
          params.new_status === "RETURNED"
            ? now
            : prevStatus === "RETURNED"
              ? null
              : orderDoc.returned_at,
        cancelled_at:
          params.new_status === "CANCELLED"
            ? now
            : prevStatus === "CANCELLED"
              ? null
              : orderDoc.cancelled_at,
        updated_by: params.actor_id,
      },
      include: { items: true },
    });

    await tx.orderStatusHistory.create({
      data: {
        order_id: orderDoc.id,
        previous_status: prevStatus,
        new_status: params.new_status,
        is_restore: Boolean(params.is_restore),
        notes: params.notes?.trim() || null,
        changed_by: params.actor_id,
        changed_by_name: params.actor_name,
        changed_by_role: params.actor_role,
        changed_at: now,
      },
    });

    const actionType = params.is_restore
      ? "ORDER_RESTORED"
      : params.new_status === "CONFIRMED"
        ? "ORDER_CONFIRMED"
        : params.new_status === "DISPATCHED"
          ? "ORDER_DISPATCHED"
          : params.new_status === "DELIVERED"
            ? "ORDER_DELIVERED"
            : params.new_status === "RETURNED"
              ? "ORDER_RETURNED"
              : "ORDER_STATUS_UPDATED";

    await tx.staffActivityLog.create({
      data: {
        staff_id: params.actor_id,
        staff_name: params.actor_name,
        action_type: actionType,
        entity_type: "order",
        entity_id: orderDoc.id,
        order_id: orderDoc.id,
        order_number: orderDoc.order_number,
        description: `${params.actor_name} changed ${orderDoc.order_number} status from ${prevStatus} to ${params.new_status}`,
        metadata: {
          previous_status: prevStatus,
          new_status: params.new_status,
          is_restore: Boolean(params.is_restore),
          notes: params.notes ?? null,
        },
        created_at: now,
      },
    });

    await syncOrderStockAndProductionTx(orderDoc.id, tx, {
      actor_id: params.actor_id,
      actor_name: params.actor_name,
    });

    await refreshCustomerStats(orderDoc.customer_id, tx);
    return serializeDoc<OrderRecord>(updatedOrder);
  });
}

export async function recordOrderPaymentTx(params: {
  order_id: string;
  actor_id: string;
  actor_name: string;
  actor_role: StaffRole;
  amount: number;
  transaction_type: "PAYMENT" | "REFUND" | "ADJUSTMENT";
  payment_method: PaymentMethod;
  new_payment_status: PaymentStatus;
  reference_number?: string | null;
  proof_url?: string | null;
  notes?: string | null;
  confirm_payment: boolean;
}): Promise<OrderRecord> {
  const settings = await getOrCreateSystemSettings();
  if (
    !canConfirmOrManagePayments(
      params.actor_role,
      settings.allow_supervisor_payment_confirm
    )
  ) {
    throw new Error(
      "Permission denied: only Admin or authorized Supervisor can manage payments."
    );
  }

  return runInTransaction(async (tx) => {
    const orderDoc = await tx.order.findUnique({
      where: { id: params.order_id },
      include: { items: true },
    });
    if (!orderDoc) throw new Error("Order not found.");

    const currentPaid = Number(orderDoc.amount_paid || 0);
    let newPaid = currentPaid;
    if (params.transaction_type === "PAYMENT") {
      newPaid = Math.max(0, currentPaid + Number(params.amount || 0));
    } else if (params.transaction_type === "REFUND") {
      newPaid = Math.max(0, currentPaid - Number(params.amount || 0));
    } else {
      newPaid = Math.max(0, Number(params.amount || 0));
    }

    const fin = calculateOrderFinancials({
      productSubtotal: Number(orderDoc.product_subtotal || 0),
      discount: Number(orderDoc.discount || 0),
      deliveryFee: Number(orderDoc.delivery_fee || 0),
      amountPaid: newPaid,
      paymentMethod: params.payment_method,
      paymentStatus: params.new_payment_status,
    });

    const now = new Date();
    const shouldConfirm = params.confirm_payment || params.new_payment_status === "PAID";

    const updatedOrder = await tx.order.update({
      where: { id: orderDoc.id },
      data: {
        payment_method: params.payment_method,
        payment_status: params.new_payment_status,
        amount_paid: fin.amountPaid,
        grand_total: fin.grandTotal,
        outstanding_balance: fin.outstandingBalance,
        cod_collection_amount: fin.codCollectionAmount,
        payment_reference: params.reference_number?.trim() || orderDoc.payment_reference,
        payment_proof_url: params.proof_url?.trim() || orderDoc.payment_proof_url,
        payment_confirmation_date: shouldConfirm ? now : orderDoc.payment_confirmation_date,
        payment_confirmed_by: shouldConfirm ? params.actor_id : orderDoc.payment_confirmed_by,
        updated_by: params.actor_id,
      },
      include: { items: true },
    });

    await tx.paymentTransaction.create({
      data: {
        order_id: orderDoc.id,
        amount: Number(params.amount || 0),
        transaction_type: params.transaction_type,
        payment_method: params.payment_method,
        payment_status_after: params.new_payment_status,
        reference_number: params.reference_number?.trim() || null,
        proof_url: params.proof_url?.trim() || null,
        notes: params.notes?.trim() || null,
        recorded_by: params.actor_id,
        recorded_by_name: params.actor_name,
        confirmed_by: shouldConfirm ? params.actor_id : null,
        transaction_date: now,
      },
    });

    await tx.staffActivityLog.create({
      data: {
        staff_id: params.actor_id,
        staff_name: params.actor_name,
        action_type: shouldConfirm ? "PAYMENT_CONFIRMED" : "PAYMENT_RECORDED",
        entity_type: "payment",
        entity_id: orderDoc.id,
        order_id: orderDoc.id,
        order_number: orderDoc.order_number,
        description: `${params.actor_name} recorded ${params.transaction_type} of LKR ${params.amount} on ${orderDoc.order_number} (${params.new_payment_status})`,
        metadata: {
          amount: params.amount,
          transaction_type: params.transaction_type,
          payment_status: params.new_payment_status,
          amount_paid: fin.amountPaid,
          outstanding_balance: fin.outstandingBalance,
        },
        created_at: now,
      },
    });

    return serializeDoc<OrderRecord>(updatedOrder);
  });
}

export async function recordCourierExportTx(params: {
  dispatch_date: string;
  courier_id?: string | null;
  courier_name: string;
  file_name: string;
  order_ids: string[];
  actor_id: string;
  actor_name: string;
  actor_role: StaffRole;
}): Promise<string> {
  if (!canExportCourierSheets(params.actor_role)) {
    throw new Error("Permission denied: cannot export courier sheets.");
  }

  return runInTransaction(async (tx) => {
    const batchId = crypto.randomUUID();
    const now = new Date();

    await tx.courierExportBatch.create({
      data: {
        id: batchId,
        dispatch_date: params.dispatch_date,
        courier_id: params.courier_id ?? null,
        courier_name: params.courier_name,
        file_name: params.file_name,
        order_count: params.order_ids.length,
        order_ids: params.order_ids,
        exported_by: params.actor_id,
        exported_by_name: params.actor_name,
        exported_at: now,
      },
    });

    if (params.order_ids.length > 0) {
      await tx.order.updateMany({
        where: { id: { in: params.order_ids } },
        data: {
          last_exported_at: now,
          export_count: { increment: 1 },
        },
      });
    }

    await tx.staffActivityLog.create({
      data: {
        staff_id: params.actor_id,
        staff_name: params.actor_name,
        action_type: "COURIER_SHEET_EXPORTED",
        entity_type: "export",
        entity_id: batchId,
        description: `${params.actor_name} exported ${params.file_name} (${params.order_ids.length} orders for ${params.courier_name})`,
        metadata: {
          dispatch_date: params.dispatch_date,
          courier_name: params.courier_name,
          order_count: params.order_ids.length,
          file_name: params.file_name,
        },
        created_at: now,
      },
    });

    return batchId;
  });
}

export async function bulkMarkDispatchedTx(params: {
  order_ids: string[];
  tracking_map: Record<string, string>;
  notes?: string | null;
  actor_id: string;
  actor_name: string;
  actor_role: StaffRole;
}): Promise<OrderRecord[]> {
  if (!canExportCourierSheets(params.actor_role)) {
    throw new Error("Permission denied: cannot mark orders as dispatched.");
  }

  const updated: OrderRecord[] = [];
  for (const orderId of params.order_ids) {
    const tracking = params.tracking_map[orderId]?.trim() || null;
    const res = await updateOrderStatusTx({
      order_id: orderId,
      new_status: "DISPATCHED",
      actor_id: params.actor_id,
      actor_name: params.actor_name,
      actor_role: params.actor_role,
      notes: params.notes?.trim() || "Marked dispatched from Courier Dispatch",
      tracking_number: tracking,
    });
    updated.push(res);
  }
  return updated;
}

export async function getStaffCount(): Promise<number> {
  await connectToDatabase();
  return prisma.staffUser.count();
}

export interface BulkImportOrderEntry {
  rowNumber: number;
  order_number?: string | null;
  order_source: OrderSource;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  city: string;
  district: string;
  product_code: string;
  product_name?: string | null;
  size: OrderSize;
  custom_size_details?: string | null;
  colour?: string | null;
  quantity: number;
  items: OrderItemRecord[];
  product_subtotal: number;
  discount: number;
  delivery_fee: number;
  amount_paid: number;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  payment_reference?: string | null;
  order_date: string;
  expected_dispatch_date: string;
  courier_name?: string | null;
  tracking_number?: string | null;
  initial_status: OrderStatus;
  return_reason?: string | null;
  return_date?: string | null;
  notes?: string | null;
}

export interface BulkImportOrderOutcome {
  rowNumber: number;
  order_number: string;
  customer_name: string;
  itemCount: number;
  order_status: OrderStatus;
  outcome: "imported" | "duplicate" | "failed";
  message: string;
}

/**
 * High-speed batched PostgreSQL persistence for Excel bulk order imports.
 */
export async function bulkCreateOrdersBatch(params: {
  orders: BulkImportOrderEntry[];
  actor_id: string | null;
  actor_name: string;
  actor_role: StaffRole;
}): Promise<{
  importedCount: number;
  duplicateCount: number;
  failedCount: number;
  statusBreakdown: Record<string, number>;
  stockSummary: StockSyncResult;
  results: BulkImportOrderOutcome[];
}> {
  if (!canCreateOrders(params.actor_role)) {
    throw new Error("Permission denied: your role cannot create orders.");
  }

  await connectToDatabase();
  const settings = await getOrCreateSystemSettings();
  const todayLk = getColomboDateString();
  const now = new Date();
  const prefix = settings.order_prefix || "YES-";

  const statusBreakdown: Record<string, number> = {
    CONFIRMED: 0,
    PROCESSING: 0,
    DELIVERED: 0,
    RETURNED: 0,
    OTHER: 0,
  };
  const results: BulkImportOrderOutcome[] = [];

  if (params.orders.length === 0) {
    return {
      importedCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      statusBreakdown,
      stockSummary: { allocatedUnits: 0, shortageUnits: 0, releasedUnits: 0 },
      results,
    };
  }

  // 1. Check existing Order IDs in DB cleanly
  const candidateNumbers = Array.from(
    new Set(
      params.orders
        .map((o) => o.order_number?.trim() || "")
        .filter(Boolean)
    )
  );
  const existingOrderUpper = new Set<string>();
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
      existingOrderUpper.add(String(d.order_number).trim().toUpperCase());
    }
  }

  // 2. Load all matching customers and couriers once
  const normalizedPhoneMap = new Map<string, string>();
  const uniquePhones = new Set<string>();
  for (const entry of params.orders) {
    const p = normalizeSriLankanPhone(entry.customer_phone);
    normalizedPhoneMap.set(`${entry.rowNumber}:${entry.customer_phone}`, p);
    if (isValidSriLankanPhone(p)) {
      uniquePhones.add(p);
    }
  }

  const [existingCustomerDocs, courierDocs] = await Promise.all([
    uniquePhones.size > 0
      ? prisma.customer.findMany({
          where: { phone: { in: Array.from(uniquePhones) } },
          include: { addresses: true },
        })
      : Promise.resolve([]),
    prisma.courierCompany.findMany({ select: { id: true, name: true } }),
  ]);

  const customerByPhone = new Map<
    string,
    {
      id: string;
      full_name: string;
      phone: string;
      addresses: Array<{
        id: string;
        customer_id: string;
        label: string;
        address_line: string;
        city: string;
        district: string;
        is_default: boolean;
      }>;
      isNew: boolean;
    }
  >();

  for (const c of existingCustomerDocs) {
    customerByPhone.set(String(c.phone), {
      id: c.id,
      full_name: c.full_name,
      phone: c.phone,
      addresses: c.addresses.map((a) => ({
        id: a.id,
        customer_id: a.customer_id,
        label: a.label,
        address_line: a.address_line,
        city: a.city,
        district: a.district,
        is_default: a.is_default,
      })),
      isNew: false,
    });
  }

  const courierByLowerName = new Map<string, { id: string; name: string }>();
  for (const c of courierDocs) {
    courierByLowerName.set(String(c.name).trim().toLowerCase(), {
      id: c.id,
      name: c.name,
    });
  }

  // 3. Validate entries, separate duplicates/failures, allocate auto Order IDs
  let duplicateCount = 0;
  let failedCount = 0;
  const seenInBatch = new Set<string>();
  let autoIdNeeded = 0;

  interface PreparedOrderItem {
    entry: BulkImportOrderEntry;
    normPhone: string;
    explicitOrderNum: string | null;
  }
  const validPrepared: PreparedOrderItem[] = [];

  for (const entry of params.orders) {
    const normPhone =
      normalizedPhoneMap.get(`${entry.rowNumber}:${entry.customer_phone}`) ||
      normalizeSriLankanPhone(entry.customer_phone);

    if (!isValidSriLankanPhone(normPhone)) {
      failedCount += 1;
      results.push({
        rowNumber: entry.rowNumber,
        order_number: entry.order_number?.trim() || "—",
        customer_name: entry.customer_name || "—",
        itemCount: entry.items.length || 1,
        order_status: entry.initial_status,
        outcome: "failed",
        message: "Invalid Sri Lankan contact number.",
      });
      continue;
    }

    const explicitOrderNum = entry.order_number?.trim() || null;
    if (explicitOrderNum) {
      const upper = explicitOrderNum.toUpperCase();
      if (existingOrderUpper.has(upper) || seenInBatch.has(upper)) {
        duplicateCount += 1;
        results.push({
          rowNumber: entry.rowNumber,
          order_number: explicitOrderNum,
          customer_name: entry.customer_name,
          itemCount: entry.items.length || 1,
          order_status: entry.initial_status,
          outcome: "duplicate",
          message: `Order ${explicitOrderNum} already exists.`,
        });
        continue;
      }
      seenInBatch.add(upper);
    } else {
      autoIdNeeded += 1;
    }

    validPrepared.push({ entry, normPhone, explicitOrderNum });
  }

  if (validPrepared.length === 0) {
    return {
      importedCount: 0,
      duplicateCount,
      failedCount,
      statusBreakdown,
      stockSummary: { allocatedUnits: 0, shortageUnits: 0, releasedUnits: 0 },
      results,
    };
  }

  // Reserve a block of unique auto Order IDs if needed
  const autoIdsQueue: string[] = [];
  if (autoIdNeeded > 0) {
    while (autoIdsQueue.length < autoIdNeeded) {
      const batchAsk = autoIdNeeded - autoIdsQueue.length;
      const counter = await prisma.counter.upsert({
        where: { id: "order_number" },
        create: { id: "order_number", seq: batchAsk },
        update: { seq: { increment: batchAsk } },
      });
      const startSeq = Number(counter.seq) - batchAsk + 1;
      const candidates = Array.from(
        { length: batchAsk },
        (_, i) => `${prefix}${String(startSeq + i).padStart(6, "0")}`
      );
      const collisions = await prisma.order.findMany({
        where: { order_number: { in: candidates } },
        select: { order_number: true },
      });
      const collisionSet = new Set(collisions.map((d) => String(d.order_number)));
      for (const c of candidates) {
        if (!collisionSet.has(c) && !seenInBatch.has(c.toUpperCase())) {
          autoIdsQueue.push(c);
          seenInBatch.add(c.toUpperCase());
        }
      }
    }
  }

  // 4. Prepare Customer upserts and Order/Item/History/Return/Payment rows
  const newCustomersToInsert: Prisma.CustomerCreateManyInput[] = [];
  const newAddressesToInsert: Prisma.CustomerAddressCreateManyInput[] = [];
  const touchedCustomerIds = new Set<string>();
  const customerLatestName = new Map<string, string>();

  const preparedDocs: Array<{
    entry: BulkImportOrderEntry;
    orderId: string;
    orderNumber: string;
    customerId: string;
    orderRow: Prisma.OrderCreateManyInput;
    itemRows: Prisma.OrderItemCreateManyInput[];
    historyRow: Prisma.OrderStatusHistoryCreateManyInput;
    returnRow: Prisma.ReturnRecordCreateManyInput | null;
    paymentRow: Prisma.PaymentTransactionCreateManyInput | null;
  }> = [];

  for (const { entry, normPhone, explicitOrderNum } of validPrepared) {
    let customer = customerByPhone.get(normPhone);
    let addressId: string | null = null;
    const cleanAddr = entry.delivery_address.trim();
    const cleanCity = entry.city.trim() || "Colombo";
    const cleanDistrict = entry.district.trim() || "Colombo";

    if (!customer) {
      const custId = crypto.randomUUID();
      addressId = crypto.randomUUID();
      const addrObj = {
        id: addressId,
        customer_id: custId,
        label: "Primary",
        address_line: cleanAddr,
        city: cleanCity,
        district: cleanDistrict,
        is_default: true,
      };
      customer = {
        id: custId,
        full_name: entry.customer_name.trim(),
        phone: normPhone,
        addresses: [addrObj],
        isNew: true,
      };
      customerByPhone.set(normPhone, customer);
      newCustomersToInsert.push({
        id: custId,
        full_name: customer.full_name,
        phone: normPhone,
        total_orders: 0,
        total_purchase_value: 0,
        last_order_at: now,
        created_by: params.actor_id,
      });
      newAddressesToInsert.push(addrObj);
    } else {
      const existingAddr = customer.addresses.find(
        (a) =>
          a.address_line.toLowerCase() === cleanAddr.toLowerCase() &&
          a.city.toLowerCase() === cleanCity.toLowerCase() &&
          a.district.toLowerCase() === cleanDistrict.toLowerCase()
      );
      if (existingAddr) {
        addressId = existingAddr.id;
      } else {
        addressId = crypto.randomUUID();
        const isFirst = customer.addresses.length === 0;
        const addrObj = {
          id: addressId,
          customer_id: customer.id,
          label: isFirst ? "Primary" : `Delivery #${customer.addresses.length + 1}`,
          address_line: cleanAddr,
          city: cleanCity,
          district: cleanDistrict,
          is_default: isFirst,
        };
        customer.addresses.push(addrObj);
        newAddressesToInsert.push(addrObj);
      }
    }

    touchedCustomerIds.add(customer.id);
    customerLatestName.set(customer.id, entry.customer_name.trim());

    const fin = calculateOrderFinancials({
      productSubtotal: entry.product_subtotal,
      discount: entry.discount,
      deliveryFee: entry.delivery_fee,
      amountPaid: entry.amount_paid,
      paymentMethod: entry.payment_method,
      paymentStatus: entry.payment_status,
    });

    const orderId = crypto.randomUUID();
    const orderNumber = explicitOrderNum || autoIdsQueue.shift()!;

    const rawCourierName = entry.courier_name?.trim() || null;
    const matchedCourier = rawCourierName
      ? courierByLowerName.get(rawCourierName.toLowerCase())
      : undefined;
    const courierId = matchedCourier ? matchedCourier.id : null;
    const courierName = matchedCourier ? matchedCourier.name : rawCourierName;

    const normalizedItems: OrderItemRecord[] =
      entry.items.length > 0
        ? entry.items.map((item) => ({
            id: item.id || crypto.randomUUID(),
            product_code: item.product_code.trim(),
            product_name: item.product_name.trim(),
            size: item.size,
            size_label: item.size_label ?? null,
            colour: item.colour?.trim() || null,
            quantity: Math.max(1, item.quantity),
            unit_price: Math.max(0, Number(item.unit_price || 0)),
            line_total: Math.max(0, Number(item.line_total || 0)),
          }))
        : [
            {
              id: crypto.randomUUID(),
              product_code: entry.product_code.trim().toUpperCase(),
              product_name: entry.product_name?.trim() || entry.product_code.trim(),
              size: entry.size,
              size_label: entry.custom_size_details?.trim() || entry.size,
              colour: entry.colour?.trim() || null,
              quantity: Math.max(1, entry.quantity),
              unit_price:
                entry.quantity > 0
                  ? Math.round((fin.productSubtotal / entry.quantity) * 100) / 100
                  : fin.productSubtotal,
              line_total: fin.productSubtotal,
            },
          ];

    const totalQty = normalizedItems.reduce((sum, item) => sum + item.quantity, 0);
    const primaryColour =
      entry.colour?.trim() ||
      Array.from(
        new Set(normalizedItems.map((i) => i.colour).filter(Boolean) as string[])
      ).join(", ") ||
      null;

    const initialStatus = entry.initial_status;
    const orderRow: Prisma.OrderCreateManyInput = {
      id: orderId,
      order_number: orderNumber,
      submission_token: null,
      order_source: entry.order_source || "whatsapp",
      intake_type: "manual",
      external_order_id: null,
      customer_id: customer.id,
      customer_address_id: addressId,
      customer_name: entry.customer_name.trim(),
      customer_phone: normPhone,
      delivery_address: cleanAddr,
      city: cleanCity,
      district: cleanDistrict,
      product_code: entry.product_code.trim().toUpperCase(),
      product_name: entry.product_name?.trim() || null,
      size: entry.size,
      custom_size_details: entry.custom_size_details?.trim() || null,
      colour: primaryColour,
      quantity: totalQty,
      product_subtotal: fin.productSubtotal,
      discount: fin.discount,
      delivery_fee: fin.deliveryFee,
      grand_total: fin.grandTotal,
      amount_paid: fin.amountPaid,
      outstanding_balance: fin.outstandingBalance,
      cod_collection_amount: fin.codCollectionAmount,
      payment_method: entry.payment_method,
      payment_status: entry.payment_status,
      payment_reference: entry.payment_reference?.trim() || null,
      payment_proof_url: null,
      payment_confirmation_date: entry.payment_status === "PAID" ? now : null,
      payment_confirmed_by: entry.payment_status === "PAID" ? params.actor_id : null,
      order_status: initialStatus,
      order_date: entry.order_date || todayLk,
      expected_dispatch_date: entry.expected_dispatch_date || entry.order_date || todayLk,
      courier_id: courierId,
      courier_name: courierName,
      tracking_number: entry.tracking_number?.trim() || null,
      dispatched_at: ["DISPATCHED", "DELIVERED", "RETURNED"].includes(initialStatus)
        ? now
        : null,
      delivered_at: initialStatus === "DELIVERED" ? now : null,
      returned_at: initialStatus === "RETURNED" ? now : null,
      cancelled_at: initialStatus === "CANCELLED" ? now : null,
      notes: entry.notes?.trim() || null,
      created_by: params.actor_id,
      updated_by: params.actor_id,
    };

    const itemRows: Prisma.OrderItemCreateManyInput[] = normalizedItems.map((it) => ({
      id: it.id,
      order_id: orderId,
      product_code: it.product_code,
      product_name: it.product_name,
      size: it.size,
      size_label: it.size_label ?? null,
      colour: it.colour ?? null,
      quantity: it.quantity,
      unit_price: it.unit_price,
      line_total: it.line_total,
    }));

    const historyRow: Prisma.OrderStatusHistoryCreateManyInput = {
      order_id: orderId,
      previous_status: null,
      new_status: initialStatus,
      is_restore: false,
      notes: `Imported from Excel (${initialStatus})`,
      changed_by: params.actor_id,
      changed_by_name: params.actor_name,
      changed_by_role: params.actor_role,
      changed_at: now,
    };

    const returnRow: Prisma.ReturnRecordCreateManyInput | null =
      initialStatus === "RETURNED"
        ? {
            order_id: orderId,
            return_reason: entry.return_reason?.trim() || "Imported as Returned",
            return_date: entry.return_date || entry.order_date || todayLk,
            return_notes: entry.notes?.trim() || null,
            courier_id: courierId,
            courier_name: courierName,
            is_active: true,
            recorded_by: params.actor_id,
            created_at: now,
          }
        : null;

    const paymentRow: Prisma.PaymentTransactionCreateManyInput | null =
      fin.amountPaid > 0
        ? {
            order_id: orderId,
            amount: fin.amountPaid,
            transaction_type: "PAYMENT",
            payment_method: entry.payment_method,
            payment_status_after: entry.payment_status,
            reference_number: entry.payment_reference?.trim() || null,
            proof_url: null,
            notes: "Initial payment imported from Excel",
            recorded_by: params.actor_id,
            recorded_by_name: params.actor_name,
            confirmed_by: entry.payment_status === "PAID" ? params.actor_id : null,
            transaction_date: now,
          }
        : null;

    preparedDocs.push({
      entry,
      orderId,
      orderNumber,
      customerId: customer.id,
      orderRow,
      itemRows,
      historyRow,
      returnRow,
      paymentRow,
    });
  }

  // 5. Execute bulk writes cleanly
  if (newCustomersToInsert.length > 0) {
    await prisma.customer.createMany({
      data: newCustomersToInsert,
      skipDuplicates: true,
    });
  }

  // Ensure we use the actual customer IDs in DB if skipDuplicates ignored a concurrent phone insert
  const existingAfterInsert = await prisma.customer.findMany({
    where: { phone: { in: Array.from(uniquePhones) } },
    select: { id: true, phone: true },
  });
  const canonicalCustIdByPhone = new Map(
    existingAfterInsert.map((c) => [c.phone, c.id])
  );
  for (const p of preparedDocs) {
    const normPhone =
      normalizedPhoneMap.get(`${p.entry.rowNumber}:${p.entry.customer_phone}`) ||
      normalizeSriLankanPhone(p.entry.customer_phone);
    const canonicalId = canonicalCustIdByPhone.get(normPhone);
    if (canonicalId && canonicalId !== p.customerId) {
      p.customerId = canonicalId;
      p.orderRow.customer_id = canonicalId;
      p.orderRow.customer_address_id = null;
    }
  }

  if (newAddressesToInsert.length > 0) {
    const validCustIds = new Set(existingAfterInsert.map((c) => c.id));
    const safeAddrs = newAddressesToInsert.filter((a) => validCustIds.has(a.customer_id));
    if (safeAddrs.length > 0) {
      await prisma.customerAddress.createMany({
        data: safeAddrs,
        skipDuplicates: true,
      });
    }
  }

  await prisma.order.createMany({
    data: preparedDocs.map((p) => p.orderRow),
    skipDuplicates: true,
  });

  const insertedOrderRows = await prisma.order.findMany({
    where: { id: { in: preparedDocs.map((p) => p.orderId) } },
    select: { id: true },
  });
  const insertedIdSet = new Set(insertedOrderRows.map((o) => o.id));
  const succeededPrepared = preparedDocs.filter((p) => insertedIdSet.has(p.orderId));

  const itemRows = succeededPrepared.flatMap((p) => p.itemRows);
  const historyRows = succeededPrepared.map((p) => p.historyRow);
  const returnRows = succeededPrepared
    .map((p) => p.returnRow)
    .filter((d): d is Prisma.ReturnRecordCreateManyInput => Boolean(d));
  const paymentRows = succeededPrepared
    .map((p) => p.paymentRow)
    .filter((d): d is Prisma.PaymentTransactionCreateManyInput => Boolean(d));

  await Promise.all([
    itemRows.length > 0
      ? prisma.orderItem.createMany({ data: itemRows, skipDuplicates: true })
      : Promise.resolve(),
    historyRows.length > 0
      ? prisma.orderStatusHistory.createMany({ data: historyRows, skipDuplicates: true })
      : Promise.resolve(),
    returnRows.length > 0
      ? prisma.returnRecord.createMany({ data: returnRows, skipDuplicates: true })
      : Promise.resolve(),
    paymentRows.length > 0
      ? prisma.paymentTransaction.createMany({ data: paymentRows, skipDuplicates: true })
      : Promise.resolve(),
  ]);

  // Refresh customer names and aggregate stats accurately for succeeded imports
  const succeededCustomerIds = Array.from(
    new Set(succeededPrepared.map((p) => p.customerId))
  );
  await Promise.all(
    succeededCustomerIds.map(async (custId) => {
      const latestName = customerLatestName.get(custId);
      if (latestName) {
        await prisma.customer.update({
          where: { id: custId },
          data: { full_name: latestName },
        });
      }
      await refreshCustomerStats(custId, prisma);
    })
  );

  let importedCount = 0;
  for (const p of preparedDocs) {
    if (!insertedIdSet.has(p.orderId)) {
      duplicateCount += 1;
      results.push({
        rowNumber: p.entry.rowNumber,
        order_number: p.orderNumber,
        customer_name: p.entry.customer_name,
        itemCount: p.entry.items.length || 1,
        order_status: p.entry.initial_status,
        outcome: "duplicate",
        message: `Order ${p.orderNumber} already exists in database`,
      });
      continue;
    }

    importedCount += 1;
    if (p.entry.initial_status in statusBreakdown) {
      statusBreakdown[p.entry.initial_status] += 1;
    } else {
      statusBreakdown.OTHER += 1;
    }
    results.push({
      rowNumber: p.entry.rowNumber,
      order_number: p.orderNumber,
      customer_name: p.entry.customer_name,
      itemCount: p.entry.items.length || 1,
      order_status: p.entry.initial_status,
      outcome: "imported",
      message: `Imported (${p.entry.items.length || 1} item(s)) into ${p.entry.initial_status}`,
    });
  }

  const stockSummary: StockSyncResult = {
    allocatedUnits: 0,
    shortageUnits: 0,
    releasedUnits: 0,
  };

  if (succeededPrepared.length > 0) {
    await prisma.$transaction(
      async (tx) => {
        for (const p of succeededPrepared) {
          const res = await syncOrderStockAndProductionTx(
            p.orderId,
            tx,
            { actor_id: params.actor_id, actor_name: params.actor_name },
            { isInitialCreation: true }
          );
          stockSummary.allocatedUnits += res.allocatedUnits;
          stockSummary.shortageUnits += res.shortageUnits;
          stockSummary.releasedUnits += res.releasedUnits;
        }
      },
      { maxWait: 10000, timeout: 60000 }
    );
  }

  if (importedCount > 0) {
    await prisma.staffActivityLog.create({
      data: {
        staff_id: params.actor_id,
        staff_name: params.actor_name,
        action_type: "ORDER_CREATED",
        entity_type: "order",
        description: `${params.actor_name} imported ${importedCount} order(s) from Excel`,
        metadata: { importedCount, statusBreakdown },
        created_at: now,
      },
    });
  }

  return {
    importedCount,
    duplicateCount,
    failedCount,
    statusBreakdown,
    stockSummary,
    results,
  };
}
