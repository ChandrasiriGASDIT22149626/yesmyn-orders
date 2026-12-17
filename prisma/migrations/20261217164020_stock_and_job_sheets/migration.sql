-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('INITIAL', 'MANUAL_ADD', 'MANUAL_SET', 'ORDER_ALLOCATE', 'ORDER_RELEASE', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "ProductionReqStatus" AS ENUM ('OPEN', 'PARTIALLY_ASSIGNED', 'FULFILLED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "JobSheetStatus" AS ENUM ('PENDING', 'IN_PRODUCTION', 'COMPLETED');

-- CreateTable
CREATE TABLE "stock_items" (
    "id" TEXT NOT NULL,
    "style_code" TEXT NOT NULL,
    "style_key" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "size_key" TEXT NOT NULL,
    "colour" TEXT NOT NULL,
    "colour_key" TEXT NOT NULL,
    "available_quantity" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" TEXT NOT NULL,
    "stock_item_id" TEXT NOT NULL,
    "movement_type" "StockMovementType" NOT NULL,
    "quantity_delta" INTEGER NOT NULL,
    "previous_qty" INTEGER NOT NULL,
    "new_qty" INTEGER NOT NULL,
    "order_id" TEXT,
    "order_number" TEXT,
    "notes" TEXT,
    "actor_id" TEXT,
    "actor_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_allocations" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "order_item_id" TEXT NOT NULL,
    "stock_item_id" TEXT,
    "style_key" TEXT NOT NULL,
    "size_key" TEXT NOT NULL,
    "colour_key" TEXT NOT NULL,
    "allocated_qty" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_requirements" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "order_item_id" TEXT NOT NULL,
    "order_number" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "style_code" TEXT NOT NULL,
    "style_key" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "size_key" TEXT NOT NULL,
    "colour" TEXT NOT NULL,
    "colour_key" TEXT NOT NULL,
    "required_qty" INTEGER NOT NULL,
    "allocated_qty" INTEGER NOT NULL DEFAULT 0,
    "shortage_qty" INTEGER NOT NULL DEFAULT 0,
    "assigned_qty" INTEGER NOT NULL DEFAULT 0,
    "unassigned_qty" INTEGER NOT NULL DEFAULT 0,
    "status" "ProductionReqStatus" NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "production_requirements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_sheets" (
    "id" TEXT NOT NULL,
    "job_sheet_number" TEXT NOT NULL,
    "generated_date" TEXT NOT NULL,
    "total_quantity" INTEGER NOT NULL DEFAULT 0,
    "product_count" INTEGER NOT NULL DEFAULT 0,
    "status" "JobSheetStatus" NOT NULL DEFAULT 'PENDING',
    "prepared_by" TEXT,
    "checked_by" TEXT,
    "approved_by" TEXT,
    "notes" TEXT,
    "created_by" TEXT,
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "job_sheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_sheet_items" (
    "id" TEXT NOT NULL,
    "job_sheet_id" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "style_code" TEXT NOT NULL,
    "style_key" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "size_key" TEXT NOT NULL,
    "colour" TEXT NOT NULL,
    "colour_key" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "job_sheet_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_sheet_requirement_allocations" (
    "id" TEXT NOT NULL,
    "job_sheet_item_id" TEXT NOT NULL,
    "production_requirement_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "job_sheet_requirement_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_items_style_key_idx" ON "stock_items"("style_key");

-- CreateIndex
CREATE INDEX "stock_items_size_key_idx" ON "stock_items"("size_key");

-- CreateIndex
CREATE INDEX "stock_items_colour_key_idx" ON "stock_items"("colour_key");

-- CreateIndex
CREATE UNIQUE INDEX "stock_items_style_key_size_key_colour_key_key" ON "stock_items"("style_key", "size_key", "colour_key");

-- CreateIndex
CREATE INDEX "stock_movements_stock_item_id_created_at_idx" ON "stock_movements"("stock_item_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "stock_movements_order_id_idx" ON "stock_movements"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_allocations_order_item_id_key" ON "stock_allocations"("order_item_id");

-- CreateIndex
CREATE INDEX "stock_allocations_order_id_idx" ON "stock_allocations"("order_id");

-- CreateIndex
CREATE INDEX "stock_allocations_stock_item_id_idx" ON "stock_allocations"("stock_item_id");

-- CreateIndex
CREATE INDEX "stock_allocations_style_key_size_key_colour_key_idx" ON "stock_allocations"("style_key", "size_key", "colour_key");

-- CreateIndex
CREATE UNIQUE INDEX "production_requirements_order_item_id_key" ON "production_requirements"("order_item_id");

-- CreateIndex
CREATE INDEX "production_requirements_order_id_idx" ON "production_requirements"("order_id");

-- CreateIndex
CREATE INDEX "production_requirements_style_key_size_key_colour_key_idx" ON "production_requirements"("style_key", "size_key", "colour_key");

-- CreateIndex
CREATE INDEX "production_requirements_unassigned_qty_idx" ON "production_requirements"("unassigned_qty");

-- CreateIndex
CREATE INDEX "production_requirements_status_idx" ON "production_requirements"("status");

-- CreateIndex
CREATE UNIQUE INDEX "job_sheets_job_sheet_number_key" ON "job_sheets"("job_sheet_number");

-- CreateIndex
CREATE INDEX "job_sheets_generated_date_idx" ON "job_sheets"("generated_date" DESC);

-- CreateIndex
CREATE INDEX "job_sheets_status_idx" ON "job_sheets"("status");

-- CreateIndex
CREATE INDEX "job_sheets_created_at_idx" ON "job_sheets"("created_at" DESC);

-- CreateIndex
CREATE INDEX "job_sheet_items_job_sheet_id_idx" ON "job_sheet_items"("job_sheet_id");

-- CreateIndex
CREATE INDEX "job_sheet_requirement_allocations_job_sheet_item_id_idx" ON "job_sheet_requirement_allocations"("job_sheet_item_id");

-- CreateIndex
CREATE INDEX "job_sheet_requirement_allocations_production_requirement_id_idx" ON "job_sheet_requirement_allocations"("production_requirement_id");

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_stock_item_id_fkey" FOREIGN KEY ("stock_item_id") REFERENCES "stock_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_allocations" ADD CONSTRAINT "stock_allocations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_allocations" ADD CONSTRAINT "stock_allocations_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_allocations" ADD CONSTRAINT "stock_allocations_stock_item_id_fkey" FOREIGN KEY ("stock_item_id") REFERENCES "stock_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_requirements" ADD CONSTRAINT "production_requirements_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_requirements" ADD CONSTRAINT "production_requirements_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_sheet_items" ADD CONSTRAINT "job_sheet_items_job_sheet_id_fkey" FOREIGN KEY ("job_sheet_id") REFERENCES "job_sheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_sheet_requirement_allocations" ADD CONSTRAINT "job_sheet_requirement_allocations_job_sheet_item_id_fkey" FOREIGN KEY ("job_sheet_item_id") REFERENCES "job_sheet_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_sheet_requirement_allocations" ADD CONSTRAINT "job_sheet_requirement_allocations_production_requirement_i_fkey" FOREIGN KEY ("production_requirement_id") REFERENCES "production_requirements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
