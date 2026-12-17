import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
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
  const customerDoc = await prisma.customer.findUnique({
    where: { id },
    include: { addresses: true },
  });
  if (!customerDoc) {
    return NextResponse.json({ error: "Customer not found." }, { status: 404 });
  }

  const v = parsed.data;
  const newAddress = await prisma.$transaction(async (tx) => {
    if (v.is_default) {
      await tx.customerAddress.updateMany({
        where: { customer_id: id },
        data: { is_default: false },
      });
    }

    return tx.customerAddress.create({
      data: {
        id: crypto.randomUUID(),
        customer_id: id,
        label: v.label,
        address_line: v.address_line,
        city: v.city,
        district: v.district,
        is_default: v.is_default || customerDoc.addresses.length === 0,
      },
    });
  });

  return NextResponse.json(
    { address: serializeDoc<CustomerAddress>(newAddress) },
    { status: 201 }
  );
}
