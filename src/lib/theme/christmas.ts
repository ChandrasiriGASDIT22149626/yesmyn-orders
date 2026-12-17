export type ChristmasOverrideMode = "auto" | "on" | "off";

export const CHRISTMAS_OVERRIDE_KEY = "yesmyn_christmas_override";
export const SNOWFALL_ENABLED_KEY = "yesmyn_snowfall_enabled";

/**
 * Checks whether the current date in Asia/Colombo timezone falls in December (Dec 1 – Dec 31).
 */
export function isAutomaticChristmasSeason(date: Date = new Date()): boolean {
  const colomboDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  const month = Number.parseInt(colomboDate.slice(5, 7), 10);
  return month === 12;
}

export function resolveChristmasState(params: {
  override: ChristmasOverrideMode;
  snowfallPref: boolean;
  autoSeason: boolean;
}): {
  isChristmasActive: boolean;
  isSnowfallActive: boolean;
} {
  const isChristmasActive =
    params.override === "on"
      ? true
      : params.override === "off"
        ? false
        : params.autoSeason;

  const isSnowfallActive = isChristmasActive ? params.snowfallPref : false;
  return { isChristmasActive, isSnowfallActive };
}

export function readStoredChristmasOverride(): ChristmasOverrideMode {
  if (typeof window === "undefined") return "auto";
  try {
    const val = window.localStorage.getItem(CHRISTMAS_OVERRIDE_KEY);
    if (val === "on" || val === "off" || val === "auto") return val;
  } catch {
    // Ignore storage access restrictions
  }
  return "auto";
}

export function readStoredSnowfallPref(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const val = window.localStorage.getItem(SNOWFALL_ENABLED_KEY);
    if (val === "false") return false;
    if (val === "true") return true;
  } catch {
    // Ignore storage access restrictions
  }
  return true;
}
