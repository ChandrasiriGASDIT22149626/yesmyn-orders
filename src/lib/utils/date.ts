export const COLOMBO_TZ = "Asia/Colombo";

/**
 * Returns YYYY-MM-DD in Asia/Colombo timezone for any given Date (defaults to now).
 */
export function getColomboDateString(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: COLOMBO_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(date);
}

/**
 * Returns YYYY-MM-DD shifted by deltaDays from today in Asia/Colombo.
 */
export function getColomboDateOffset(deltaDays: number, baseDate: Date = new Date()): string {
  const todayStr = getColomboDateString(baseDate);
  const [year, month, day] = todayStr.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return utc.toISOString().slice(0, 10);
}

/**
 * Returns the first day (YYYY-MM-DD) of the current month in Asia/Colombo.
 */
export function getColomboMonthStart(baseDate: Date = new Date()): string {
  const todayStr = getColomboDateString(baseDate);
  return `${todayStr.slice(0, 7)}-01`;
}

/**
 * Converts a YYYY-MM-DD Colombo date string to UTC ISO boundary timestamps
 * representing 00:00:00.000+05:30 and 23:59:59.999+05:30.
 */
export function getColomboDayBoundsUtc(dateStr: string): { startIso: string; endIso: string } {
  const start = new Date(`${dateStr}T00:00:00.000+05:30`);
  const end = new Date(`${dateStr}T23:59:59.999+05:30`);
  return {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
  };
}

/**
 * Formats an ISO timestamp in readable Asia/Colombo local time.
 */
export function formatColomboDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: COLOMBO_TZ,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

/**
 * Formats a YYYY-MM-DD date string or ISO string cleanly.
 */
export function formatDisplayDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const clean = dateStr.slice(0, 10);
  const [y, m, d] = clean.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "2-digit",
  }).format(dt);
}

/**
 * Formats currency in Sri Lankan Rupees (LKR).
 */
export function formatLKR(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  if (Number.isNaN(num)) return "LKR 0.00";
  return `LKR ${num.toLocaleString("en-LK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
