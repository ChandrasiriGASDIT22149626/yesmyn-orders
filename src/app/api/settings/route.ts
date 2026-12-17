import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { getOrCreateSystemSettings, requireApiStaff } from "@/lib/auth/session";
import { canManageSettings } from "@/lib/auth/permissions";
import type { WebsiteOrderImport } from "@/types/database";

const settingsSchema = z.object({
  business_name: z.string().trim().min(2).max(120),
  business_phone: z.string().max(40).optional().nullable(),
  business_address: z.string().max(300).optional().nullable(),
  order_prefix: z.string().trim().min(2).max(12),
  default_delivery_fee: z.coerce.number().min(0),
  allow_supervisor_payment_confirm: z.boolean(),
  website_integration_enabled: z.boolean(),
});

export async function GET() {
  const auth = await requireApiStaff(["admin"]);
  if (!auth.ok) return auth.response;

  await connectToDatabase();
  const [settings, importDocs] = await Promise.all([
    getOrCreateSystemSettings(),
    prisma.websiteOrderImport.findMany({
      orderBy: { created_at: "desc" },
      take: 30,
    }),
  ]);

  return NextResponse.json({
    settings,
    webhookConfigured: Boolean(
      process.env.WEBSITE_WEBHOOK_SECRET &&
        !process.env.WEBSITE_WEBHOOK_SECRET.includes("replace-with-a-long-random-secret-key")
    ),
    recentImports: importDocs.map((d) => serializeDoc<WebsiteOrderImport>(d)),
  });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiStaff();
  if (!auth.ok) return auth.response;

  if (!canManageSettings(auth.profile.role)) {
    return NextResponse.json(
      { error: "Forbidden: only Admin can update system settings." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  await connectToDatabase();
  const v = parsed.data;
  const updated = await prisma.systemSettings.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      business_name: v.business_name,
      business_phone: v.business_phone || null,
      business_address: v.business_address || null,
      order_prefix: v.order_prefix.toUpperCase(),
      default_delivery_fee: v.default_delivery_fee,
      allow_supervisor_payment_confirm: v.allow_supervisor_payment_confirm,
      website_integration_enabled: v.website_integration_enabled,
      updated_by: auth.userId,
    },
    update: {
      business_name: v.business_name,
      business_phone: v.business_phone || null,
      business_address: v.business_address || null,
      order_prefix: v.order_prefix.toUpperCase(),
      default_delivery_fee: v.default_delivery_fee,
      allow_supervisor_payment_confirm: v.allow_supervisor_payment_confirm,
      website_integration_enabled: v.website_integration_enabled,
      updated_by: auth.userId,
    },
  });

  await prisma.staffActivityLog.create({
    data: {
      staff_id: auth.userId,
      staff_name: auth.profile.full_name,
      action_type: "SETTINGS_UPDATED",
      entity_type: "settings",
      description: `${auth.profile.full_name} updated YESMYN system settings`,
    },
  });

  return NextResponse.json({
    settings: { ...serializeDoc<Record<string, unknown>>(updated), id: 1 },
  });
}
