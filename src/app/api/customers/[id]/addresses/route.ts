import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { connectToDatabase, serializeDoc } from "@/lib/db/mongodb";
import { CustomerModel } from "@/lib/db/models";
import { requireApiStaff } from "@/lib/auth/session";
import { canCreateOrders } from "@/lib/auth/permissions";
import type { CustomerAddress } from "@/types/database";

const addAddressSchema = z.object({
  label: z.string().trim().min(1).max(40).default("Delivery"),
  address_line: z.string().trim().min(5, "Address line is required"),
  city: z.string().trim().min(2, "City is required"),
  district: z.string().trim().min(2, "District is required"),
  is_default: z.boolean().default(false),
});

export async function POST(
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
  const parsed = addAddressSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  await connectToDatabase();
  const customerDoc = await CustomerModel.findById(id);
  if (!customerDoc) {
    return NextResponse.json({ error: "Customer not found." }, { status: 404 });
  }

  const v = parsed.data;
  if (v.is_default) {
    for (const addr of customerDoc.addresses) {
      addr.is_default = false;
    }
  }

  const now = new Date();
  const newAddress = {
    id: crypto.randomUUID(),
    customer_id: id,
    label: v.label,
    address_line: v.address_line,
    city: v.city,
    district: v.district,
    is_default: v.is_default || customerDoc.addresses.length === 0,
    created_at: now,
    updated_at: now,
  };

  customerDoc.addresses.push(newAddress);
  await customerDoc.save();

  return NextResponse.json(
    { address: serializeDoc<CustomerAddress>(newAddress) },
    { status: 201 }
  );
}
