"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Boxes,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Factory,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  Plus,
  PlusCircle,
  RotateCcw,
  ShoppingBag,
  X,
} from "lucide-react";
import {
  canAccessRoute,
  canCreateOrders,
  type AppRouteKey,
} from "@/lib/auth/permissions";
import { STAFF_ROLE_LABELS } from "@/lib/constants";
import { getColomboDateString } from "@/lib/utils/date";
import type { StaffProfile } from "@/types/database";
import { cn } from "@/components/ui/primitives";
import { useChristmasTheme } from "@/components/theme/christmas-provider";
import { ChristmasBrandOrnament } from "@/components/theme/christmas-decorations";
import { ChristmasHeaderControls } from "@/components/theme/christmas-header-controls";

interface NavItem {
  key: AppRouteKey;
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  countKey?: "CONFIRMED" | "PROCESSING" | "DELIVERED" | "RETURNED" | "all";
}

const NAV_ITEMS: NavItem[] = [
  { key: "dashboard", label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { key: "new_order", label: "Add Orders", href: "/orders/new", icon: PlusCircle },
  { key: "all_orders", label: "All Orders", href: "/orders", icon: ShoppingBag, countKey: "all" },
  { key: "confirmed_orders", label: "Confirmed", href: "/orders/confirmed", icon: PackageCheck, countKey: "CONFIRMED" },
  { key: "processing_orders", label: "Processing", href: "/orders/processing", icon: Clock, countKey: "PROCESSING" },
  { key: "delivered_orders", label: "Delivered", href: "/orders/delivered", icon: CheckCircle2, countKey: "DELIVERED" },
  { key: "returned_orders", label: "Return", href: "/orders/returned", icon: RotateCcw, countKey: "RETURNED" },
  { key: "todays_orders", label: "Today's Orders", href: "/orders/today", icon: CalendarClock },
];

const STOCK_NAV_ITEMS: NavItem[] = [
  { key: "stock_overview", label: "Stock Overview", href: "/stock", icon: Boxes },
  { key: "manage_stock", label: "Manage Stock", href: "/stock/manage", icon: PackageCheck },
  { key: "production_required", label: "Production Required", href: "/stock/production", icon: Factory },
  { key: "job_sheets", label: "Job Sheets", href: "/stock/job-sheets", icon: FileText },
];

export function AppShell({
  profile,
  businessName,
  children,
}: {
  profile: StaffProfile;
  businessName: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [stockMenuOpen, setStockMenuOpen] = useState(true);
  const { mounted, isChristmasActive } = useChristmasTheme();
  const showChristmasDecor = mounted && isChristmasActive;

  const fetchCounts = useCallback(async () => {
    try {
      const res = await fetch("/api/orders/counts", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setCounts(json);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    fetchCounts();
  }, [fetchCounts, pathname]);

  useEffect(() => {
    const handler = () => fetchCounts();
    window.addEventListener("yesmyn:orders-updated", handler);
    return () => window.removeEventListener("yesmyn:orders-updated", handler);
  }, [fetchCounts]);

  const visibleNavItems = NAV_ITEMS.filter((item) =>
    canAccessRoute(profile.role, item.key)
  );
  const visibleStockItems = STOCK_NAV_ITEMS.filter((item) =>
    canAccessRoute(profile.role, item.key)
  );

  const isRouteActive = (href: string) => {
    if (href === "/orders") {
      return (
        pathname === "/orders" ||
        (pathname.startsWith("/orders/") &&
          !pathname.startsWith("/orders/new") &&
          !pathname.startsWith("/orders/today") &&
          !pathname.startsWith("/orders/confirmed") &&
          !pathname.startsWith("/orders/processing") &&
          !pathname.startsWith("/orders/delivered") &&
          !pathname.startsWith("/orders/returned"))
      );
    }
    if (href === "/stock") {
      return pathname === "/stock";
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  const todayLk = getColomboDateString();
  const roleInfo = STAFF_ROLE_LABELS[profile.role];

  const SidebarContent = ({ isMobile = false }: { isMobile?: boolean }) => (
    <div className="ym-sidebar flex h-full flex-col bg-white">
      <div
        className={cn(
          "ym-sidebar-header flex h-16 items-center border-b border-zinc-200/80 px-4",
          collapsed && !isMobile ? "justify-center" : "justify-between"
        )}
      >
        <Link
          href={visibleNavItems[0]?.href ?? "/orders"}
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-2.5 overflow-hidden"
        >
          <div className="ym-sidebar-brand-badge flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-950 text-xs font-bold tracking-wider text-white">
            YM
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <div className="ym-sidebar-brand-title flex items-center gap-1.5 truncate text-sm font-semibold tracking-[0.18em] text-zinc-950">
                <span>{businessName || "YESMYN"}</span>
                {showChristmasDecor && (
                  <ChristmasBrandOrnament className="christmas-only h-3.5 w-3.5 shrink-0" />
                )}
              </div>
              <div className="ym-sidebar-brand-sub text-[10px] font-medium tracking-wider text-zinc-400 uppercase">
                Order Management
              </div>
            </div>
          )}
        </Link>

        {!isMobile && (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="hidden rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-900 lg:inline-flex"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        )}

        {isMobile && (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100"
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = isRouteActive(item.href);
          const count = item.countKey ? counts[item.countKey] : undefined;

          return (
            <Link
              key={item.key}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              title={collapsed && !isMobile ? item.label : undefined}
              className={cn(
                "group flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition-all",
                active
                  ? "ym-sidebar-link-active bg-zinc-950 text-white shadow-sm"
                  : "ym-sidebar-link text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950",
                collapsed && !isMobile && "justify-center px-2"
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0 transition-colors",
                    active ? "text-white" : "text-zinc-500 group-hover:text-zinc-950"
                  )}
                />
                {(!collapsed || isMobile) && (
                  <span className="truncate">{item.label}</span>
                )}
              </div>

              {(!collapsed || isMobile) && typeof count === "number" && (
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold",
                    active
                      ? "ym-sidebar-badge-active bg-white/20 text-white"
                      : "ym-sidebar-badge bg-zinc-100 text-zinc-700"
                  )}
                >
                  {count}
                </span>
              )}
            </Link>
          );
        })}

        {visibleStockItems.length > 0 && (
          <div className="pt-3">
            {(!collapsed || isMobile) ? (
              <button
                type="button"
                onClick={() => setStockMenuOpen((o) => !o)}
                className="ym-sidebar-section-btn flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold tracking-wider text-zinc-500 uppercase transition hover:bg-zinc-100 hover:text-zinc-900"
              >
                <span className="flex items-center gap-2">
                  <ClipboardList className="h-3.5 w-3.5" />
                  <span>Stock Management</span>
                </span>
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 transition-transform",
                    stockMenuOpen ? "rotate-0" : "-rotate-90"
                  )}
                />
              </button>
            ) : (
              <div className="mx-2 my-1 border-t border-zinc-200/80" />
            )}

            {(stockMenuOpen || (collapsed && !isMobile)) && (
              <div className="mt-1 space-y-1">
                {visibleStockItems.map((item) => {
                  const Icon = item.icon;
                  const active = isRouteActive(item.href);

                  return (
                    <Link
                      key={item.key}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      title={collapsed && !isMobile ? item.label : undefined}
                      className={cn(
                        "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all",
                        active
                          ? "ym-sidebar-link-active bg-zinc-950 text-white shadow-sm"
                          : "ym-sidebar-link text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950",
                        collapsed && !isMobile && "justify-center px-2"
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0 transition-colors",
                          active
                            ? "text-white"
                            : "text-zinc-500 group-hover:text-zinc-950"
                        )}
                      />
                      {(!collapsed || isMobile) && (
                        <span className="truncate">{item.label}</span>
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </nav>

      <div className="ym-sidebar-footer border-t border-zinc-200/80 p-3">
        {(!collapsed || isMobile) && (
          <div className="ym-sidebar-profile mb-2 rounded-xl bg-zinc-50 px-3 py-2.5">
            <div className="ym-sidebar-profile-name truncate text-xs font-semibold text-zinc-900">
              {profile.full_name}
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-2">
              <span className="ym-sidebar-profile-role truncate text-[11px] text-zinc-500">
                {roleInfo.label}
              </span>
              <span
                className={cn(
                  "inline-block h-1.5 w-1.5 rounded-full",
                  showChristmasDecor ? "bg-[#C6A45B]" : "bg-emerald-500"
                )}
              />
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          title="Sign Out"
          className={cn(
            "ym-sidebar-signout flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-zinc-600 transition hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50",
            collapsed && !isMobile && "justify-center px-2"
          )}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {(!collapsed || isMobile) && (
            <span>{signingOut ? "Signing out..." : "Sign Out"}</span>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="ym-app-shell flex min-h-screen bg-[#fafafa] text-zinc-950">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "ym-sidebar sticky top-0 hidden h-screen shrink-0 border-r border-zinc-200/80 bg-white transition-all duration-200 lg:block print:hidden",
          collapsed ? "w-[72px]" : "w-64"
        )}
      >
        <SidebarContent />
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden print:hidden">
          <div
            className="fixed inset-0 bg-zinc-950/40 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="ym-sidebar relative z-10 h-full w-72 max-w-[85vw] border-r border-zinc-200 bg-white shadow-2xl">
            <SidebarContent isMobile />
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="ym-header sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-zinc-200/80 bg-white/90 px-4 backdrop-blur-md sm:px-6 print:hidden">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-xl border border-zinc-200 bg-white p-2 text-zinc-700 hover:bg-zinc-50 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold tracking-[0.16em] text-zinc-950 uppercase lg:hidden">
                {businessName || "YESMYN"}
              </span>
              <span className="hidden items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-600 sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Asia/Colombo · {todayLk}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ChristmasHeaderControls isAdmin={profile.role === "admin"} />
            {canCreateOrders(profile.role) && (
              <>
                <Link
                  href="/orders/new?tab=excel"
                  className="hidden items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-800 transition hover:bg-zinc-50 sm:inline-flex"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Upload Excel</span>
                </Link>
                {pathname !== "/orders/new" && (
                  <Link
                    href="/orders/new"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-3.5 py-2 text-xs font-medium text-white shadow-sm transition hover:bg-zinc-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Orders</span>
                  </Link>
                )}
              </>
            )}
            <div className="hidden items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 sm:flex">
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-900 text-[10px] font-semibold text-white">
                {profile.full_name.slice(0, 2).toUpperCase()}
              </div>
              <div className="text-xs">
                <span className="font-medium text-zinc-900">{profile.full_name}</span>
                <span className="ml-1.5 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">
                  {roleInfo.label}
                </span>
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
