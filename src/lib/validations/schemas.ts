import { z } from "zod";
import { isValidSriLankanPhone } from "@/lib/utils/phone";

export const orderFormSchema = z.object({
  order_source: z.enum(["website", "facebook", "instagram", "whatsapp", "other"]),
  external_order_id: z.string().max(100).optional().or(z.literal("")),
  customer_id: z.string().uuid().optional().nullable(),
  customer_name: z.string().trim().min(2, "Customer name is required (min 2 characters)"),
  customer_phone: z
    .string()
    .trim()
    .refine(isValidSriLankanPhone, "Enter a valid Sri Lankan phone number (e.g. 0771234567)"),
  delivery_address: z.string().trim().min(5, "Full delivery address is required"),
  city: z.string().trim().min(2, "City is required"),
  district: z.string().trim().min(2, "District is required"),
  product_code: z.string().trim().min(2, "Product / dress code is required"),
  product_name: z.string().max(160).optional().or(z.literal("")),
  size: z.enum(["XS", "S", "M", "L", "XL", "XXL", "Custom"]),
  custom_size_details: z.string().max(250).optional().or(z.literal("")),
  quantity: z.coerce.number().int().min(1, "Quantity must be at least 1").max(1000),
  product_subtotal: z.coerce.number().min(0, "Subtotal cannot be negative"),
  discount: z.coerce.number().min(0, "Discount cannot be negative").default(0),
  delivery_fee: z.coerce.number().min(0, "Delivery fee cannot be negative").default(0),
  amount_paid: z.coerce.number().min(0, "Paid amount cannot be negative").default(0),
  payment_method: z.enum(["COD", "BANK_TRANSFER", "CASH", "OTHER"]),
  payment_status: z.enum([
    "PAID",
    "UNPAID",
    "PARTIALLY_PAID",
    "VERIFICATION_PENDING",
    "REFUNDED",
  ]),
  payment_reference: z.string().max(120).optional().or(z.literal("")),
  payment_proof_url: z.string().max(500).optional().or(z.literal("")),
  order_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid order date"),
  expected_dispatch_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid expected dispatch date"),
  courier_id: z.string().uuid().optional().nullable().or(z.literal("")),
  tracking_number: z.string().max(120).optional().or(z.literal("")),
  courier_reference_number: z.string().max(120).optional().or(z.literal("")),
  notes: z.string().max(2000).optional().or(z.literal("")),
}).refine(
  (data) => data.size !== "Custom" || (data.custom_size_details && data.custom_size_details.trim().length > 0),
  {
    message: "Please enter custom size measurements or notes",
    path: ["custom_size_details"],
  }
);

export type OrderFormValues = z.infer<typeof orderFormSchema>;

export const orderItemInputSchema = z.object({
  id: z.string().optional(),
  product_code: z.string().max(60).optional().or(z.literal("")),
  product_name: z.string().trim().min(1, "Product name is required").max(200),
  size: z.enum(["XS", "S", "M", "L", "XL", "XXL", "Custom"]).default("M"),
  size_label: z.string().max(80).optional().nullable().or(z.literal("")),
  colour: z.string().max(80).optional().nullable().or(z.literal("")),
  quantity: z.coerce.number().int().min(1, "Quantity must be at least 1").max(10000),
  unit_price: z.coerce.number().min(0, "Unit price cannot be negative").default(0),
});

export const orderCrudUpdateSchema = z.object({
  order_number: z.string().trim().min(1).max(80).optional(),
  order_source: z
    .enum(["website", "facebook", "instagram", "whatsapp", "other"])
    .optional(),
  customer_name: z.string().trim().min(2, "Customer name is required (min 2 characters)"),
  customer_phone: z
    .string()
    .trim()
    .refine(isValidSriLankanPhone, "Enter a valid Sri Lankan contact number (e.g. 0771234567)"),
  delivery_address: z.string().trim().min(3, "Delivery address is required"),
  city: z.string().trim().max(120).optional().or(z.literal("")),
  district: z.string().trim().max(120).optional().or(z.literal("")),
  order_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid order date"),
  expected_dispatch_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid expected dispatch date")
    .optional(),
  items: z.array(orderItemInputSchema).min(1).optional(),
  product_code: z.string().trim().max(100).optional().or(z.literal("")),
  product_name: z.string().max(200).optional().nullable().or(z.literal("")),
  size: z.enum(["XS", "S", "M", "L", "XL", "XXL", "Custom"]).optional(),
  custom_size_details: z.string().max(250).optional().nullable().or(z.literal("")),
  colour: z.string().max(120).optional().nullable().or(z.literal("")),
  quantity: z.coerce.number().int().min(1).max(10000).optional(),
  product_subtotal: z.coerce.number().min(0).optional(),
  discount: z.coerce.number().min(0).default(0),
  delivery_fee: z.coerce.number().min(0).default(0),
  grand_total: z.coerce.number().min(0).optional(),
  payment_method: z.enum(["COD", "BANK_TRANSFER", "CASH", "OTHER"]).optional(),
  payment_status: z
    .enum(["PAID", "UNPAID", "PARTIALLY_PAID", "VERIFICATION_PENDING", "REFUNDED"])
    .optional(),
  courier_id: z.string().optional().nullable().or(z.literal("")),
  courier_name: z.string().max(120).optional().nullable().or(z.literal("")),
  tracking_number: z.string().max(120).optional().nullable().or(z.literal("")),
  courier_reference_number: z.string().max(120).optional().nullable().or(z.literal("")),
  order_status: z
    .enum([
      "NEW",
      "CONFIRMED",
      "PROCESSING",
      "READY_TO_DISPATCH",
      "DISPATCHED",
      "DELIVERED",
      "RETURNED",
      "CANCELLED",
      "ON_HOLD",
      "DELIVERY_FAILED",
    ])
    .optional(),
  return_reason: z.string().max(250).optional().nullable().or(z.literal("")),
  notes: z.string().max(2000).optional().nullable().or(z.literal("")),
});

