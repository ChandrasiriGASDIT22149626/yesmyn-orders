"use client";

import React from "react";
import { RotateCcw, Snowflake, Trees } from "lucide-react";
import { useChristmasTheme } from "@/components/theme/christmas-provider";
import { cn } from "@/components/ui/primitives";

export function ChristmasHeaderControls({
  isAdmin,
}: {
  isAdmin: boolean;
}) {
  const {
    mounted,
    isChristmasActive,
    isSnowfallActive,
    overrideMode,
    autoSeason,
    toggleChristmasMode,
    resetToAutomatic,
    toggleSnowfall,
  } = useChristmasTheme();

  if (!isAdmin) return null;

  // Placeholder dimensions before mount to avoid layout shift
  if (!mounted) {
    return (
      <div className="hidden h-8 w-56 rounded-xl border border-zinc-200/70 bg-zinc-50/70 sm:block" />
    );
  }

  return (
    <div className="flex items-center gap-1.5 print:hidden">
      {/* Christmas Mode Toggle */}
      <button
        type="button"
        onClick={toggleChristmasMode}
        aria-pressed={isChristmasActive}
        title={
          overrideMode === "auto"
            ? `Christmas Mode is Automatic (${autoSeason ? "December: ON" : "Jan–Nov: OFF"}). Click to override.`
            : `Manual override active (${overrideMode.toUpperCase()}). Click to toggle.`
        }
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-all duration-200",
          isChristmasActive
            ? "border-[#C6A45B]/60 bg-[#123D32] text-[#F5F5F0] shadow-sm hover:bg-[#174B3B]"
            : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
        )}
      >
        <Trees
          className={cn(
            "h-3.5 w-3.5 transition-transform duration-200",
            isChristmasActive ? "text-[#C6A45B]" : "text-zinc-500"
          )}
        />
        <span className="hidden md:inline">Christmas Mode:</span>
        <span
          className={cn(
            "font-semibold",
            isChristmasActive ? "text-[#C6A45B]" : "text-zinc-900"
          )}
        >
          {isChristmasActive ? "ON" : "OFF"}
        </span>
      </button>

      {/* Reset to Automatic Mode (only visible when manual override is active) */}
      {overrideMode !== "auto" && (
        <button
          type="button"
          onClick={resetToAutomatic}
          title={`Reset to automatic schedule (currently ${autoSeason ? "December: ON" : "Jan–Nov: OFF"} in Asia/Colombo)`}
          className={cn(
            "inline-flex h-8 items-center gap-1 rounded-xl border px-2 text-[11px] font-medium transition-all duration-200",
            isChristmasActive
              ? "border-[#C6A45B]/45 bg-[#F5F5F0] text-[#123D32] hover:bg-[#C6A45B]/15"
              : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
          )}
        >
          <RotateCcw className="h-3 w-3" />
          <span className="hidden xl:inline">Auto</span>
        </button>
      )}

      {/* Separate Snowfall Toggle */}
      <button
        type="button"
        onClick={toggleSnowfall}
        disabled={!isChristmasActive}
        aria-pressed={isSnowfallActive}
        title={
          !isChristmasActive
            ? "Turn ON Christmas Mode to enable Snowfall"
            : isSnowfallActive
              ? "Snowfall is ON. Click to pause snowfall."
              : "Snowfall is OFF. Click to enable snowfall."
        }
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-all duration-200",
          !isChristmasActive
            ? "cursor-not-allowed border-zinc-200/80 bg-zinc-100/70 text-zinc-400 opacity-65"
            : isSnowfallActive
              ? "border-[#C6A45B]/55 bg-[#174B3B] text-[#F5F5F0] shadow-sm hover:bg-[#123D32]"
              : "border-[#C6A45B]/45 bg-[#F5F5F0] text-[#123D32] hover:bg-white"
        )}
      >
        <Snowflake
          className={cn(
            "h-3.5 w-3.5 transition-transform duration-300",
            isSnowfallActive
              ? "text-[#F5F5F0]"
              : isChristmasActive
                ? "text-[#123D32]/60"
                : "text-zinc-400"
          )}
        />
        <span className="hidden xl:inline">Snowfall:</span>
        <span className="font-semibold">
          {isSnowfallActive ? "ON" : "OFF"}
        </span>
      </button>
    </div>
  );
}
