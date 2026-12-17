"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Clock,
  RotateCcw,
} from "lucide-react";
import { Card } from "@/components/ui/primitives";

interface SectionCounts {
  all: number;
  pending: number;
  CONFIRMED: number;
  PROCESSING: number;
  DELIVERED: number;
  RETURNED: number;
}

export function OrderStatusSectionsStrip() {
  const [counts, setCounts] = useState<SectionCounts | null>(null);

  const loadCounts = useCallback(async () => {
    try {
      const res = await fetch("/api/orders/counts", { cache: "no-store" });
      if (res.ok) {
        setCounts(await res.json());
      }
    } catch {
      // Ignore transient refresh failure
    }
  }, []);

  useEffect(() => {
    loadCounts();
    const onUpdated = () => loadCounts();
    window.addEventListener("yesmyn:orders-updated", onUpdated);
    return () => window.removeEventListener("yesmyn:orders-updated", onUpdated);
  }, [loadCounts]);

  const sections = [
    {
      label: "Confirmed",
      href: "/orders/confirmed",
      count: counts?.CONFIRMED ?? 0,
      badge: "border-indigo-200 bg-indigo-50 text-indigo-700",
      border: "hover:border-indigo-300",
      icon: BadgeCheck,
      description: "Verified & confirmed orders",
    },
    {
      label: "Processing",
      href: "/orders/processing",
      count: counts?.PROCESSING ?? 0,
      badge: "border-amber-200 bg-amber-50 text-amber-800",
      border: "hover:border-amber-300",
      icon: Clock,
      description: "Packing & preparing orders",
    },
    {
      label: "Delivered",
      href: "/orders/delivered",
      count: counts?.DELIVERED ?? 0,
      badge: "border-emerald-200 bg-emerald-50 text-emerald-700",
      border: "hover:border-emerald-300",
      icon: CheckCircle2,
      description: "Successfully delivered orders",
    },
    {
      label: "Return",
      href: "/orders/returned",
      count: counts?.RETURNED ?? 0,
      badge: "border-rose-200 bg-rose-50 text-rose-700",
      border: "hover:border-rose-300",
      icon: RotateCcw,
      description: "Returned parcels & reasons",
    },
  ];

  return (
    <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
      {sections.map((section) => {
        const Icon = section.icon;
        return (
          <Link key={section.href} href={section.href}>
            <Card
              className={`group p-4 transition hover:shadow-sm ${section.border}`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${section.badge}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {section.label}
                </span>
                <ArrowRight className="h-4 w-4 text-zinc-300 transition group-hover:translate-x-0.5 group-hover:text-zinc-700" />
              </div>
              <div className="mt-3 font-mono text-2xl font-semibold tracking-tight text-zinc-950">
                {counts ? section.count : "—"}
              </div>
              <div className="mt-1 text-[11px] text-zinc-500">
                {section.description}
              </div>
            </Card>
          </Link>
        );
      })}
    </div>
  );
}
