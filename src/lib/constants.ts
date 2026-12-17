import type {
  OrderSize,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  StaffRole,
} from "@/types/database";

export const SRI_LANKAN_DISTRICTS = [
  "Colombo",
  "Gampaha",
  "Kalutara",
  "Kandy",
  "Matale",
  "Nuwara Eliya",
  "Galle",
  "Matara",
  "Hambantota",
  "Jaffna",
  "Kilinochchi",
  "Mannar",
  "Vavuniya",
  "Mullaitivu",
  "Batticaloa",
  "Ampara",
  "Trincomalee",
  "Kurunegala",
  "Puttalam",
  "Anuradhapura",
  "Polonnaruwa",
  "Badulla",
  "Monaragala",
  "Ratnapura",
  "Kegalle",
] as const;

export const ORDER_SIZES: OrderSize[] = [
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "XXL",
  "Custom",
];

export const ORDER_SOURCES: { value: OrderSource; label: string }[] = [
  { value: "whatsapp", label: "WhatsApp" },
  { value: "facebook", label: "Facebook" },
  { value: "instagram", label: "Instagram" },
  { value: "website", label: "Website" },
  { value: "other", label: "Other" },
];

export const ORDER_STATUS_CONFIG: Record<
  OrderStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  NEW: {
    label: "New",
    badgeClass: "bg-zinc-900 text-white border-zinc-900",
    dotClass: "bg-zinc-900",
  },
  CONFIRMED: {
    label: "Confirmed",
    badgeClass: "bg-blue-50 text-blue-800 border-blue-200",
    dotClass: "bg-blue-600",
  },
  PROCESSING: {
    label: "Processing",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-600",
  },
  READY_TO_DISPATCH: {
    label: "Ready to Dispatch",
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
    dotClass: "bg-indigo-600",
  },
  DISPATCHED: {
    label: "Dispatched",
    badgeClass: "bg-violet-50 text-violet-800 border-violet-200",
    dotClass: "bg-violet-600",
  },
  DELIVERED: {
    label: "Delivered",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
    dotClass: "bg-emerald-600",
  },
  RETURNED: {
    label: "Returned",
    badgeClass: "bg-rose-50 text-rose-800 border-rose-200",
    dotClass: "bg-rose-600",
  },
  CANCELLED: {
    label: "Cancelled",
    badgeClass: "bg-zinc-100 text-zinc-600 border-zinc-300",
    dotClass: "bg-zinc-400",
  },
  ON_HOLD: {
    label: "On Hold",
    badgeClass: "bg-orange-50 text-orange-800 border-orange-200",
    dotClass: "bg-orange-500",
  },
  DELIVERY_FAILED: {
    label: "Delivery Failed",
    badgeClass: "bg-red-50 text-red-800 border-red-200",
    dotClass: "bg-red-600",
  },
};

export const ACTIVE_PENDING_STATUSES: OrderStatus[] = [
  "NEW",
  "CONFIRMED",
  "PROCESSING",
  "READY_TO_DISPATCH",
  "DISPATCHED",
  "ON_HOLD",
  "DELIVERY_FAILED",
];

export const ALL_ORDER_STATUSES: OrderStatus[] = [
  "NEW",
  "CONFIRMED",
  "PROCESSING",
  "READY_TO_DISPATCH",
  "DISPATCHED",
  "DELIVERED",
  "RETURNED",
  "ON_HOLD",
  "DELIVERY_FAILED",
  "CANCELLED",
];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, { label: string; short: string }> = {
  COD: { label: "Cash on Delivery", short: "COD" },
  BANK_TRANSFER: { label: "Bank Transfer", short: "Bank Transfer" },
  CASH: { label: "Cash", short: "Cash" },
  OTHER: { label: "Other", short: "Other" },
};

export const PAYMENT_STATUS_CONFIG: Record<
  PaymentStatus,
  { label: string; badgeClass: string }
> = {
  PAID: {
    label: "Paid",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  UNPAID: {
    label: "Unpaid",
    badgeClass: "bg-zinc-100 text-zinc-800 border-zinc-300",
  },
  PARTIALLY_PAID: {
    label: "Partially Paid",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  VERIFICATION_PENDING: {
    label: "Verification Pending",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
  },
  REFUNDED: {
    label: "Refunded",
    badgeClass: "bg-rose-50 text-rose-800 border-rose-200",
  },
};

export const STAFF_ROLE_LABELS: Record<StaffRole, { label: string; description: string }> = {
  admin: {
    label: "Admin",
    description: "Full system access, staff accounts, couriers, settings, and all order operations.",
  },
  supervisor: {
    label: "Supervisor",
    description: "Dashboard analytics, all orders, reports, payment confirmation, and staff monitoring.",
  },
  order_staff: {
    label: "Order Staff",
    description: "Add new orders, manage customers, edit active orders, and copy customer details.",
  },
  dispatch_staff: {
    label: "Dispatch Staff",
    description: "View dispatch-ready orders, generate courier Excel manifests, and mark dispatched.",
  },
  delivery_manager: {
    label: "Delivery Manager",
    description: "Manage delivered, failed delivery, and returned orders with status restoration.",
  },
};

export const RETURN_REASONS = [
  "Customer Unavailable / Phone Unreachable",
  "Refused Delivery at Doorstep",
  "Wrong or Incomplete Address",
  "Size or Fit Issue",
  "Customer Cancelled After Dispatch",
  "Damaged in Transit",
  "Courier Delay / Reschedule Failed",
  "Other",
] as const;