export type OrderCrudUpdateValues = z.infer<typeof orderCrudUpdateSchema>;

export const orderCrudCreateSchema = z.object({
  order_number: z.string().trim().max(80).optional().nullable().or(z.literal("")),
  submission_token: z.string().uuid().optional().nullable(),
  order_source: z
    .enum(["website", "facebook", "instagram", "whatsapp", "other"])
    .default("whatsapp"),
  customer_id: z.string().uuid().optional().nullable(),
  customer_name: z.string().trim().min(2, "Customer name is required (min 2 characters)"),
  customer_phone: z
    .string()
    .trim()
    .refine(isValidSriLankanPhone, "Enter a valid Sri Lankan contact number (e.g. 0771234567)"),
  delivery_address: z.string().trim().min(3, "Delivery address is required"),
  city: z.string().trim().max(120).optional().or(z.literal("")),
  district: z.string().trim().max(120).optional().or(z.literal("")),
  order_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid order date"),
  expected_dispatch_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid expected dispatch date")
    .optional(),
  items: z.array(orderItemInputSchema).min(1),
  discount: z.coerce.number().min(0).default(0),
  delivery_fee: z.coerce.number().min(0).default(0),
  grand_total: z.coerce.number().min(0).optional(),
  amount_paid: z.coerce.number().min(0).optional(),
  payment_method: z.enum(["COD", "BANK_TRANSFER", "CASH", "OTHER"]).default("COD"),
  payment_status: z
    .enum(["PAID", "UNPAID", "PARTIALLY_PAID", "VERIFICATION_PENDING", "REFUNDED"])
    .default("UNPAID"),
  courier_id: z.string().optional().nullable().or(z.literal("")),
  courier_name: z.string().max(120).optional().nullable().or(z.literal("")),
  tracking_number: z.string().max(120).optional().nullable().or(z.literal("")),
  order_status: z
    .enum([
      "NEW",
      "CONFIRMED",
      "PROCESSING",
      "READY_TO_DISPATCH",
      "DISPATCHED",
      "DELIVERED",
      "RETURNED",
      "CANCELLED",
      "ON_HOLD",
      "DELIVERY_FAILED",
    ])
    .default("CONFIRMED"),
  return_reason: z.string().max(250).optional().nullable().or(z.literal("")),
  notes: z.string().max(2000).optional().nullable().or(z.literal("")),
});

export type OrderCrudCreateValues = z.infer<typeof orderCrudCreateSchema>;

export const returnOrderSchema = z.object({
  return_reason: z.string().trim().min(2, "Return reason is required"),
  return_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Valid return date is required"),
  return_notes: z.string().max(1000).optional().or(z.literal("")),
});

export type ReturnOrderFormValues = z.infer<typeof returnOrderSchema>;

export const paymentRecordSchema = z.object({
  transaction_type: z.enum(["PAYMENT", "REFUND", "ADJUSTMENT"]),
  amount: z.coerce.number().min(0, "Amount cannot be negative"),
  payment_method: z.enum(["COD", "BANK_TRANSFER", "CASH", "OTHER"]),
  payment_status: z.enum([
    "PAID",
    "UNPAID",
    "PARTIALLY_PAID",
    "VERIFICATION_PENDING",
    "REFUNDED",
  ]),
  reference_number: z.string().max(120).optional().or(z.literal("")),
  proof_url: z.string().max(500).optional().or(z.literal("")),
  notes: z.string().max(500).optional().or(z.literal("")),
  confirm_payment: z.boolean().default(false),
});

export type PaymentRecordFormValues = z.infer<typeof paymentRecordSchema>;

export const courierFormSchema = z.object({
  name: z.string().trim().min(2, "Courier company name is required"),
  code: z
    .string()
    .trim()
    .min(2, "Short code is required")
    .max(20)
    .regex(/^[A-Za-z0-9_-]+$/, "Code can only contain letters, numbers, - and _"),
  contact_number: z.string().max(40).optional().or(z.literal("")),
  service_info: z.string().max(500).optional().or(z.literal("")),
  is_active: z.boolean().default(true),
  sheet_title: z.string().max(100).optional().or(z.literal("")),
  include_cod_column: z.boolean().default(true),
  include_tracking_column: z.boolean().default(true),
  include_notes_column: z.boolean().default(false),
});

export type CourierFormValues = z.infer<typeof courierFormSchema>;

export const staffCreateSchema = z.object({
  full_name: z.string().trim().min(2, "Full name is required"),
  email: z.string().trim().email("Valid email address is required"),
  phone: z.string().max(25).optional().or(z.literal("")),
  password: z.string().min(8, "Password must be at least 8 characters"),
  role: z.enum(["admin", "supervisor", "order_staff", "dispatch_staff", "delivery_manager"]),
});

export type StaffCreateValues = z.infer<typeof staffCreateSchema>;
