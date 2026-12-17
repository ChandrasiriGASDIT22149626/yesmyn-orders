import crypto from "crypto";
import mongoose, { Schema, type Model } from "mongoose";

const uuidDefault = () => crypto.randomUUID();

// 1. Atomic Sequence Counter (for YES-000001 order numbers)
export interface CounterDoc {
  _id: string;
  seq: number;
}

const CounterSchema = new Schema<CounterDoc>(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true, default: 0 },
  },
  { collection: "counters", versionKey: false }
);

export const CounterModel: Model<CounterDoc> =
  mongoose.models.Counter || mongoose.model<CounterDoc>("Counter", CounterSchema);

// 2. Staff Users (Authentication + RBAC)
const StaffUserSchema = new Schema(
  {
    _id: { type: String, default: uuidDefault },
    full_name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, default: null },
    password_hash: { type: String, required: true, select: false },
    role: {
      type: String,
      enum: ["admin", "supervisor", "order_staff", "dispatch_staff", "delivery_manager"],
      required: true,
      default: "order_staff",
    },
    is_active: { type: Boolean, required: true, default: true },
    last_login_at: { type: Date, default: null },
    created_by: { type: String, default: null },
  },
  {
    collection: "staff_users",
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    versionKey: false,
  }
);
StaffUserSchema.index({ role: 1 });
StaffUserSchema.index({ is_active: 1 });

export const StaffUserModel =
  mongoose.models.StaffUser || mongoose.model("StaffUser", StaffUserSchema);

// 3. System Settings (Singleton)
const SystemSettingsSchema = new Schema(
  {
    _id: { type: String, default: "singleton" },
    business_name: { type: String, required: true, default: "YESMYN" },
    business_phone: { type: String, default: null },
    business_address: { type: String, default: null },
    currency_code: { type: String, required: true, default: "LKR" },
    timezone: { type: String, required: true, default: "Asia/Colombo" },
    order_prefix: { type: String, required: true, default: "YES-" },
    default_delivery_fee: { type: Number, required: true, default: 350, min: 0 },
    allow_supervisor_payment_confirm: { type: Boolean, required: true, default: true },
    website_integration_enabled: { type: Boolean, required: true, default: true },
    updated_by: { type: String, default: null },
  },
  {
    collection: "system_settings",
    timestamps: { createdAt: false, updatedAt: "updated_at" },
    versionKey: false,
  }
);

export const SystemSettingsModel =
  mongoose.models.SystemSettings ||
  mongoose.model("SystemSettings", SystemSettingsSchema);

// 4. Courier Companies
const CourierCompanySchema = new Schema(
  {
    _id: { type: String, default: uuidDefault },
    name: { type: String, required: true, unique: true, trim: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    contact_number: { type: String, default: null },
    service_info: { type: String, default: null },
    is_active: { type: Boolean, required: true, default: true },
    export_preferences: {
      type: Schema.Types.Mixed,
      default: () => ({
        include_cod_column: true,
        include_tracking_column: true,
        include_notes_column: false,
        sheet_title: "YESMYN COURIER DISPATCH",
      }),
    },
    api_config: {
      type: Schema.Types.Mixed,
      default: () => ({
        enabled: false,
        provider_type: "manual",
        endpoint_url: null,
      }),
    },
    created_by: { type: String, default: null },
  },
  {
    collection: "courier_companies",
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    versionKey: false,
  }
);
CourierCompanySchema.index({ is_active: 1 });

export const CourierCompanyModel =
  mongoose.models.CourierCompany ||
  mongoose.model("CourierCompany", CourierCompanySchema);

// 5. Customers (with embedded multi-addresses)
const CustomerAddressSubSchema = new Schema(
  {
    id: { type: String, default: uuidDefault },
    customer_id: { type: String, required: true },
    label: { type: String, required: true, default: "Primary" },
    address_line: { type: String, required: true },
    city: { type: String, required: true },
    district: { type: String, required: true },
    is_default: { type: Boolean, required: true, default: false },
    created_at: { type: Date, default: () => new Date() },
    updated_at: { type: Date, default: () => new Date() },
  },
  { _id: false }
);

const CustomerSchema = new Schema(
  {
    _id: { type: String, default: uuidDefault },
    full_name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, unique: true, trim: true },
    alt_phone: { type: String, default: null },
    email: { type: String, default: null },
    notes: { type: String, default: null },
    total_orders: { type: Number, required: true, default: 0 },
    total_purchase_value: { type: Number, required: true, default: 0 },
    last_order_at: { type: Date, default: null },
    addresses: { type: [CustomerAddressSubSchema], default: [] },
    created_by: { type: String, default: null },
  },
  {
    collection: "customers",
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    versionKey: false,
  }
);
CustomerSchema.index({ full_name: 1 });

export const CustomerModel =
  mongoose.models.Customer || mongoose.model("Customer", CustomerSchema);

