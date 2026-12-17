import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { connectToDatabase, getDatabaseConfig, prisma } from "@/lib/db/prisma";
import { createOrderTx } from "@/lib/db/services";
import { getOrCreateSystemSettings } from "@/lib/auth/session";
import { getColomboDateString } from "@/lib/utils/date";
import { isValidSriLankanPhone, normalizeSriLankanPhone } from "@/lib/utils/phone";

const websiteOrderWebhookSchema = z.object({
  external_order_id: z.string().trim().min(1, "external_order_id is required").max(120),
  order_source: z.enum(["website", "other"]).default("website"),
  customer_name: z.string().trim().min(2, "customer_name is required"),
  customer_phone: z
    .string()
    .trim()
    .refine(isValidSriLankanPhone, "Invalid Sri Lankan phone number"),
  delivery_address: z.string().trim().min(5, "delivery_address is required"),
  city: z.string().trim().min(2, "city is required"),
  district: z.string().trim().min(2, "district is required"),
  product_code: z.string().trim().min(1, "product_code is required"),
  product_name: z.string().max(160).optional().nullable(),
  size: z.enum(["XS", "S", "M", "L", "XL", "XXL", "Custom"]).default("M"),
  custom_size_details: z.string().max(250).optional().nullable(),
  quantity: z.coerce.number().int().min(1).default(1),
  product_subtotal: z.coerce.number().min(0),
  discount: z.coerce.number().min(0).default(0),
  delivery_fee: z.coerce.number().min(0).default(0),
  amount_paid: z.coerce.number().min(0).default(0),
  payment_method: z.enum(["COD", "BANK_TRANSFER", "CASH", "OTHER"]).default("COD"),
  payment_status: z
    .enum(["PAID", "UNPAID", "PARTIALLY_PAID", "VERIFICATION_PENDING", "REFUNDED"])
    .default("UNPAID"),
  payment_reference: z.string().max(120).optional().nullable(),
  payment_proof_url: z.string().max(500).optional().nullable(),
  order_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  expected_dispatch_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  notes: z.string().max(2000).optional().nullable(),
});

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyWebhookAuth(request: NextRequest, rawBody: string, secret: string): boolean {
  const signatureHeader = request.headers.get("x-yesmyn-signature");
  if (signatureHeader) {
    const cleanSig = signatureHeader.replace(/^sha256=/i, "").trim().toLowerCase();
    const expectedHmac = crypto
      .createHmac("sha256", secret)
      .update(rawBody, "utf8")
      .digest("hex")
      .toLowerCase();
    if (timingSafeEquals(cleanSig, expectedHmac)) {
      return true;
    }
  }

  const apiKey = request.headers.get("x-api-key")?.trim();
  if (apiKey && timingSafeEquals(apiKey, secret)) {
    return true;
  }

  const authHeader = request.headers.get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token && timingSafeEquals(token, secret)) {
      return true;
    }
  }

  return false;
}

export async function POST(request: NextRequest) {
  if (!getDatabaseConfig().isConfigured) {
    return NextResponse.json(
      { error: "Server PostgreSQL configuration is incomplete." },
      { status: 503 }
    );
  }

  const secret = process.env.WEBSITE_WEBHOOK_SECRET ?? "";
  if (!secret || secret.includes("replace-with-a-long-random-secret-key")) {
    return NextResponse.json(
      { error: "WEBSITE_WEBHOOK_SECRET is not configured on the server." },
      { status: 503 }
    );
  }

  const rawBody = await request.text();
  if (!verifyWebhookAuth(request, rawBody, secret)) {
    return NextResponse.json({ error: "Invalid webhook credentials." }, { status: 401 });
  }

  const payloadHash = crypto.createHash("sha256").update(rawBody, "utf8").digest("hex");
  let parsedJson: Record<string, unknown>;
  try {
    parsedJson = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  await connectToDatabase();
  const settings = await getOrCreateSystemSettings();

  if (settings.website_integration_enabled === false) {
    return NextResponse.json(
      { error: "Website order integration is currently disabled in Settings." },
      { status: 403 }
    );
  }

  const parsed = websiteOrderWebhookSchema.safeParse(parsedJson);
  if (!parsed.success) {
    const extId =
      typeof parsedJson.external_order_id === "string"
        ? parsedJson.external_order_id
        : "unknown";
    await prisma.websiteOrderImport.create({
      data: {
        order_source: "website",
        external_order_id: extId,
        payload_hash: payloadHash,
        raw_payload: parsedJson as Prisma.InputJsonValue,
        import_status: "failed",
        error_message: parsed.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      },
    });

    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const data = parsed.data;
  const todayColombo = getColomboDateString();

  const existingOrder = await prisma.order.findFirst({
    where: {
      order_source: data.order_source,
      external_order_id: data.external_order_id,
    },
    select: { id: true, order_number: true },
  });

  if (existingOrder) {
    await prisma.websiteOrderImport.create({
      data: {
        order_source: data.order_source,
        external_order_id: data.external_order_id,
        payload_hash: payloadHash,
        raw_payload: parsedJson as Prisma.InputJsonValue,
        import_status: "duplicate",
        order_id: existingOrder.id,
        error_message: "Duplicate external_order_id skipped safely",
      },
    });

    return NextResponse.json(
      {
        status: "duplicate",
        message: "Order already imported; duplicate skipped.",
        order_id: existingOrder.id,
        order_number: existingOrder.order_number,
      },
      { status: 200 }
    );
  }

  try {
    const createdOrder = await createOrderTx({
      submission_token: null,
      order_source: data.order_source,
      intake_type: "auto_import",
      external_order_id: data.external_order_id,
      customer_id: null,
      customer_name: data.customer_name,
      customer_phone: normalizeSriLankanPhone(data.customer_phone),
      delivery_address: data.delivery_address,
      city: data.city,
      district: data.district,
      product_code: data.product_code,
      product_name: data.product_name ?? null,
      size: data.size,
      custom_size_details: data.custom_size_details ?? null,
      quantity: data.quantity,
      product_subtotal: data.product_subtotal,
      discount: data.discount,
      delivery_fee: data.delivery_fee ?? settings.default_delivery_fee ?? 0,
      amount_paid: data.amount_paid,
      payment_method: data.payment_method,
      payment_status: data.payment_status,
      payment_reference: data.payment_reference ?? null,
      payment_proof_url: data.payment_proof_url ?? null,
      order_date: data.order_date ?? todayColombo,
      expected_dispatch_date: data.expected_dispatch_date ?? todayColombo,
      courier_id: null,
      tracking_number: null,
      notes: data.notes ?? null,
      actor_id: null,
      actor_name: "Website Import API",
      bypass_role_check: true,
    });

    await prisma.websiteOrderImport.create({
      data: {
        order_source: data.order_source,
        external_order_id: data.external_order_id,
        payload_hash: payloadHash,
        raw_payload: parsedJson as Prisma.InputJsonValue,
        import_status: "imported",
        order_id: createdOrder.id,
      },
    });

    return NextResponse.json(
      {
        status: "imported",
        order_id: createdOrder.id,
        order_number: createdOrder.order_number,
        external_order_id: data.external_order_id,
      },
      { status: 201 }
    );
  } catch (err) {
    await prisma.websiteOrderImport.create({
      data: {
        order_source: data.order_source,
        external_order_id: data.external_order_id,
        payload_hash: payloadHash,
        raw_payload: parsedJson as Prisma.InputJsonValue,
        import_status: "failed",
        error_message: err instanceof Error ? err.message : "Unknown import error",
      },
    });

    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to import order" },
      { status: 500 }
    );
  }
}
