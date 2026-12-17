import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_CONFIG } from "@/lib/constants";
import { formatLKR } from "@/lib/utils/date";
import type { OrderRecord } from "@/types/database";

/**
 * Formats an order into the structured quick-copy text block used daily by YESMYN staff.
 */
export function formatOrderCopyText(order: Pick<
  OrderRecord,
  | "order_number"
  | "customer_name"
  | "customer_phone"
  | "delivery_address"
  | "city"
  | "district"
  | "product_code"
  | "product_name"
  | "size"
  | "custom_size_details"
  | "colour"
  | "quantity"
  | "items"
  | "payment_method"
  | "payment_status"
  | "cod_collection_amount"
>): string {
  const addressIncludesCity =
    order.city &&
    order.delivery_address.toLowerCase().includes(order.city.toLowerCase());
  const fullAddress = addressIncludesCity
    ? order.delivery_address
    : `${order.delivery_address}, ${order.city}`;

  const methodShort = PAYMENT_METHOD_LABELS[order.payment_method]?.short ?? order.payment_method;
  const statusLabel = PAYMENT_STATUS_CONFIG[order.payment_status]?.label ?? order.payment_status;
  const sizeText =
    order.size === "Custom" && order.custom_size_details
      ? `Custom (${order.custom_size_details})`
      : order.size;

  const lines = [
    `Order No: ${order.order_number}`,
    `Customer: ${order.customer_name}`,
    `Phone: ${order.customer_phone}`,
    `Address: ${fullAddress}`,
    `District: ${order.district}`,
  ];

  if (order.items && order.items.length > 1) {
    lines.push(`Items (${order.items.length}):`);
    for (const item of order.items) {
      const iSize = item.size === "Custom" && item.size_label ? item.size_label : item.size;
      const iCol = item.colour ? ` - ${item.colour}` : "";
      lines.push(`- ${item.product_name || item.product_code} (${iSize}${iCol}) x${item.quantity}`);
    }
    lines.push(`Total Quantity: ${order.quantity}`);
  } else {
    lines.push(`Product Code: ${order.product_code}`);
    if (order.product_name) {
      lines.push(`Product Name: ${order.product_name}`);
    }
    lines.push(`Size: ${sizeText}`);
    if (order.colour) {
      lines.push(`Colour: ${order.colour}`);
    }
    lines.push(`Quantity: ${order.quantity}`);
  }

  lines.push(`Payment: ${methodShort} / ${statusLabel}`);

  if (order.payment_method === "COD" && Number(order.cod_collection_amount) > 0) {
    lines.push(`COD Amount: ${formatLKR(order.cod_collection_amount)}`);
  }

  return lines.join("\n");
}

export function formatCustomerCopyText(params: {
  full_name: string;
  phone: string;
  address_line?: string | null;
  city?: string | null;
  district?: string | null;
}): string {
  const lines = [`Customer: ${params.full_name}`, `Phone: ${params.phone}`];
  if (params.address_line) {
    const fullAddr = params.city
      ? `${params.address_line}, ${params.city}`
      : params.address_line;
    lines.push(`Address: ${fullAddr}`);
  }
  if (params.district) {
    lines.push(`District: ${params.district}`);
  }
  return lines.join("\n");
}

export function formatBulkOrdersCopyText(orders: OrderRecord[]): string {
  return orders.map((order) => formatOrderCopyText(order)).join("\n\n---\n\n");
}

/**
 * Copies text reliably on desktop browsers and mobile Safari/Chrome.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof window === "undefined") return false;

  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy selection copy
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);

    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);

    const successful = document.execCommand("copy");
    document.body.removeChild(textarea);
    return successful;
  } catch {
    return false;
  }
}
