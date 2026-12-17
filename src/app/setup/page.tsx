"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

export default function SetupPage() {
  const router = useRouter();
  const [status, setStatus] = useState<{
    isConfigured: boolean;
    connected: boolean;
    staffCount: number;
    error?: string;
  } | null>(null);
  const [checking, setChecking] = useState(true);

  const [form, setForm] = useState({
    full_name: "",
    email: "",
    phone: "",
    password: "",
  });
  const [creating, setCreating] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const checkHealth = useCallback(async () => {
    setChecking(true);
    try {
      const res = await fetch("/api/auth/bootstrap", { cache: "no-store" });
      const json = await res.json();
      setStatus(json);
    } catch {
      setStatus({
        isConfigured: false,
        connected: false,
        staffCount: 0,
        error: "Unable to reach setup API.",
      });
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  async function handleBootstrap(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    setCreating(true);
    try {
      const res = await fetch("/api/auth/bootstrap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) {
        setSubmitError(json.error || "Could not create admin account.");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#fafafa] px-4 py-12">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-950 text-xs font-bold tracking-wider text-white">
              YM
            </div>
            <div>
              <h1 className="text-lg font-semibold text-zinc-950">
                YESMYN · MongoDB Setup
              </h1>
              <p className="text-xs text-zinc-500">
                Verify database connectivity and create the initial Admin user.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={checkHealth}
            disabled={checking}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
            <span>Re-check</span>
          </button>
        </div>

        <div className="mt-6 space-y-3">
          <div className="flex items-center justify-between rounded-xl border border-zinc-200 px-4 py-3 text-sm">
            <div className="flex items-center gap-2.5">
              <Database className="h-4 w-4 text-zinc-500" />
              <span>MongoDB Connection (`MONGODB_URI`)</span>
            </div>
            {checking ? (
              <span className="inline-flex items-center gap-1 text-xs text-zinc-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Checking...
              </span>
            ) : status?.connected ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Connected
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">
                <AlertCircle className="h-3.5 w-3.5" />
                Not Connected
              </span>
            )}
          </div>
        </div>

        {status?.error && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
            <div className="font-semibold">Connection Error Details:</div>
            <p className="mt-1 font-mono break-all">{status.error}</p>
            <p className="mt-2 text-amber-800">
              Tip: If using MongoDB Atlas, check <strong>Network Access</strong> in
              Atlas and ensure your current IP (or <code>0.0.0.0/0</code>) is allowed,
              and verify <code>MONGODB_URI</code> in <code>.env.local</code>.
            </p>
          </div>
        )}

        {status?.connected && status.staffCount === 0 && (
          <div className="mt-6 border-t border-zinc-100 pt-6">
            <div className="mb-4 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-zinc-800" />
              <h2 className="text-sm font-semibold text-zinc-950">
                Create Initial YESMYN Admin Account
              </h2>
            </div>

            {submitError && (
              <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                {submitError}
              </div>
            )}

            <form onSubmit={handleBootstrap} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">
                  Admin Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={form.full_name}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, full_name: e.target.value }))
                  }
                  placeholder="e.g. Sanketh Senura"
                  className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">
                    Admin Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, email: e.target.value }))
                    }
                    placeholder="admin@yesmyn.lk"
                    className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, phone: e.target.value }))
                    }
                    placeholder="0771234567"
                    className="h-10 w-full rounded-xl border border-zinc-200 px-3 font-mono text-sm focus:border-zinc-950 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">
                  Password (min 8 characters) *
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={form.password}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, password: e.target.value }))
                  }
                  placeholder="Create a strong password"
                  className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-sm focus:border-zinc-950 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={creating}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-zinc-950 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
              >
                {creating && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>
                  {creating
                    ? "Initializing Admin Account..."
                    : "Create Admin & Enter YESMYN"}
                </span>
              </button>
            </form>
          </div>
        )}

        {status?.connected && status.staffCount > 0 && (
          <div className="mt-6 flex items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs">
            <span className="text-zinc-700">
              Setup complete ({status.staffCount} staff account(s) active).
            </span>
            <Link
              href="/login"
              className="rounded-xl bg-zinc-950 px-4 py-2 font-medium text-white hover:bg-zinc-800"
            >
              Sign In
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
