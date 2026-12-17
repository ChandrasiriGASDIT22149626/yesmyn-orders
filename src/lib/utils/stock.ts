export interface NormalizedStockKey {
  style_code: string;
  style_key: string;
  product_name: string;
  size: string;
  size_key: string;
  colour: string;
  colour_key: string;
  composite_key: string;
}

export function normalizeProductNameKey(name?: string | null): string {
  return String(name ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, " ");
}

export function normalizeStyleCode(
  styleCode?: string | null,
  productName?: string | null
): { style_code: string; style_key: string } {
  const raw = String(styleCode ?? "").trim().toUpperCase();
  if (
    !raw ||
    raw === "YESMYN" ||
    raw === "NOT SPECIFIED" ||
    raw === "N/A" ||
    raw === "-"
  ) {
    const pKey = normalizeProductNameKey(productName) || "UNSPECIFIED";
    return {
      style_code: "Not specified",
      style_key: `NOT_SPECIFIED::${pKey}`,
    };
  }
  return {
    style_code: raw,
    style_key: raw.replace(/\s+/g, ""),
  };
}

export function normalizeStockSize(
  size?: string | null,
  sizeLabel?: string | null
): { size: string; size_key: string } {
  const cleanSize = String(size ?? "").trim();
  const cleanLabel = String(sizeLabel ?? "").trim();

  let raw = cleanSize;
  if (
    (!raw || raw.toUpperCase() === "CUSTOM") &&
    cleanLabel &&
    !["custom", "standard"].includes(cleanLabel.toLowerCase())
  ) {
    raw = cleanLabel;
  }
  if (!raw) raw = "M";

  const upper = raw.toUpperCase().replace(/\s+/g, "");
  if (upper === "2XL" || upper === "XXL" || upper === "XX-LARGE") {
    return {
      size: upper === "XXL" && cleanLabel.toUpperCase() !== "2XL" ? "2XL" : upper === "XX-LARGE" ? "2XL" : raw.toUpperCase(),
      size_key: "XXL",
    };
  }

  return {
    size: raw.length <= 5 ? raw.toUpperCase() : raw,
    size_key: upper,
  };
}

export function normalizeStockColour(colour?: string | null): {
  colour: string;
  colour_key: string;
} {
  const clean = String(colour ?? "").trim().replace(/\s+/g, " ");
  if (
    !clean ||
    ["n/a", "none", "-", "unspecified"].includes(clean.toLowerCase())
  ) {
    return { colour: "Unspecified", colour_key: "unspecified" };
  }
  return {
    colour: clean,
    colour_key: clean.toLowerCase(),
  };
}

export function buildNormalizedStockKey(input: {
  style_code?: string | null;
  product_name?: string | null;
  size?: string | null;
  size_label?: string | null;
  colour?: string | null;
}): NormalizedStockKey {
  const product_name = String(input.product_name ?? "").trim() || "Unspecified Product";
  const { style_code, style_key } = normalizeStyleCode(input.style_code, product_name);
  const { size, size_key } = normalizeStockSize(input.size, input.size_label);
  const { colour, colour_key } = normalizeStockColour(input.colour);

  return {
    style_code,
    style_key,
    product_name,
    size,
    size_key,
    colour,
    colour_key,
    composite_key: `${style_key}::${size_key}::${colour_key}`,
  };
}

export const SIZE_SORT_ORDER = ["XS", "S", "M", "L", "XL", "2XL", "XXL", "CUSTOM"];

export function compareSizes(a: string, b: string): number {
  const ua = a.toUpperCase();
  const ub = b.toUpperCase();
  const ia = SIZE_SORT_ORDER.indexOf(ua);
  const ib = SIZE_SORT_ORDER.indexOf(ub);
  if (ia !== -1 && ib !== -1) return ia - ib;
  if (ia !== -1) return -1;
  if (ib !== -1) return 1;
  return ua.localeCompare(ub);
}

export interface JobSheetProductSection {
  sectionKey: string;
  product_name: string;
  style_code: string;
  total_qty: number;
  rows: Array<{
    id: string;
    size: string;
    colour: string;
    quantity: number;
  }>;
}

export function groupJobSheetItemsByProduct(
  items: Array<{
    id: string;
    product_name: string;
    style_code: string;
    style_key: string;
    size: string;
    colour: string;
    quantity: number;
    sort_order?: number;
  }>
): JobSheetProductSection[] {
  const map = new Map<string, JobSheetProductSection>();

  const sorted = [...items].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  for (const item of sorted) {
    const cleanName = item.product_name.trim() || item.style_code || "Product";
    const cleanStyle = item.style_code.trim() || "Not specified";
    const sectionKey = `${cleanName.toUpperCase()}::${item.style_key || cleanStyle.toUpperCase()}`;

    const existing = map.get(sectionKey) ?? {
      sectionKey,
      product_name: cleanName,
      style_code: cleanStyle,
      total_qty: 0,
      rows: [],
    };
    existing.total_qty += Number(item.quantity || 0);
    existing.rows.push({
      id: item.id,
      size: item.size,
      colour: item.colour,
      quantity: Number(item.quantity || 0),
    });
    map.set(sectionKey, existing);
  }

  for (const sec of map.values()) {
    sec.rows.sort((r1, r2) => {
      const sz = compareSizes(r1.size, r2.size);
      if (sz !== 0) return sz;
      return r1.colour.localeCompare(r2.colour);
    });
  }

  return Array.from(map.values());
}
