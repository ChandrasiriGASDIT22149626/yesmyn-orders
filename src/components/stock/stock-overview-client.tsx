"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Boxes,
  Factory,
  FileText,
  Loader2,
  PackageCheck,
  RefreshCw,
} from "lucide-react";
import { Card, EmptyState } from "@/components/ui/primitives";
import { formatColomboDateTime } from "@/lib/utils/date";
import type { StockItemRecord, StockMovementRecord } from "@/types/database";
import type { ProductionProductSection } from "@/lib/db/stock-services";

interface OverviewResponse {
  stats: {
    totalSkus: number;
    totalAvailableUnits: number;
    totalAllocatedUnits: number;
    totalProductionRequiredUnits: number;
    outOfStockSkus: number;
    totalJobSheets: number;
    pendingJobSheets: number;
    recentMovements: StockMovementRecord[];
  };
  stockItems: StockItemRecord[];
  productionSections: ProductionProductSection[];
}

export function StockOverviewClient({
  canManage,
}: {
  canManage: boolean;
}) {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/stock/overview", { cache: "no-store" });
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !data) {
    return (
      <Card className="flex items-center justify-center gap-2 p-12 text-sm text-zinc-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>Loading stock &amp; production overview...</span>
      </Card>
    );
  }

  const stats = data?.stats;
  const sections = data?.productionSections ?? [];
  const movements = stats?.recentMovements ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid flex-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
              <span>Stock Variants</span>
              <Boxes className="h-4 w-4 text-zinc-400" />
            </div>
            <div className="mt-2 text-2xl font-semibold text-zinc-950">
              {stats?.totalSkus ?? 0}
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">
              {stats?.outOfStockSkus ?? 0} out of stock
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
              <span>Available Stock</span>
              <PackageCheck className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-2 text-2xl font-semibold text-zinc-950">
              {stats?.totalAvailableUnits ?? 0}{" "}
              <span className="text-xs font-normal text-zinc-500">PCS</span>
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">Ready on shelf</div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
              <span>Allocated to Orders</span>
              <PackageCheck className="h-4 w-4 text-indigo-600" />
            </div>
            <div className="mt-2 text-2xl font-semibold text-zinc-950">
              {stats?.totalAllocatedUnits ?? 0}{" "}
              <span className="text-xs font-normal text-zinc-500">PCS</span>
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">Reserved for active orders</div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
              <span>Production Required</span>
              <Factory className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-2 text-2xl font-semibold text-zinc-950">
              {stats?.totalProductionRequiredUnits ?? 0}{" "}
              <span className="text-xs font-normal text-zinc-500">PCS</span>
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">Unassigned shortage</div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
              <span>Job Sheets</span>
              <FileText className="h-4 w-4 text-zinc-600" />
            </div>
            <div className="mt-2 text-2xl font-semibold text-zinc-950">
              {stats?.totalJobSheets ?? 0}
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">
              {stats?.pendingJobSheets ?? 0} pending production
            </div>
          </Card>
        </div>
      </div>

      {/* Simple 3-step quick navigation */}
      <div className="grid gap-4 md:grid-cols-3">
        {canManage && (
          <Link
            href="/stock/manage"
            className="group flex items-center justify-between rounded-2xl border border-zinc-200 bg-white p-5 transition hover:border-zinc-950"
          >
            <div>
              <div className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                Step 1
              </div>
              <div className="mt-1 text-sm font-semibold text-zinc-950">
                Manage Available Stock
              </div>
              <p className="mt-0.5 text-xs text-zinc-500">
                Add or update Style, Size &amp; Colour stock counts.
              </p>
            </div>
            <ArrowRight className="h-4 w-4 text-zinc-400 transition group-hover:translate-x-0.5 group-hover:text-zinc-950" />
          </Link>
        )}

        {canManage && (
          <Link
            href="/stock/production"
            className="group flex items-center justify-between rounded-2xl border border-zinc-200 bg-white p-5 transition hover:border-zinc-950"
          >
            <div>
              <div className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                Step 2
              </div>
              <div className="mt-1 text-sm font-semibold text-zinc-950">
                Production Required ({stats?.totalProductionRequiredUnits ?? 0} PCS)
              </div>
              <p className="mt-0.5 text-xs text-zinc-500">
                Select missing order quantities &amp; generate a job sheet.
              </p>
            </div>
            <ArrowRight className="h-4 w-4 text-zinc-400 transition group-hover:translate-x-0.5 group-hover:text-zinc-950" />
          </Link>
        )}

        <Link
          href="/stock/job-sheets"
          className="group flex items-center justify-between rounded-2xl border border-zinc-200 bg-white p-5 transition hover:border-zinc-950"
        >
          <div>
            <div className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
              Step 3
            </div>
            <div className="mt-1 text-sm font-semibold text-zinc-950">
              Job Sheets ({stats?.totalJobSheets ?? 0})
            </div>
            <p className="mt-0.5 text-xs text-zinc-500">
              Download A4 PDFs, print, or update production status.
            </p>
          </div>
          <ArrowRight className="h-4 w-4 text-zinc-400 transition group-hover:translate-x-0.5 group-hover:text-zinc-950" />
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Production Required Summary */}
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950">
                Items Requiring Production
              </h2>
              <p className="text-xs text-zinc-500">
                Grouped automatically from active orders minus available stock.
              </p>
            </div>
            <button
              type="button"
              onClick={load}
              className="rounded-lg border border-zinc-200 p-1.5 text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900"
              title="Refresh"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>

          {sections.length === 0 ? (
            <EmptyState
              icon={<PackageCheck className="h-5 w-5" />}
              title="No production shortages right now"
              description="All active orders are either covered by available stock or already assigned to a job sheet."
            />
          ) : (
            <div className="space-y-3">
              {sections.slice(0, 6).map((sec) => (
                <div
                  key={sec.sectionKey}
                  className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-zinc-950 uppercase">
                      {sec.product_name} | {sec.style_code}
                    </div>
                    <span className="rounded-full bg-zinc-950 px-2 py-0.5 text-[11px] font-semibold text-white">
                      {sec.total_unassigned_qty} PCS
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {sec.items.map((it) => (
                      <span
                        key={it.groupKey}
                        className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs text-zinc-700"
                      >
                        <strong className="text-zinc-950">{it.size}</strong> ·{" "}
                        {it.colour} ·{" "}
                        <span className="font-semibold text-zinc-950">
                          {it.total_unassigned_qty} PCS
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
              {canManage && (
                <Link
                  href="/stock/production"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-900 hover:underline"
                >
                  <span>Open Production Required to generate Job Sheets</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          )}
        </Card>

        {/* Recent Stock Movements */}
        <Card className="p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-zinc-950">
              Recent Stock Movements
            </h2>
            <p className="text-xs text-zinc-500">
              Audit trail of manual updates, order allocations, and releases.
            </p>
          </div>

          {movements.length === 0 ? (
            <EmptyState
              icon={<AlertCircle className="h-5 w-5" />}
              title="No stock movements recorded yet"
              description="Add stock items or create orders to track stock allocations automatically."
            />
          ) : (
            <div className="divide-y divide-zinc-100">
              {movements.map((m) => (
                <div
                  key={m.id}
                  className="flex items-start justify-between gap-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-zinc-900">
                      {m.notes || m.movement_type}
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-500">
                      {m.actor_name || "System"} · {formatColomboDateTime(m.created_at)}
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono">
                    <span
                      className={`font-semibold ${
                        m.quantity_delta >= 0 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {m.quantity_delta >= 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                    </span>
                    <div className="text-[10px] text-zinc-400">
                      {m.previous_qty} → {m.new_qty}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
