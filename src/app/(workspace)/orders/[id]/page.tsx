import React from "react";
import { notFound } from "next/navigation";
import { requireStaffPageSession } from "@/lib/auth/session";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { OrderDetailClient } from "@/components/orders/order-detail-client";
import type {
  CourierCompany,
  OrderRecord,
  OrderStatusHistoryItem,
  PaymentTransaction,
  ReturnRecord,
  StaffRole,
} from "@/types/database";

export const dynamic = "force-dynamic";

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edit?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { profile, settings } = await requireStaffPageSession();
  await connectToDatabase();

  const orderDoc = await prisma.order.findUnique({
    where: { id },
    include: { items: true },
  });
  if (!orderDoc) {
    notFound();
  }
  const order = serializeDoc<OrderRecord>(orderDoc);

  if (
    profile.role === "delivery_manager" &&
    !["READY_TO_DISPATCH", "DISPATCHED", "DELIVERED", "RETURNED", "DELIVERY_FAILED"].includes(
      order.order_status
    )
  ) {
    notFound();
  }

  const [historyDocs, paymentDocs, returnDocs, courierDocs] = await Promise.all([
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
    prisma.courierCompany.findMany({
      orderBy: { name: "asc" },
    }),
  ]);

  const history: OrderStatusHistoryItem[] = historyDocs.map((h) => {
    const ser = serializeDoc<OrderStatusHistoryItem>(h);
    return {
      ...ser,
      changer_profile: h.changed_by_name
        ? {
            full_name: String(h.changed_by_name),
            role: (h.changed_by_role ?? "order_staff") as StaffRole,
          }
        : null,
    };
  });

  const payments: PaymentTransaction[] = paymentDocs.map((p) => {
    const ser = serializeDoc<PaymentTransaction>(p);
    return {
      ...ser,
      recorder_profile: p.recorded_by_name
        ? { full_name: String(p.recorded_by_name) }
        : null,
    };
  });

  return (
    <OrderDetailClient
      initialOrder={order}
      initialHistory={history}
      initialPayments={payments}
      initialReturns={returnDocs.map((r) => serializeDoc<ReturnRecord>(r))}
      couriers={courierDocs.map((c) => serializeDoc<CourierCompany>(c))}
      role={profile.role}
      allowSupervisorPaymentConfirm={settings.allow_supervisor_payment_confirm}
      defaultDeliveryFee={Number(settings.default_delivery_fee ?? 350)}
      initialEditMode={sp.edit === "1"}
    />
  );
}
