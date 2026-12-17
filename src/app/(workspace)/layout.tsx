import React from "react";
import { requireStaffPageSession } from "@/lib/auth/session";
import { AppShell } from "@/components/layout/app-shell";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { profile, settings } = await requireStaffPageSession();

  return (
    <AppShell profile={profile} businessName={settings.business_name}>
      {children}
    </AppShell>
  );
}
