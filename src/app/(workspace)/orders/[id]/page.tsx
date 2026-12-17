import React from "react";
import { notFound } from "next/navigation";
import { requireStaffPageSession } from "@/lib/auth/session";
import { connectToDatabase, serializeDoc } from "@/lib/db/mongodb";
import {
  CourierCompanyModel,
  OrderModel,
  OrderStatusHistoryModel,
  PaymentTransactionModel,
  ReturnRecordModel,
} from "@/lib/db/models";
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

  const orderDoc = await OrderModel.findById(id).lean();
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
    OrderStatusHistoryModel.find({ order_id: id }).sort({ changed_at: -1 }).lean(),
    PaymentTransactionModel.find({ order_id: id }).sort({ transaction_date: -1 }).lean(),
    ReturnRecordModel.find({ order_id: id }).sort({ created_at: -1 }).lean(),
    CourierCompanyModel.find({}).sort({ name: 1 }).lean(),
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
