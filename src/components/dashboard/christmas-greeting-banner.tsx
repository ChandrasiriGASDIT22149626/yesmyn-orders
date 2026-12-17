"use client";

import React from "react";
import { Sparkles } from "lucide-react";
import { useChristmasTheme } from "@/components/theme/christmas-provider";
import {
  ChristmasGoldStar,
  ChristmasTreeIllustration,
} from "@/components/theme/christmas-decorations";

export function ChristmasGreetingBanner() {
  const { mounted, isChristmasActive } = useChristmasTheme();

  if (!mounted || !isChristmasActive) {
    return null;
  }

  return (
    <div className="christmas-only relative overflow-hidden rounded-2xl border border-[#C6A45B]/45 bg-gradient-to-r from-[#123D32] via-[#174B3B] to-[#0B2922] px-6 py-5 text-[#F5F5F0] shadow-sm">
      {/* Subtle decorative corner glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-12 -right-12 h-44 w-44 rounded-full bg-[#C6A45B]/15 blur-2xl"
      />
      <div className="relative flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#C6A45B]/40 bg-[#0B2922]/60 px-2.5 py-0.5 text-[11px] font-medium tracking-wide text-[#C6A45B] uppercase">
            <Sparkles className="h-3 w-3" />
            <span>Holiday Season Operations</span>
          </div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-[#F5F5F0] sm:text-xl">
              Merry Christmas from YESMYN!
            </h2>
            <ChristmasGoldStar className="h-4 w-4 shrink-0" />
          </div>
          <p className="max-w-xl text-xs leading-relaxed text-[#F5F5F0]/80 sm:text-sm">
            Wishing the YESMYN team a warm, joyful holiday season and effortless order fulfillment, stock tracking, and dispatch.
          </p>
        </div>

        <div className="hidden shrink-0 items-center gap-3 sm:flex">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[#C6A45B]/35 bg-[#0B2922]/60 p-2">
            <ChristmasTreeIllustration className="h-12 w-12" />
          </div>
        </div>
      </div>
    </div>
  );
}