// 6. Orders
const OrderItemSubSchema = new Schema(
  {
    id: { type: String, default: uuidDefault },
    product_code: { type: String, required: true, trim: true },
    product_name: { type: String, required: true, trim: true },
    size: {
      type: String,
      enum: ["XS", "S", "M", "L", "XL", "XXL", "Custom"],
      required: true,
    },
    size_label: { type: String, default: null },
    colour: { type: String, default: null },
    quantity: { type: Number, required: true, min: 1 },
    unit_price: { type: Number, required: true, default: 0, min: 0 },
    line_total: { type: Number, required: true, default: 0, min: 0 },
  },
  { _id: false }
);

const OrderSchema = new Schema(
  {
    _id: { type: String, default: uuidDefault },
    order_number: { type: String, required: true, unique: true },
    submission_token: { type: String, default: null },
    order_source: {
      type: String,
      enum: ["website", "facebook", "instagram", "whatsapp", "other"],
      required: true,
      default: "whatsapp",
    },
    intake_type: {
      type: String,
      enum: ["manual", "auto_import"],
      required: true,
      default: "manual",
    },
    external_order_id: { type: String, default: null },

    customer_id: { type: String, required: true },
    customer_address_id: { type: String, default: null },
    customer_name: { type: String, required: true },
    customer_phone: { type: String, required: true },
    delivery_address: { type: String, required: true },
    city: { type: String, required: true },
    district: { type: String, required: true },

    product_code: { type: String, required: true, uppercase: true, trim: true },
    product_name: { type: String, default: null },
    size: {
      type: String,
      enum: ["XS", "S", "M", "L", "XL", "XXL", "Custom"],
      required: true,
    },
    custom_size_details: { type: String, default: null },
    colour: { type: String, default: null },
    quantity: { type: Number, required: true, min: 1 },
    items: { type: [OrderItemSubSchema], default: [] },

    product_subtotal: { type: Number, required: true, default: 0, min: 0 },
    discount: { type: Number, required: true, default: 0, min: 0 },
    delivery_fee: { type: Number, required: true, default: 0, min: 0 },
    grand_total: { type: Number, required: true, default: 0, min: 0 },
    amount_paid: { type: Number, required: true, default: 0, min: 0 },
    outstanding_balance: { type: Number, required: true, default: 0, min: 0 },
    cod_collection_amount: { type: Number, required: true, default: 0, min: 0 },

    payment_method: {
      type: String,
      enum: ["COD", "BANK_TRANSFER", "CASH", "OTHER"],
      required: true,
      default: "COD",
    },
    payment_status: {
      type: String,
      enum: ["PAID", "UNPAID", "PARTIALLY_PAID", "VERIFICATION_PENDING", "REFUNDED"],
      required: true,
      default: "UNPAID",
    },
    payment_reference: { type: String, default: null },
    payment_proof_url: { type: String, default: null },
    payment_confirmation_date: { type: Date, default: null },
    payment_confirmed_by: { type: String, default: null },

    order_status: {
      type: String,
      enum: [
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
      ],
      required: true,
      default: "NEW",
    },
    order_date: { type: String, required: true },
    expected_dispatch_date: { type: String, required: true },
    courier_id: { type: String, default: null },
    courier_name: { type: String, default: null },
    tracking_number: { type: String, default: null },
    courier_reference_number: { type: String, default: null },

    dispatched_at: { type: Date, default: null },
    delivered_at: { type: Date, default: null },
    returned_at: { type: Date, default: null },
    cancelled_at: { type: Date, default: null },

    last_exported_at: { type: Date, default: null },
    export_count: { type: Number, required: true, default: 0 },

    notes: { type: String, default: null },
    created_by: { type: String, default: null },
    updated_by: { type: String, default: null },
  },
  {
    collection: "orders",
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    versionKey: false,
  }
);

OrderSchema.index(
  { submission_token: 1 },
  { unique: true, partialFilterExpression: { submission_token: { $type: "string" } } }
);
OrderSchema.index(
  { order_source: 1, external_order_id: 1 },
  { unique: true, partialFilterExpression: { external_order_id: { $type: "string" } } }
);
OrderSchema.index({ order_status: 1 });
OrderSchema.index({ payment_status: 1 });
OrderSchema.index({ order_date: -1 });
OrderSchema.index({ expected_dispatch_date: 1 });
OrderSchema.index({ courier_id: 1 });
OrderSchema.index({ customer_id: 1 });
OrderSchema.index({ customer_phone: 1 });
OrderSchema.index({ product_code: 1 });
OrderSchema.index({ created_at: -1 });

export const OrderModel =
  mongoose.models.Order || mongoose.model("Order", OrderSchema);

