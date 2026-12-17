-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('admin', 'supervisor', 'order_staff', 'dispatch_staff', 'delivery_manager');

-- CreateEnum
CREATE TYPE "OrderSource" AS ENUM ('website', 'facebook', 'instagram', 'whatsapp', 'other');

-- CreateEnum
CREATE TYPE "IntakeType" AS ENUM ('manual', 'auto_import');

-- CreateEnum
CREATE TYPE "OrderSize" AS ENUM ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'Custom');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('NEW', 'CONFIRMED', 'PROCESSING', 'READY_TO_DISPATCH', 'DISPATCHED', 'DELIVERED', 'RETURNED', 'CANCELLED', 'ON_HOLD', 'DELIVERY_FAILED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('COD', 'BANK_TRANSFER', 'CASH', 'OTHER');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PAID', 'UNPAID', 'PARTIALLY_PAID', 'VERIFICATION_PENDING', 'REFUNDED');

-- CreateEnum
CREATE TYPE "TransactionType" AS ENUM ('PAYMENT', 'REFUND', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "WebsiteImportStatus" AS ENUM ('imported', 'duplicate', 'failed');

-- CreateTable
CREATE TABLE "counters" (
    "id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "counters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_users" (
    "id" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "password_hash" TEXT NOT NULL,
    "role" "StaffRole" NOT NULL DEFAULT 'order_staff',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMP(3),
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "business_name" TEXT NOT NULL DEFAULT 'YESMYN',
    "business_phone" TEXT,
    "business_address" TEXT,
    "currency_code" TEXT NOT NULL DEFAULT 'LKR',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Colombo',
    "order_prefix" TEXT NOT NULL DEFAULT 'YES-',
    "default_delivery_fee" DOUBLE PRECISION NOT NULL DEFAULT 350,
    "allow_supervisor_payment_confirm" BOOLEAN NOT NULL DEFAULT true,
    "website_integration_enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courier_companies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "contact_number" TEXT,
    "service_info" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "export_preferences" JSONB NOT NULL DEFAULT '{"include_cod_column":true,"include_tracking_column":true,"include_notes_column":false,"sheet_title":"YESMYN COURIER DISPATCH"}',
    "api_config" JSONB NOT NULL DEFAULT '{"enabled":false,"provider_type":"manual","endpoint_url":null}',
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "courier_companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "alt_phone" TEXT,
    "email" TEXT,
    "notes" TEXT,
    "total_orders" INTEGER NOT NULL DEFAULT 0,
    "total_purchase_value" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "last_order_at" TIMESTAMP(3),
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_addresses" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT 'Primary',
    "address_line" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" TEXT NOT NULL,
    "order_number" TEXT NOT NULL,
    "submission_token" TEXT,
    "order_source" "OrderSource" NOT NULL DEFAULT 'whatsapp',
    "intake_type" "IntakeType" NOT NULL DEFAULT 'manual',
    "external_order_id" TEXT,
    "customer_id" TEXT NOT NULL,
    "customer_address_id" TEXT,
    "customer_name" TEXT NOT NULL,
    "customer_phone" TEXT NOT NULL,
    "delivery_address" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "product_code" TEXT NOT NULL,
    "product_name" TEXT,
    "size" "OrderSize" NOT NULL,
    "custom_size_details" TEXT,
    "colour" TEXT,
    "quantity" INTEGER NOT NULL,
    "product_subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "discount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "delivery_fee" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "grand_total" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "amount_paid" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "outstanding_balance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cod_collection_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "payment_method" "PaymentMethod" NOT NULL DEFAULT 'COD',
    "payment_status" "PaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "payment_reference" TEXT,
    "payment_proof_url" TEXT,
    "payment_confirmation_date" TIMESTAMP(3),
    "payment_confirmed_by" TEXT,
    "order_status" "OrderStatus" NOT NULL DEFAULT 'NEW',
    "order_date" TEXT NOT NULL,
    "expected_dispatch_date" TEXT NOT NULL,
    "courier_id" TEXT,
    "courier_name" TEXT,
    "tracking_number" TEXT,
    "courier_reference_number" TEXT,
    "dispatched_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "returned_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "last_exported_at" TIMESTAMP(3),
    "export_count" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "created_by" TEXT,
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "product_code" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "size" "OrderSize" NOT NULL,
    "size_label" TEXT,
    "colour" TEXT,
    "quantity" INTEGER NOT NULL,
    "unit_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "line_total" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_status_history" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "previous_status" "OrderStatus",
    "new_status" "OrderStatus" NOT NULL,
    "is_restore" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "changed_by" TEXT,
    "changed_by_name" TEXT,
    "changed_by_role" TEXT,
    "changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_transactions" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "transaction_type" "TransactionType" NOT NULL,
    "payment_method" "PaymentMethod" NOT NULL,
    "payment_status_after" "PaymentStatus" NOT NULL,
    "reference_number" TEXT,
    "proof_url" TEXT,
    "notes" TEXT,
    "recorded_by" TEXT,
    "recorded_by_name" TEXT,
    "confirmed_by" TEXT,
    "transaction_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "return_records" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "return_reason" TEXT NOT NULL,
    "return_date" TEXT NOT NULL,
    "return_notes" TEXT,
    "courier_id" TEXT,
    "courier_name" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "restored_at" TIMESTAMP(3),
    "restored_by" TEXT,
    "recorded_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "return_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_activity_logs" (
    "id" TEXT NOT NULL,
    "staff_id" TEXT,
    "staff_name" TEXT,
    "action_type" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT,
    "order_id" TEXT,
    "order_number" TEXT,
    "description" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_activity_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_order_imports" (
    "id" TEXT NOT NULL,
    "order_source" "OrderSource" NOT NULL DEFAULT 'website',
    "external_order_id" TEXT NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "raw_payload" JSONB NOT NULL,
    "import_status" "WebsiteImportStatus" NOT NULL,
    "order_id" TEXT,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "website_order_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courier_export_batches" (
    "id" TEXT NOT NULL,
    "dispatch_date" TEXT NOT NULL,
    "courier_id" TEXT,
    "courier_name" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "order_count" INTEGER NOT NULL,
    "order_ids" TEXT[],
    "exported_by" TEXT,
    "exported_by_name" TEXT,
    "exported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "courier_export_batches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "staff_users_email_key" ON "staff_users"("email");

-- CreateIndex
CREATE INDEX "staff_users_role_idx" ON "staff_users"("role");

-- CreateIndex
CREATE INDEX "staff_users_is_active_idx" ON "staff_users"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "courier_companies_name_key" ON "courier_companies"("name");

-- CreateIndex
CREATE UNIQUE INDEX "courier_companies_code_key" ON "courier_companies"("code");

-- CreateIndex
CREATE INDEX "courier_companies_is_active_idx" ON "courier_companies"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "customers_phone_key" ON "customers"("phone");

-- CreateIndex
CREATE INDEX "customers_full_name_idx" ON "customers"("full_name");

-- CreateIndex
CREATE INDEX "customer_addresses_customer_id_idx" ON "customer_addresses"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_order_number_key" ON "orders"("order_number");

-- CreateIndex
CREATE UNIQUE INDEX "orders_submission_token_key" ON "orders"("submission_token");

-- CreateIndex
CREATE INDEX "orders_order_status_idx" ON "orders"("order_status");

-- CreateIndex
CREATE INDEX "orders_payment_status_idx" ON "orders"("payment_status");

-- CreateIndex
CREATE INDEX "orders_order_date_idx" ON "orders"("order_date" DESC);

-- CreateIndex
CREATE INDEX "orders_expected_dispatch_date_idx" ON "orders"("expected_dispatch_date");

-- CreateIndex
CREATE INDEX "orders_courier_id_idx" ON "orders"("courier_id");

-- CreateIndex
CREATE INDEX "orders_customer_id_idx" ON "orders"("customer_id");

-- CreateIndex
CREATE INDEX "orders_customer_phone_idx" ON "orders"("customer_phone");

-- CreateIndex
CREATE INDEX "orders_product_code_idx" ON "orders"("product_code");

-- CreateIndex
CREATE INDEX "orders_created_at_idx" ON "orders"("created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "orders_order_source_external_order_id_key" ON "orders"("order_source", "external_order_id");

-- CreateIndex
CREATE INDEX "order_items_order_id_idx" ON "order_items"("order_id");

-- CreateIndex
CREATE INDEX "order_status_history_order_id_changed_at_idx" ON "order_status_history"("order_id", "changed_at" DESC);

-- CreateIndex
CREATE INDEX "payment_transactions_order_id_transaction_date_idx" ON "payment_transactions"("order_id", "transaction_date" DESC);

-- CreateIndex
CREATE INDEX "return_records_order_id_idx" ON "return_records"("order_id");

-- CreateIndex
CREATE INDEX "return_records_return_date_idx" ON "return_records"("return_date" DESC);

-- CreateIndex
CREATE INDEX "return_records_is_active_idx" ON "return_records"("is_active");

-- CreateIndex
CREATE INDEX "staff_activity_logs_staff_id_created_at_idx" ON "staff_activity_logs"("staff_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "staff_activity_logs_action_type_idx" ON "staff_activity_logs"("action_type");

-- CreateIndex
CREATE INDEX "staff_activity_logs_created_at_idx" ON "staff_activity_logs"("created_at" DESC);

-- CreateIndex
CREATE INDEX "website_order_imports_order_source_external_order_id_idx" ON "website_order_imports"("order_source", "external_order_id");

-- CreateIndex
CREATE INDEX "website_order_imports_created_at_idx" ON "website_order_imports"("created_at" DESC);

-- CreateIndex
CREATE INDEX "courier_export_batches_dispatch_date_idx" ON "courier_export_batches"("dispatch_date" DESC);

-- CreateIndex
CREATE INDEX "courier_export_batches_exported_at_idx" ON "courier_export_batches"("exported_at" DESC);

-- AddForeignKey
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_address_id_fkey" FOREIGN KEY ("customer_address_id") REFERENCES "customer_addresses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "courier_companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_records" ADD CONSTRAINT "return_records_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_records" ADD CONSTRAINT "return_records_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "courier_companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_activity_logs" ADD CONSTRAINT "staff_activity_logs_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_activity_logs" ADD CONSTRAINT "staff_activity_logs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_order_imports" ADD CONSTRAINT "website_order_imports_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courier_export_batches" ADD CONSTRAINT "courier_export_batches_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "courier_companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
