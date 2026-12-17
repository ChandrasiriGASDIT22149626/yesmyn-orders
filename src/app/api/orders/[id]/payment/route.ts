import { NextResponse, type NextRequest } from "next/server";
import { requireApiStaff } from "@/lib/auth/session";
import { canConfirmOrManagePayments } from "@/lib/auth/permissions";
import { paymentRecordSchema } from "@/lib/validations/schemas";
import { recordOrderPaymentTx } from "@/lib/db/services";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (
    !canConfirmOrManagePayments(
      auth.profile.role,
      auth.settings.allow_supervisor_payment_confirm
    )
  ) {
    return NextResponse.json(
      { error: "Forbidden: only authorized Admin/Supervisor staff can manage payments." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = paymentRecordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const v = parsed.data;
  try {
    const updated = await recordOrderPaymentTx({
      order_id: id,
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
      amount: v.amount,
      transaction_type: v.transaction_type,
      payment_method: v.payment_method,
      new_payment_status: v.payment_status,
      reference_number: v.reference_number || null,
      proof_url: v.proof_url || null,
      notes: v.notes || null,
      confirm_payment: v.confirm_payment,
    });
    return NextResponse.json({ order: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Payment recording failed" },
      { status: 400 }
    );
  }
}
