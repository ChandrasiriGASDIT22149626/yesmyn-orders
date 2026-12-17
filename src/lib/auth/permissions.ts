import type { OrderStatus, StaffRole } from "@/types/database";

export type AppRouteKey =
  | "dashboard"
  | "new_order"
  | "all_orders"
  | "confirmed_orders"
  | "processing_orders"
  | "delivered_orders"
  | "returned_orders"
  | "todays_orders"
  | "stock_overview"
  | "manage_stock"
  | "production_required"
  | "job_sheets";

export const ROLE_NAV_ACCESS: Record<StaffRole, AppRouteKey[]> = {
  admin: [
    "dashboard",
    "new_order",
    "all_orders",
    "confirmed_orders",
    "processing_orders",
    "delivered_orders",
    "returned_orders",
    "todays_orders",
    "stock_overview",
    "manage_stock",
    "production_required",
    "job_sheets",
  ],
  supervisor: [
    "dashboard",
    "new_order",
    "all_orders",
    "confirmed_orders",
    "processing_orders",
    "delivered_orders",
    "returned_orders",
    "todays_orders",
    "stock_overview",
    "manage_stock",
    "production_required",
    "job_sheets",
  ],
  order_staff: [
    "new_order",
    "all_orders",
    "confirmed_orders",
    "processing_orders",
    "delivered_orders",
    "returned_orders",
    "todays_orders",
    "stock_overview",
    "manage_stock",
    "production_required",
    "job_sheets",
  ],
  dispatch_staff: [
    "all_orders",
    "confirmed_orders",
    "processing_orders",
    "delivered_orders",
    "returned_orders",
    "todays_orders",
    "stock_overview",
    "job_sheets",
  ],
  delivery_manager: [
    "all_orders",
    "delivered_orders",
    "returned_orders",
  ],
};

export function getDefaultHomeRoute(role: StaffRole): string {
  switch (role) {
    case "admin":
    case "supervisor":
      return "/dashboard";
    case "order_staff":
      return "/orders/new";
    case "dispatch_staff":
      return "/orders/processing";
    case "delivery_manager":
      return "/orders/delivered";
  }
}

export function canAccessRoute(role: StaffRole, routeKey: AppRouteKey): boolean {
  return ROLE_NAV_ACCESS[role]?.includes(routeKey) ?? false;
}

export function canCreateOrders(role: StaffRole): boolean {
  return role === "admin" || role === "supervisor" || role === "order_staff";
}

export function canEditOrderDetails(role: StaffRole): boolean {
  return role === "admin" || role === "supervisor" || role === "order_staff";
}

export function canDeleteOrders(role: StaffRole): boolean {
  return role === "admin" || role === "supervisor" || role === "order_staff";
}

export function canManageStock(role: StaffRole): boolean {
  return role === "admin" || role === "supervisor" || role === "order_staff";
}

export function canManageJobSheets(role: StaffRole): boolean {
  return role === "admin" || role === "supervisor" || role === "order_staff";
}

export function canConfirmOrManagePayments(
  role: StaffRole,
  allowSupervisorPaymentConfirm = true
): boolean {
  if (role === "admin") return true;
  if (role === "supervisor" && allowSupervisorPaymentConfirm) return true;
  return false;
}

export function canExportCourierSheets(role: StaffRole): boolean {
  return role === "admin" || role === "supervisor" || role === "dispatch_staff";
}

export function canManageCouriers(role: StaffRole): boolean {
  return role === "admin";
}

export function canManageStaff(role: StaffRole): boolean {
  return role === "admin";
}

export function canManageSettings(role: StaffRole): boolean {
  return role === "admin";
}

export function canViewReports(role: StaffRole): boolean {
  return role === "admin" || role === "supervisor";
}

export function canViewStaffActivity(role: StaffRole): boolean {
  return role === "admin" || role === "supervisor";
}

/**
 * Returns the statuses a given role is allowed to transition an order TO.
 */
export function getAllowedTargetStatuses(
  role: StaffRole,
  currentStatus: OrderStatus
): OrderStatus[] {
  if (role === "admin" || role === "supervisor") {
    return (
      [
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
      ] as OrderStatus[]
    ).filter((s) => s !== currentStatus);
  }

  if (role === "order_staff") {
    return (
      [
        "NEW",
        "CONFIRMED",
        "PROCESSING",
        "READY_TO_DISPATCH",
        "DISPATCHED",
        "DELIVERED",
        "RETURNED",
        "ON_HOLD",
        "CANCELLED",
      ] as OrderStatus[]
    ).filter((s) => s !== currentStatus);
  }

  if (role === "dispatch_staff") {
    return (["READY_TO_DISPATCH", "DISPATCHED", "ON_HOLD"] as OrderStatus[]).filter(
      (s) => s !== currentStatus
    );
  }

  if (role === "delivery_manager") {
    return (["DELIVERED", "RETURNED", "DELIVERY_FAILED"] as OrderStatus[]).filter(
      (s) => s !== currentStatus
    );
  }

  return [];
}

/**
 * Checks whether a role can restore an order from Delivered/Returned/Cancelled/Dispatched.
 */
export function canRestoreOrderStatus(role: StaffRole, currentStatus: OrderStatus): boolean {
  if (role === "admin" || role === "supervisor") return true;
  if (role === "dispatch_staff" && currentStatus === "DISPATCHED") return true;
  if (
    role === "delivery_manager" &&
    ["DELIVERED", "RETURNED", "DELIVERY_FAILED"].includes(currentStatus)
  ) {
    return true;
  }
  if (role === "order_staff") {
    return true;
  }
  return false;
}

export function getRestoreTargetStatuses(role: StaffRole, currentStatus: OrderStatus): OrderStatus[] {
  if (!canRestoreOrderStatus(role, currentStatus)) return [];
  if (role === "admin" || role === "supervisor") {
    return ["READY_TO_DISPATCH", "DISPATCHED", "PROCESSING", "CONFIRMED", "NEW"];
  }
  if (role === "dispatch_staff") {
    return ["READY_TO_DISPATCH"];
  }
  if (role === "delivery_manager") {
    return ["DISPATCHED", "READY_TO_DISPATCH"];
  }
  if (role === "order_staff") {
    return ["READY_TO_DISPATCH", "PROCESSING", "CONFIRMED", "NEW"];
  }
  return [];
}
