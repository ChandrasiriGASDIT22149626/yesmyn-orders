"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { ShieldAlert, LogOut } from "lucide-react";

export default function InactiveAccountPage() {
  const router = useRouter();

  async function handleSignOut() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#fafafa] px-4">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-zinc-950">
          Account Deactivated or Pending Setup
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-500">
          Your YESMYN staff account is currently inactive. Please contact your
          Administrator to enable access.
        </p>
        <button
          type="button"
          onClick={handleSignOut}
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-zinc-950 px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-800"
        >
          <LogOut className="h-4 w-4" />
          <span>Back to Sign In</span>
        </button>
      </div>
    </div>
  );
}
