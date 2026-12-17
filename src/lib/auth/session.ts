import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { connectToDatabase, getMongoConfig, serializeDoc } from "@/lib/db/mongodb";
import { StaffUserModel, SystemSettingsModel } from "@/lib/db/models";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/jwt";
import { getDefaultHomeRoute } from "@/lib/auth/permissions";
import type { StaffProfile, StaffRole, SystemSettings } from "@/types/database";

export interface AuthenticatedStaffContext {
  userId: string;
  profile: StaffProfile;
  settings: SystemSettings;
}

const DEFAULT_SETTINGS: SystemSettings = {
  id: 1,
  business_name: "YESMYN",
  business_phone: null,
  business_address: null,
  currency_code: "LKR",
  timezone: "Asia/Colombo",
  order_prefix: "YES-",
  default_delivery_fee: 350,
  allow_supervisor_payment_confirm: true,
  website_integration_enabled: true,
  updated_by: null,
  updated_at: new Date().toISOString(),
};

export async function getOrCreateSystemSettings(): Promise<SystemSettings> {
  await connectToDatabase();
  const doc = await SystemSettingsModel.findByIdAndUpdate(
    "singleton",
    {
      $setOnInsert: {
        _id: "singleton",
        business_name: "YESMYN",
        currency_code: "LKR",
        timezone: "Asia/Colombo",
        order_prefix: "YES-",
        default_delivery_fee: 350,
        allow_supervisor_payment_confirm: true,
        website_integration_enabled: true,
      },
    },
    { upsert: true, new: true }
  ).lean();

  if (!doc) return DEFAULT_SETTINGS;
  return {
    ...DEFAULT_SETTINGS,
    ...serializeDoc<Record<string, unknown>>(doc),
    id: 1,
  } as SystemSettings;
}

export async function getAuthenticatedStaff(): Promise<AuthenticatedStaffContext | null> {
  if (!getMongoConfig().isConfigured) return null;

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const jwt = await verifySessionToken(token);
  if (!jwt) return null;

  await connectToDatabase();
  const userDoc = await StaffUserModel.findById(jwt.sub).lean();
  if (!userDoc) return null;

  const profile = serializeDoc<StaffProfile>(userDoc);
  const settings = await getOrCreateSystemSettings();

  return {
    userId: profile.id,
    profile,
    settings,
  };
}

export async function requireStaffPageSession(
  allowedRoles?: StaffRole[]
): Promise<AuthenticatedStaffContext> {
  if (!getMongoConfig().isConfigured) {
    redirect("/setup");
  }

  await connectToDatabase();
  const staffCount = await StaffUserModel.countDocuments();
  if (staffCount === 0) {
    redirect("/setup");
  }

  const session = await getAuthenticatedStaff();
  if (!session) {
    redirect("/login");
  }

  if (!session.profile.is_active) {
    redirect("/inactive");
  }

  if (allowedRoles && !allowedRoles.includes(session.profile.role)) {
    redirect(getDefaultHomeRoute(session.profile.role));
  }

  return session;
}

export async function requireApiStaff(allowedRoles?: StaffRole[]): Promise<
  | {
      ok: true;
      userId: string;
      profile: StaffProfile;
      settings: SystemSettings;
    }
  | { ok: false; response: NextResponse }
> {
  if (!getMongoConfig().isConfigured) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "MONGODB_URI is not configured on the server." },
        { status: 503 }
      ),
    };
  }

  const session = await getAuthenticatedStaff();
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  if (!session.profile.is_active) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Account is deactivated. Contact your Administrator." },
        { status: 403 }
      ),
    };
  }

  if (allowedRoles && !allowedRoles.includes(session.profile.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Forbidden: insufficient role permissions." },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    userId: session.userId,
    profile: session.profile,
    settings: session.settings,
  };
}
