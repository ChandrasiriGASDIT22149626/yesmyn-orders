import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { requireApiStaff } from "@/lib/auth/session";
import { canCreateOrders } from "@/lib/auth/permissions";
import { isValidSriLankanPhone, normalizeSriLankanPhone } from "@/lib/utils/phone";
import type { Customer } from "@/types/database";

const createCustomerSchema = z.object({
  full_name: z.string().trim().min(2, "Customer name is required"),
  phone: z.string().trim().refine(isValidSriLankanPhone, "Invalid Sri Lankan phone number"),
  alt_phone: z.string().max(25).optional().nullable(),
  email: z.string().email().optional().or(z.literal("")).nullable(),
  notes: z.string().max(1000).optional().nullable(),
  address_line: z.string().trim().min(5).optional(),
  city: z.string().trim().min(2).optional(),
  district: z.string().trim().min(2).optional(),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  await connectToDatabase();
  const sp = request.nextUrl.searchParams;
  const search = (sp.get("search") ?? "").trim();
  const phoneLookup = (sp.get("phone") ?? "").trim();
  const page = Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1);
  const pageSize = Math.min(
    100,
    Math.max(1, Number.parseInt(sp.get("pageSize") ?? "25", 10) || 25)
  );

  let where: Prisma.CustomerWhereInput = {};
  if (phoneLookup) {
    const norm = normalizeSriLankanPhone(phoneLookup);
    const digitsOnly = phoneLookup.replace(/[^0-9]/g, "");
    if (norm.length >= 3 || digitsOnly.length >= 3) {
      const orConds: Prisma.CustomerWhereInput[] = [];
      if (norm) orConds.push({ phone: { contains: norm, mode: "insensitive" } });
      if (digitsOnly) orConds.push({ phone: { contains: digitsOnly, mode: "insensitive" } });
      where = { OR: orConds };
    }
  } else if (search) {
    const normSearch = normalizeSriLankanPhone(search);
    where = {
      OR: [
        { full_name: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
        { phone: { contains: normSearch, mode: "insensitive" } },
      ],
    };
  }

  const [docs, totalCount] = await Promise.all([
    prisma.customer.findMany({
      where,
      include: { addresses: true },
      orderBy: [{ last_order_at: "desc" }, { created_at: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.customer.count({ where }),
  ]);

  return NextResponse.json({
    customers: docs.map((d) => serializeDoc<Customer>(d)),
    totalCount,
    page,
    pageSize,
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canCreateOrders(auth.profile.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createCustomerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  await connectToDatabase();
  const v = parsed.data;
  const normPhone = normalizeSriLankanPhone(v.phone);

  const existing = await prisma.customer.findUnique({
    where: { phone: normPhone },
    include: { addresses: true },
  });
  if (existing) {
    return NextResponse.json(
      {
        error: "A customer with this phone number already exists.",
        customer: serializeDoc<Customer>(existing),
      },
      { status: 409 }
    );
  }

  const custId = crypto.randomUUID();
  const created = await prisma.customer.create({
    data: {
      id: custId,
      full_name: v.full_name,
      phone: normPhone,
      alt_phone: v.alt_phone ? normalizeSriLankanPhone(v.alt_phone) : null,
      email: v.email || null,
      notes: v.notes || null,
      created_by: auth.userId,
      addresses:
        v.address_line && v.city && v.district
          ? {
              create: {
                id: crypto.randomUUID(),
                label: "Primary",
                address_line: v.address_line,
                city: v.city,
                district: v.district,
                is_default: true,
              },
            }
          : undefined,
    },
    include: { addresses: true },
  });

  return NextResponse.json(
    { customer: serializeDoc<Customer>(created) },
    { status: 201 }
  );
}
