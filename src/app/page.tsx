import { redirect } from "next/navigation";
import { requireStaffPageSession } from "@/lib/auth/session";
import { getDefaultHomeRoute } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { profile } = await requireStaffPageSession();
  redirect(getDefaultHomeRoute(profile.role));
}
