"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  CHRISTMAS_OVERRIDE_KEY,
  isAutomaticChristmasSeason,
  readStoredChristmasOverride,
  readStoredSnowfallPref,
  resolveChristmasState,
  SNOWFALL_ENABLED_KEY,
  type ChristmasOverrideMode,
} from "@/lib/theme/christmas";

interface ChristmasContextValue {
  isChristmasActive: boolean;
  isSnowfallActive: boolean;
  snowfallPref: boolean;
  overrideMode: ChristmasOverrideMode;
  autoSeason: boolean;
  mounted: boolean;
  toggleChristmasMode: () => void;
  setChristmasOverride: (mode: ChristmasOverrideMode) => void;
  resetToAutomatic: () => void;
  toggleSnowfall: () => void;
}

const ChristmasContext = createContext<ChristmasContextValue | null>(null);

function syncDocumentAttributes(christmasActive: boolean, snowfallActive: boolean) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.christmas = christmasActive ? "on" : "off";
  document.documentElement.dataset.snowfall = snowfallActive ? "on" : "off";
}

export function ChristmasThemeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const [autoSeason, setAutoSeason] = useState<boolean>(() =>
    isAutomaticChristmasSeason()
  );
  const [overrideMode, setOverrideMode] = useState<ChristmasOverrideMode>("auto");
  const [snowfallPref, setSnowfallPref] = useState<boolean>(true);

  useEffect(() => {
    const storedOverride = readStoredChristmasOverride();
    const storedSnow = readStoredSnowfallPref();
    const isDec = isAutomaticChristmasSeason();
    setAutoSeason(isDec);
    setOverrideMode(storedOverride);
    setSnowfallPref(storedSnow);
    const resolved = resolveChristmasState({
      override: storedOverride,
      snowfallPref: storedSnow,
      autoSeason: isDec,
    });
    syncDocumentAttributes(resolved.isChristmasActive, resolved.isSnowfallActive);
    setMounted(true);

    // Sync across tabs if Admin updates preferences in another tab
    const onStorage = (e: StorageEvent) => {
      if (e.key === CHRISTMAS_OVERRIDE_KEY || e.key === SNOWFALL_ENABLED_KEY) {
        const nextOv = readStoredChristmasOverride();
        const nextSnow = readStoredSnowfallPref();
        setOverrideMode(nextOv);
        setSnowfallPref(nextSnow);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const { isChristmasActive, isSnowfallActive } = useMemo(
    () =>
      resolveChristmasState({
        override: overrideMode,
        snowfallPref,
        autoSeason,
      }),
    [overrideMode, snowfallPref, autoSeason]
  );

  useEffect(() => {
    if (mounted) {
      syncDocumentAttributes(isChristmasActive, isSnowfallActive);
    }
  }, [mounted, isChristmasActive, isSnowfallActive]);

  const setChristmasOverride = useCallback((mode: ChristmasOverrideMode) => {
    setOverrideMode(mode);
    try {
      window.localStorage.setItem(CHRISTMAS_OVERRIDE_KEY, mode);
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const toggleChristmasMode = useCallback(() => {
    const nextMode: ChristmasOverrideMode = isChristmasActive ? "off" : "on";
    setChristmasOverride(nextMode);
  }, [isChristmasActive, setChristmasOverride]);

  const resetToAutomatic = useCallback(() => {
    setChristmasOverride("auto");
  }, [setChristmasOverride]);

  const toggleSnowfall = useCallback(() => {
    setSnowfallPref((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SNOWFALL_ENABLED_KEY, String(next));
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const value = useMemo<ChristmasContextValue>(
    () => ({
      isChristmasActive,
      isSnowfallActive,
      snowfallPref,
      overrideMode,
      autoSeason,
      mounted,
      toggleChristmasMode,
      setChristmasOverride,
      resetToAutomatic,
      toggleSnowfall,
    }),
    [
      isChristmasActive,
      isSnowfallActive,
      snowfallPref,
      overrideMode,
      autoSeason,
      mounted,
      toggleChristmasMode,
      setChristmasOverride,
      resetToAutomatic,
      toggleSnowfall,
    ]
  );

  return (
    <ChristmasContext.Provider value={value}>
      {children}
    </ChristmasContext.Provider>
  );
}

export function useChristmasTheme(): ChristmasContextValue {
  const ctx = useContext(ChristmasContext);
  if (!ctx) {
    return {
      isChristmasActive: false,
      isSnowfallActive: false,
      snowfallPref: true,
      overrideMode: "auto",
      autoSeason: false,
      mounted: false,
      toggleChristmasMode: () => {},
      setChristmasOverride: () => {},
      resetToAutomatic: () => {},
      toggleSnowfall: () => {},
    };
  }
  return ctx;
}
