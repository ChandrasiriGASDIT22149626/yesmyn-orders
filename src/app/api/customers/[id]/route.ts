import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { connectToDatabase, serializeDoc } from "@/lib/db/mongodb";
import { CustomerModel, OrderModel } from "@/lib/db/models";
import { requireApiStaff } from "@/lib/auth/session";
import { canCreateOrders } from "@/lib/auth/permissions";
import type { Customer, OrderRecord } from "@/types/database";

const updateCustomerSchema = z.object({
  full_name: z.string().trim().min(2).optional(),
  alt_phone: z.string().max(25).optional().nullable(),
  email: z.string().email().optional().or(z.literal("")).nullable(),
  notes: z.string().max(1000).optional().nullable(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  await connectToDatabase();

  const [customerDoc, orderDocs] = await Promise.all([
    CustomerModel.findById(id).lean(),
    OrderModel.find({ customer_id: id }).sort({ created_at: -1 }).limit(50).lean(),
  ]);

  if (!customerDoc) {
    return NextResponse.json({ error: "Customer not found." }, { status: 404 });
  }

  return NextResponse.json({
    customer: serializeDoc<Customer>(customerDoc),
    orders: orderDocs.map((o) => serializeDoc<OrderRecord>(o)),
  });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canCreateOrders(auth.profile.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = updateCustomerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed" }, { status: 422 });
  }

  await connectToDatabase();
  const updateFields: Record<string, unknown> = {};
  if (parsed.data.full_name) updateFields.full_name = parsed.data.full_name;
  if (parsed.data.alt_phone !== undefined) updateFields.alt_phone = parsed.data.alt_phone;
  if (parsed.data.email !== undefined) updateFields.email = parsed.data.email || null;
  if (parsed.data.notes !== undefined) updateFields.notes = parsed.data.notes;

  const updated = await CustomerModel.findByIdAndUpdate(
    id,
    { $set: updateFields },
    { new: true }
  ).lean();

  if (!updated) {
    return NextResponse.json({ error: "Customer not found." }, { status: 404 });
  }

  return NextResponse.json({ customer: serializeDoc<Customer>(updated) });
}