// 7. Order Status History
const OrderStatusHistorySchema = new Schema(
  {
    _id: { type: String, default: uuidDefault },
    order_id: { type: String, required: true, index: true },
    previous_status: { type: String, default: null },
    new_status: { type: String, required: true },
    is_restore: { type: Boolean, required: true, default: false },
    notes: { type: String, default: null },
    changed_by: { type: String, default: null },
    changed_by_name: { type: String, default: null },
    changed_by_role: { type: String, default: null },
    changed_at: { type: Date, default: () => new Date(), index: true },
  },
  { collection: "order_status_history", versionKey: false }
);

export const OrderStatusHistoryModel =
  mongoose.models.OrderStatusHistory ||
  mongoose.model("OrderStatusHistory", OrderStatusHistorySchema);

// 8. Payment Transactions
const PaymentTransactionSchema = new Schema(
  {
    _id: { type: String, default: uuidDefault },
    order_id: { type: String, required: true, index: true },
    amount: { type: Number, required: true },
    transaction_type: {
      type: String,
      enum: ["PAYMENT", "REFUND", "ADJUSTMENT"],
      required: true,
    },
    payment_method: { type: String, required: true },
    payment_status_after: { type: String, required: true },
    reference_number: { type: String, default: null },
    proof_url: { type: String, default: null },
    notes: { type: String, default: null },
    recorded_by: { type: String, default: null },
    recorded_by_name: { type: String, default: null },
    confirmed_by: { type: String, default: null },
    transaction_date: { type: Date, default: () => new Date(), index: true },
  },
  { collection: "payment_transactions", versionKey: false }
);

export const PaymentTransactionModel =
  mongoose.models.PaymentTransaction ||
  mongoose.model("PaymentTransaction", PaymentTransactionSchema);

// 9. Return Records
const ReturnRecordSchema = new Schema(
  {
    _id: { type: String, default: uuidDefault },
    order_id: { type: String, required: true, index: true },
    return_reason: { type: String, required: true },
    return_date: { type: String, required: true, index: true },
    return_notes: { type: String, default: null },
    courier_id: { type: String, default: null },
    courier_name: { type: String, default: null },
    is_active: { type: Boolean, required: true, default: true, index: true },
    restored_at: { type: Date, default: null },
    restored_by: { type: String, default: null },
    recorded_by: { type: String, default: null },
    created_at: { type: Date, default: () => new Date() },
  },
  { collection: "return_records", versionKey: false }
);

export const ReturnRecordModel =
  mongoose.models.ReturnRecord || mongoose.model("ReturnRecord", ReturnRecordSchema);

// 10. Staff Activity Logs
const StaffActivityLogSchema = new Schema(
  {
    _id: { type: String, default: uuidDefault },
    staff_id: { type: String, default: null, index: true },
    staff_name: { type: String, default: null },
    action_type: { type: String, required: true, index: true },
    entity_type: { type: String, required: true },
    entity_id: { type: String, default: null },
    order_id: { type: String, default: null },
    order_number: { type: String, default: null },
    description: { type: String, required: true },
    metadata: { type: Schema.Types.Mixed, default: () => ({}) },
    created_at: { type: Date, default: () => new Date(), index: true },
  },
  { collection: "staff_activity_logs", versionKey: false }
);

export const StaffActivityLogModel =
  mongoose.models.StaffActivityLog ||
  mongoose.model("StaffActivityLog", StaffActivityLogSchema);

// 11. Website Order Imports Log
const WebsiteOrderImportSchema = new Schema(
  {
    _id: { type: String, default: uuidDefault },
    order_source: { type: String, required: true, default: "website" },
    external_order_id: { type: String, required: true },
    payload_hash: { type: String, required: true },
    raw_payload: { type: Schema.Types.Mixed, required: true },
    import_status: {
      type: String,
      enum: ["imported", "duplicate", "failed"],
      required: true,
    },
    order_id: { type: String, default: null },
    error_message: { type: String, default: null },
    created_at: { type: Date, default: () => new Date(), index: true },
  },
  { collection: "website_order_imports", versionKey: false }
);
WebsiteOrderImportSchema.index({ order_source: 1, external_order_id: 1 });

export const WebsiteOrderImportModel =
  mongoose.models.WebsiteOrderImport ||
  mongoose.model("WebsiteOrderImport", WebsiteOrderImportSchema);

// 12. Courier Export Batches
const CourierExportBatchSchema = new Schema(
  {
    _id: { type: String, default: uuidDefault },
    dispatch_date: { type: String, required: true, index: true },
    courier_id: { type: String, default: null },
    courier_name: { type: String, required: true },
    file_name: { type: String, required: true },
    order_count: { type: Number, required: true },
    order_ids: { type: [String], required: true },
    exported_by: { type: String, default: null },
    exported_by_name: { type: String, default: null },
    exported_at: { type: Date, default: () => new Date(), index: true },
  },
  { collection: "courier_export_batches", versionKey: false }
);

export const CourierExportBatchModel =
  mongoose.models.CourierExportBatch ||
  mongoose.model("CourierExportBatch", CourierExportBatchSchema);
