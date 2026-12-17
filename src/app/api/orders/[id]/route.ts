import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { deleteOrderTx, updateOrderDetailsTx } from "@/lib/db/services";
import { requireApiStaff } from "@/lib/auth/session";
import { canDeleteOrders, canEditOrderDetails } from "@/lib/auth/permissions";
import { orderCrudUpdateSchema } from "@/lib/validations/schemas";
import { normalizeSriLankanPhone } from "@/lib/utils/phone";
import type { OrderItemRecord, OrderRecord } from "@/types/database";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  await connectToDatabase();

  const orderDoc = await prisma.order.findUnique({
    where: { id },
    include: { items: true },
  });
  if (!orderDoc) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }

  const order = serializeDoc<OrderRecord>(orderDoc);
  if (
    auth.profile.role === "delivery_manager" &&
    !["READY_TO_DISPATCH", "DISPATCHED", "DELIVERED", "RETURNED", "DELIVERY_FAILED"].includes(
      order.order_status
    )
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const [historyDocs, paymentDocs, returnDocs] = await Promise.all([
    prisma.orderStatusHistory.findMany({
      where: { order_id: id },
      orderBy: { changed_at: "desc" },
    }),
    prisma.paymentTransaction.findMany({
      where: { order_id: id },
      orderBy: { transaction_date: "desc" },
    }),
    prisma.returnRecord.findMany({
      where: { order_id: id },
      orderBy: { created_at: "desc" },
    }),
  ]);

  return NextResponse.json({
    order,
    statusHistory: historyDocs.map((h) => {
      const ser = serializeDoc<Record<string, unknown>>(h);
      return {
        ...ser,
        changer_profile: h.changed_by_name
          ? { full_name: h.changed_by_name, role: h.changed_by_role ?? "order_staff" }
          : null,
      };
    }),
    paymentTransactions: paymentDocs.map((p) => {
      const ser = serializeDoc<Record<string, unknown>>(p);
      return {
        ...ser,
        recorder_profile: p.recorded_by_name
          ? { full_name: p.recorded_by_name }
          : null,
      };
    }),
    returnRecords: returnDocs.map((r) => serializeDoc(r)),
  });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canEditOrderDetails(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: your role cannot edit order details." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = orderCrudUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const v = parsed.data;
  const mappedItems: OrderItemRecord[] | undefined = v.items
    ? v.items.map((item) => ({
        id: item.id || crypto.randomUUID(),
        product_code: item.product_code?.trim() || "",
        product_name: item.product_name.trim(),
        size: item.size,
        size_label: item.size_label?.trim() || null,
        colour: item.colour?.trim() || null,
        quantity: item.quantity,
        unit_price: item.unit_price,
        line_total: Math.round(item.quantity * item.unit_price * 100) / 100,
      }))
    : undefined;

  try {
    const updated = await updateOrderDetailsTx({
      order_id: id,
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
      order_number: v.order_number ?? null,
      order_source: v.order_source,
      customer_name: v.customer_name,
      customer_phone: normalizeSriLankanPhone(v.customer_phone),
      delivery_address: v.delivery_address,
      city: v.city || undefined,
      district: v.district || undefined,
      product_code: v.product_code || undefined,
      product_name: v.product_name ?? undefined,
      size: v.size,
      custom_size_details: v.custom_size_details ?? undefined,
      colour: v.colour ?? undefined,
      quantity: v.quantity,
      items: mappedItems,
      product_subtotal: v.product_subtotal,
      discount: v.discount,
      delivery_fee: v.delivery_fee,
      grand_total: v.grand_total,
      payment_method: v.payment_method,
      payment_status: v.payment_status,
      order_date: v.order_date,
      expected_dispatch_date: v.expected_dispatch_date,
      courier_id: v.courier_id !== undefined ? v.courier_id || null : undefined,
      courier_name: v.courier_name !== undefined ? v.courier_name || null : undefined,
      tracking_number:
        v.tracking_number !== undefined ? v.tracking_number || null : undefined,
      courier_reference_number:
        v.courier_reference_number !== undefined
          ? v.courier_reference_number || null
          : undefined,
      order_status: v.order_status,
      return_reason: v.return_reason || null,
      notes: v.notes !== undefined ? v.notes || null : undefined,
    });

    return NextResponse.json({ order: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Update failed";
    const status = msg.toLowerCase().includes("permission denied")
      ? 403
      : msg.toLowerCase().includes("already exists")
        ? 409
        : msg.toLowerCase().includes("not found")
          ? 404
          : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canDeleteOrders(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: your role cannot delete orders." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  try {
    const result = await deleteOrderTx({
      order_id: id,
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
    });
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Delete failed";
    const status = msg.toLowerCase().includes("not found")
      ? 404
      : msg.toLowerCase().includes("permission denied")
        ? 403
        : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
