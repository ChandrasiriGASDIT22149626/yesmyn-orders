/**
 * Normalizes a Sri Lankan phone number to canonical 10-digit format (0XXXXXXXXX).
 * Accepts formats such as:
 *  - 0771234567
 *  - 077 123 4567
 *  - +94771234567
 *  - 94771234567
 *  - 771234567
 *  - 0112345678
 */
export function normalizeSriLankanPhone(raw: string): string {
  const cleaned = raw.replace(/[^0-9+]/g, "");
  if (cleaned.startsWith("+94")) {
    return `0${cleaned.slice(3)}`;
  }
  if (cleaned.startsWith("94") && cleaned.length === 11) {
    return `0${cleaned.slice(2)}`;
  }
  if (cleaned.length === 9 && !cleaned.startsWith("0")) {
    return `0${cleaned}`;
  }
  return cleaned;
}

/**
 * Validates Sri Lankan mobile (070-078) and landline (011-091) 10-digit numbers.
 */
export function isValidSriLankanPhone(raw: string): boolean {
  const normalized = normalizeSriLankanPhone(raw);
  return /^0(7[01245678]|11|2[134567]|3[1-8]|4[157]|5[12457]|6[3567]|81|91)\d{7}$/.test(
    normalized
  );
}

export function formatSriLankanPhone(raw: string): string {
  const norm = normalizeSriLankanPhone(raw);
  if (norm.length === 10) {
    return `${norm.slice(0, 3)} ${norm.slice(3, 6)} ${norm.slice(6)}`;
  }
  return raw;
}
