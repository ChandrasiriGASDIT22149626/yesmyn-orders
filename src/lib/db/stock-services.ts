import crypto from "crypto";
import type { Prisma } from "@prisma/client";
import { connectToDatabase, prisma, serializeDoc } from "@/lib/db/prisma";
import { getColomboDateString } from "@/lib/utils/date";
import {
  buildNormalizedStockKey,
  compareSizes,
  normalizeStockColour,
  normalizeStockSize,
  normalizeStyleCode,
} from "@/lib/utils/stock";
import type {
  JobSheetRecord,
  JobSheetStatus,
  OrderStatus,
  ProductionGroupedItem,
  ProductionReqStatus,
  StockItemRecord,
  StockMovementRecord,
} from "@/types/database";

export type DbClient = Prisma.TransactionClient | typeof prisma;

export const ACTIVE_DEMAND_STATUSES: OrderStatus[] = [
  "NEW",
  "CONFIRMED",
  "PROCESSING",
  "READY_TO_DISPATCH",
  "ON_HOLD",
  "DELIVERY_FAILED",
];

const ACTIVE_DEMAND_SET = new Set<string>(ACTIVE_DEMAND_STATUSES);
const CANCELLED_OR_RETURNED_SET = new Set<string>(["CANCELLED", "RETURNED"]);
const SHIPPED_OR_DONE_SET = new Set<string>(["DISPATCHED", "DELIVERED"]);

export interface ActorInfo {
  actor_id: string | null;
  actor_name: string;
}

export interface StockSyncResult {
  allocatedUnits: number;
  shortageUnits: number;
  releasedUnits: number;
}

function computeProductionStatus(
  shortageQty: number,
  assignedQty: number,
  unassignedQty: number
): ProductionReqStatus {
  if (unassignedQty <= 0) return "FULFILLED";
  if (assignedQty > 0 && shortageQty > unassignedQty) return "PARTIALLY_ASSIGNED";
  return "OPEN";
}

function keyString(k: {
  style_key: string;
  size_key: string;
  colour_key: string;
}): string {
  return `${k.style_key}::${k.size_key}::${k.colour_key}`;
}

export async function getNextJobSheetNumber(db: DbClient = prisma): Promise<string> {
  for (let attempt = 0; attempt < 25; attempt++) {
    const counter = await db.counter.upsert({
      where: { id: "job_sheet_number" },
      create: { id: "job_sheet_number", seq: 1 },
      update: { seq: { increment: 1 } },
    });
    const candidate = `YS-JS-${String(counter.seq).padStart(3, "0")}`;
    const exists = await db.jobSheet.findUnique({
      where: { job_sheet_number: candidate },
      select: { id: true },
    });
    if (!exists) return candidate;
  }
  throw new Error("Could not allocate a unique job sheet number.");
}

/**
 * Allocates available stock for waiting active production requirements matching the given keys (FIFO).
 */
export async function rebalanceWaitingRequirementsTx(
  keys: Array<{ style_key: string; size_key: string; colour_key: string }>,
  tx: Prisma.TransactionClient,
  actor: ActorInfo
): Promise<{ allocatedUnits: number }> {
  const uniqueMap = new Map<
    string,
    { style_key: string; size_key: string; colour_key: string }
  >();
  for (const k of keys) {
    uniqueMap.set(keyString(k), k);
  }

  let totalAllocated = 0;

  for (const k of uniqueMap.values()) {
    const stockItem = await tx.stockItem.findUnique({
      where: {
        style_key_size_key_colour_key: {
          style_key: k.style_key,
          size_key: k.size_key,
          colour_key: k.colour_key,
        },
      },
    });
    if (!stockItem || stockItem.available_quantity <= 0) continue;

    let remainingAvailable = stockItem.available_quantity;

    const waitingReqs = await tx.productionRequirement.findMany({
      where: {
        style_key: k.style_key,
        size_key: k.size_key,
        colour_key: k.colour_key,
        unassigned_qty: { gt: 0 },
        status: { in: ["OPEN", "PARTIALLY_ASSIGNED"] },
        order: {
          order_status: { in: ACTIVE_DEMAND_STATUSES },
        },
      },
      orderBy: { created_at: "asc" },
    });

    for (const req of waitingReqs) {
      if (remainingAvailable <= 0) break;
      const take = Math.min(remainingAvailable, req.unassigned_qty);
      if (take <= 0) continue;

      const prevStock = remainingAvailable;
      remainingAvailable -= take;
      totalAllocated += take;

      await tx.stockItem.update({
        where: { id: stockItem.id },
        data: {
          available_quantity: remainingAvailable,
          updated_by: actor.actor_id,
        },
      });

      await tx.stockMovement.create({
        data: {
          stock_item_id: stockItem.id,
          movement_type: "ORDER_ALLOCATE",
          quantity_delta: -take,
          previous_qty: prevStock,
          new_qty: remainingAvailable,
          order_id: req.order_id,
          order_number: req.order_number,
          notes: `Auto-allocated ${take} PCS to ${req.order_number}`,
          actor_id: actor.actor_id,
          actor_name: actor.actor_name,
        },
      });

      await tx.stockAllocation.upsert({
        where: { order_item_id: req.order_item_id },
        create: {
          order_id: req.order_id,
          order_item_id: req.order_item_id,
          stock_item_id: stockItem.id,
          style_key: k.style_key,
          size_key: k.size_key,
          colour_key: k.colour_key,
          allocated_qty: take,
        },
        update: {
          stock_item_id: stockItem.id,
          allocated_qty: { increment: take },
        },
      });

      const nextAllocated = req.allocated_qty + take;
      const nextShortage = Math.max(0, req.required_qty - nextAllocated);
      const nextUnassigned = Math.max(0, nextShortage - req.assigned_qty);
      const nextStatus = computeProductionStatus(
        nextShortage,
        req.assigned_qty,
        nextUnassigned
      );

      await tx.productionRequirement.update({
        where: { id: req.id },
        data: {
          product_name: stockItem.product_name || req.product_name,
          allocated_qty: nextAllocated,
          shortage_qty: nextShortage,
          unassigned_qty: nextUnassigned,
          status: nextStatus,
        },
      });
    }
  }

  return { allocatedUnits: totalAllocated };
}

/**
 * Releases a specific StockAllocation back to StockItem.available_quantity with audit movement.
 */
async function releaseAllocationRecordTx(
  alloc: {
    id: string;
    stock_item_id: string | null;
    style_key: string;
    size_key: string;
    colour_key: string;
    allocated_qty: number;
    order_id: string;
  },
  releaseQty: number,
  orderNumber: string,
  reason: string,
  tx: Prisma.TransactionClient,
  actor: ActorInfo
): Promise<number> {
  const actualRelease = Math.min(alloc.allocated_qty, Math.max(0, releaseQty));
  if (actualRelease <= 0) {
    if (alloc.allocated_qty <= 0) {
      await tx.stockAllocation.delete({ where: { id: alloc.id } });
    }
    return 0;
  }

  const stockItem = alloc.stock_item_id
    ? await tx.stockItem.findUnique({ where: { id: alloc.stock_item_id } })
    : await tx.stockItem.findUnique({
        where: {
          style_key_size_key_colour_key: {
            style_key: alloc.style_key,
            size_key: alloc.size_key,
            colour_key: alloc.colour_key,
          },
        },
      });

  if (stockItem) {
    const prevQty = stockItem.available_quantity;
    const nextQty = prevQty + actualRelease;
    await tx.stockItem.update({
      where: { id: stockItem.id },
      data: {
        available_quantity: nextQty,
        updated_by: actor.actor_id,
      },
    });
    await tx.stockMovement.create({
      data: {
        stock_item_id: stockItem.id,
        movement_type: "ORDER_RELEASE",
        quantity_delta: actualRelease,
        previous_qty: prevQty,
        new_qty: nextQty,
        order_id: alloc.order_id,
        order_number: orderNumber,
        notes: reason,
        actor_id: actor.actor_id,
        actor_name: actor.actor_name,
      },
    });
  }

  const remainingAlloc = alloc.allocated_qty - actualRelease;
  if (remainingAlloc <= 0) {
    await tx.stockAllocation.delete({ where: { id: alloc.id } });
  } else {
    await tx.stockAllocation.update({
      where: { id: alloc.id },
      data: { allocated_qty: remainingAlloc },
    });
  }

  return actualRelease;
}

export async function releaseOrderItemAllocationsTx(
  orderItemIds: string[],
  orderNumber: string,
  tx: Prisma.TransactionClient,
  actor: ActorInfo
): Promise<number> {
  if (orderItemIds.length === 0) return 0;
  const allocations = await tx.stockAllocation.findMany({
    where: { order_item_id: { in: orderItemIds } },
  });

  let releasedTotal = 0;
  const releasedKeys: Array<{
    style_key: string;
    size_key: string;
    colour_key: string;
  }> = [];

  for (const alloc of allocations) {
    const rel = await releaseAllocationRecordTx(
      alloc,
      alloc.allocated_qty,
      orderNumber,
      `Released ${alloc.allocated_qty} PCS (item removed on ${orderNumber})`,
      tx,
      actor
    );
    releasedTotal += rel;
    if (rel > 0) {
      releasedKeys.push({
        style_key: alloc.style_key,
        size_key: alloc.size_key,
        colour_key: alloc.colour_key,
      });
    }
  }

  if (releasedKeys.length > 0) {
    await rebalanceWaitingRequirementsTx(releasedKeys, tx, actor);
  }

  return releasedTotal;
}

/**
 * Releases all stock allocations for an order before deleting the order.
 */
export async function releaseOrderStockBeforeDeleteTx(
  orderId: string,
  orderNumber: string,
  tx: Prisma.TransactionClient,
  actor: ActorInfo
): Promise<number> {
  const allocations = await tx.stockAllocation.findMany({
    where: { order_id: orderId },
  });

  let releasedTotal = 0;
  const releasedKeys: Array<{
    style_key: string;
    size_key: string;
    colour_key: string;
  }> = [];

  for (const alloc of allocations) {
    const rel = await releaseAllocationRecordTx(
      alloc,
      alloc.allocated_qty,
      orderNumber,
      `Released ${alloc.allocated_qty} PCS due to deleted order ${orderNumber}`,
      tx,
      actor
    );
    releasedTotal += rel;
    if (rel > 0) {
      releasedKeys.push({
        style_key: alloc.style_key,
        size_key: alloc.size_key,
        colour_key: alloc.colour_key,
      });
    }
  }

  if (releasedKeys.length > 0) {
    await rebalanceWaitingRequirementsTx(releasedKeys, tx, actor);
  }

  return releasedTotal;
}

/**
 * Synchronizes an order's stock allocations and production requirements inside a transaction.
 * Guarantees idempotency (never double-counts an order item) and respects order workflow states.
 */
export async function syncOrderStockAndProductionTx(
  orderId: string,
  tx: Prisma.TransactionClient,
  actor: ActorInfo,
  options: { isInitialCreation?: boolean } = {}
): Promise<StockSyncResult> {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });
  if (!order) {
    return { allocatedUnits: 0, shortageUnits: 0, releasedUnits: 0 };
  }

  const existingAllocs = await tx.stockAllocation.findMany({
    where: { order_id: orderId },
  });
  const existingReqs = await tx.productionRequirement.findMany({
    where: { order_id: orderId },
  });

  const keysToRebalance: Array<{
    style_key: string;
    size_key: string;
    colour_key: string;
  }> = [];
  let allocatedUnits = 0;
  let shortageUnits = 0;
  let releasedUnits = 0;

  // 1. Cancelled or Returned orders release allocated stock and clear unassigned requirements
  if (CANCELLED_OR_RETURNED_SET.has(order.order_status)) {
    for (const alloc of existingAllocs) {
      const rel = await releaseAllocationRecordTx(
        alloc,
        alloc.allocated_qty,
        order.order_number,
        `Released ${alloc.allocated_qty} PCS (${order.order_status}) for ${order.order_number}`,
        tx,
        actor
      );
      releasedUnits += rel;
      if (rel > 0) {
        keysToRebalance.push({
          style_key: alloc.style_key,
          size_key: alloc.size_key,
          colour_key: alloc.colour_key,
        });
      }
    }

    for (const req of existingReqs) {
      if (req.assigned_qty > 0) {
        await tx.productionRequirement.update({
          where: { id: req.id },
          data: {
            allocated_qty: 0,
            shortage_qty: 0,
            unassigned_qty: 0,
            status: "CANCELLED",
          },
        });
      } else {
        await tx.productionRequirement.delete({ where: { id: req.id } });
      }
    }

    if (keysToRebalance.length > 0) {
      await rebalanceWaitingRequirementsTx(keysToRebalance, tx, actor);
    }

    return { allocatedUnits: 0, shortageUnits: 0, releasedUnits };
  }

  // 2. Dispatched / Delivered orders
  if (SHIPPED_OR_DONE_SET.has(order.order_status)) {
    if (options.isInitialCreation) {
      // Historical/imported already-delivered orders do not consume current stock or generate production
      return { allocatedUnits: 0, shortageUnits: 0, releasedUnits: 0 };
    }
    // Transitioned from active order: keep physical stock allocations, close unassigned production
    for (const req of existingReqs) {
      if (req.unassigned_qty > 0 || req.status !== "FULFILLED") {
        await tx.productionRequirement.update({
          where: { id: req.id },
          data: {
            unassigned_qty: 0,
            status: "FULFILLED",
          },
        });
      }
    }
    return {
      allocatedUnits: existingAllocs.reduce((s, a) => s + a.allocated_qty, 0),
      shortageUnits: 0,
      releasedUnits: 0,
    };
  }

  // 3. Active demand statuses (NEW, CONFIRMED, PROCESSING, READY_TO_DISPATCH, ON_HOLD, DELIVERY_FAILED)
  if (!ACTIVE_DEMAND_SET.has(order.order_status)) {
    return { allocatedUnits: 0, shortageUnits: 0, releasedUnits: 0 };
  }

  const currentItemIds = new Set(order.items.map((i) => i.id));
  const allocByItemId = new Map(existingAllocs.map((a) => [a.order_item_id, a]));
  const reqByItemId = new Map(existingReqs.map((r) => [r.order_item_id, r]));

  // Clean up allocations / requirements for removed order items
  for (const alloc of existingAllocs) {
    if (!currentItemIds.has(alloc.order_item_id)) {
      const rel = await releaseAllocationRecordTx(
        alloc,
        alloc.allocated_qty,
        order.order_number,
        `Released ${alloc.allocated_qty} PCS (item removed on ${order.order_number})`,
        tx,
        actor
      );
      releasedUnits += rel;
      if (rel > 0) {
        keysToRebalance.push({
          style_key: alloc.style_key,
          size_key: alloc.size_key,
          colour_key: alloc.colour_key,
        });
      }
    }
  }
  for (const req of existingReqs) {
    if (!currentItemIds.has(req.order_item_id)) {
      await tx.productionRequirement.delete({ where: { id: req.id } });
    }
  }

  for (const item of order.items) {
    const norm = buildNormalizedStockKey({
      style_code: item.product_code,
      product_name: item.product_name,
      size: item.size,
      size_label: item.size_label,
      colour: item.colour,
    });

    let existingAlloc = allocByItemId.get(item.id) ?? null;
    const existingReq = reqByItemId.get(item.id) ?? null;

    // If the item's style/size/colour changed during order edit, release old allocation first
    if (
      existingAlloc &&
      (existingAlloc.style_key !== norm.style_key ||
        existingAlloc.size_key !== norm.size_key ||
        existingAlloc.colour_key !== norm.colour_key)
    ) {
      const rel = await releaseAllocationRecordTx(
        existingAlloc,
        existingAlloc.allocated_qty,
        order.order_number,
        `Released ${existingAlloc.allocated_qty} PCS (variant changed on ${order.order_number})`,
        tx,
        actor
      );
      releasedUnits += rel;
      if (rel > 0) {
        keysToRebalance.push({
          style_key: existingAlloc.style_key,
          size_key: existingAlloc.size_key,
          colour_key: existingAlloc.colour_key,
        });
      }
      existingAlloc = null;
    }

    const stockItem = await tx.stockItem.findUnique({
      where: {
        style_key_size_key_colour_key: {
          style_key: norm.style_key,
          size_key: norm.size_key,
          colour_key: norm.colour_key,
        },
      },
    });

    // If order only had style code in product_name (common in Excel imports), enrich from StockItem
    let displayProductName = norm.product_name;
    if (stockItem?.product_name) {
      const upperName = displayProductName.toUpperCase();
      if (upperName === norm.style_key || upperName === norm.style_code.toUpperCase()) {
        displayProductName = stockItem.product_name;
      }
    } else if (norm.style_code !== "Not specified") {
      const siblingStock = await tx.stockItem.findFirst({
        where: { style_key: norm.style_key },
        select: { product_name: true },
      });
      if (siblingStock?.product_name) {
        const upperName = displayProductName.toUpperCase();
        if (upperName === norm.style_key || upperName === norm.style_code.toUpperCase()) {
          displayProductName = siblingStock.product_name;
        }
      }
    }

    const requiredQty = Math.max(1, item.quantity);
    let currentAllocated = existingAlloc?.allocated_qty ?? 0;
    const assignedQty = existingReq?.assigned_qty ?? 0;

    // If order quantity was reduced below currentAllocated + assignedQty, release excess stock
    if (currentAllocated + assignedQty > requiredQty && existingAlloc) {
      const excess = Math.min(
        currentAllocated,
        currentAllocated + assignedQty - requiredQty
      );
      if (excess > 0) {
        const rel = await releaseAllocationRecordTx(
          existingAlloc,
          excess,
          order.order_number,
          `Released ${excess} PCS (quantity reduced on ${order.order_number})`,
          tx,
          actor
        );
        currentAllocated -= rel;
        releasedUnits += rel;
        if (rel > 0) {
          keysToRebalance.push({
            style_key: norm.style_key,
            size_key: norm.size_key,
            colour_key: norm.colour_key,
          });
        }
      }
    }

    // Allocate additional available stock if needed
    const stillNeeded = Math.max(0, requiredQty - currentAllocated - assignedQty);
    if (stillNeeded > 0 && stockItem && stockItem.available_quantity > 0) {
      const take = Math.min(stillNeeded, stockItem.available_quantity);
      const prevStock = stockItem.available_quantity;
      const nextStock = prevStock - take;

      await tx.stockItem.update({
        where: { id: stockItem.id },
        data: {
          available_quantity: nextStock,
          updated_by: actor.actor_id,
        },
      });

      await tx.stockMovement.create({
        data: {
          stock_item_id: stockItem.id,
          movement_type: "ORDER_ALLOCATE",
          quantity_delta: -take,
          previous_qty: prevStock,
          new_qty: nextStock,
          order_id: order.id,
          order_number: order.order_number,
          notes: `Allocated ${take} PCS for order ${order.order_number}`,
          actor_id: actor.actor_id,
          actor_name: actor.actor_name,
        },
      });

      currentAllocated += take;
      await tx.stockAllocation.upsert({
        where: { order_item_id: item.id },
        create: {
          order_id: order.id,
          order_item_id: item.id,
          stock_item_id: stockItem.id,
          style_key: norm.style_key,
          size_key: norm.size_key,
          colour_key: norm.colour_key,
          allocated_qty: currentAllocated,
        },
        update: {
          stock_item_id: stockItem.id,
          allocated_qty: currentAllocated,
        },
      });
    }

    const shortageQty = Math.max(0, requiredQty - currentAllocated);
    const unassignedQty = Math.max(0, shortageQty - assignedQty);
    const reqStatus = computeProductionStatus(
      shortageQty,
      assignedQty,
      unassignedQty
    );

    allocatedUnits += currentAllocated;
    shortageUnits += shortageQty;

    await tx.productionRequirement.upsert({
      where: { order_item_id: item.id },
      create: {
        order_id: order.id,
        order_item_id: item.id,
        order_number: order.order_number,
        product_name: displayProductName,
        style_code: norm.style_code,
        style_key: norm.style_key,
        size: stockItem?.size || norm.size,
        size_key: norm.size_key,
        colour: stockItem?.colour || norm.colour,
        colour_key: norm.colour_key,
        required_qty: requiredQty,
        allocated_qty: currentAllocated,
        shortage_qty: shortageQty,
        assigned_qty: assignedQty,
        unassigned_qty: unassignedQty,
        status: reqStatus,
      },
      update: {
        order_number: order.order_number,
        product_name: displayProductName,
        style_code: norm.style_code,
        style_key: norm.style_key,
        size: stockItem?.size || norm.size,
        size_key: norm.size_key,
        colour: stockItem?.colour || norm.colour,
        colour_key: norm.colour_key,
        required_qty: requiredQty,
        allocated_qty: currentAllocated,
        shortage_qty: shortageQty,
        unassigned_qty: unassignedQty,
        status: reqStatus,
      },
    });
  }

  if (keysToRebalance.length > 0) {
    await rebalanceWaitingRequirementsTx(keysToRebalance, tx, actor);
  }

  return { allocatedUnits, shortageUnits, releasedUnits };
}

// =============================================================================
// Stock Management CRUD & Overview Services
// =============================================================================

export async function listStockItemsWithStats(params?: {
  search?: string;
  size?: string;
  colour?: string;
}): Promise<{
  items: StockItemRecord[];
  availableSizes: string[];
  availableColours: string[];
}> {
  await connectToDatabase();

  const allItems = await prisma.stockItem.findMany({
    orderBy: [{ style_code: "asc" }, { size: "asc" }, { colour: "asc" }],
  });

  const [allocGrouped, reqGrouped] = await Promise.all([
    prisma.stockAllocation.groupBy({
      by: ["style_key", "size_key", "colour_key"],
      _sum: { allocated_qty: true },
    }),
    prisma.productionRequirement.groupBy({
      by: ["style_key", "size_key", "colour_key"],
      where: {
        unassigned_qty: { gt: 0 },
        status: { in: ["OPEN", "PARTIALLY_ASSIGNED"] },
        order: { order_status: { in: ACTIVE_DEMAND_STATUSES } },
      },
      _sum: { unassigned_qty: true },
    }),
  ]);

  const allocMap = new Map<string, number>();
  for (const a of allocGrouped) {
    allocMap.set(keyString(a), a._sum.allocated_qty ?? 0);
  }
  const shortageMap = new Map<string, number>();
  for (const r of reqGrouped) {
    shortageMap.set(keyString(r), r._sum.unassigned_qty ?? 0);
  }

  const availableSizes = Array.from(new Set(allItems.map((i) => i.size))).sort(compareSizes);
  const availableColours = Array.from(new Set(allItems.map((i) => i.colour))).sort((a, b) =>
    a.localeCompare(b)
  );

  const search = params?.search?.trim().toLowerCase() ?? "";
  const sizeFilter = params?.size?.trim() ?? "";
  const sizeFilterKey = sizeFilter ? normalizeStockSize(sizeFilter).size_key : "";
  const colourFilter = params?.colour?.trim().toLowerCase() ?? "";

  const filtered = allItems
    .filter((item) => {
      if (search) {
        const hay = `${item.style_code} ${item.product_name} ${item.colour} ${item.size}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      if (sizeFilterKey && item.size_key !== sizeFilterKey) return false;
      if (colourFilter && item.colour_key !== colourFilter) return false;
      return true;
    })
    .map((item) => {
      const k = keyString(item);
      return {
        ...serializeDoc<StockItemRecord>(item),
        allocated_quantity: allocMap.get(k) ?? 0,
        shortage_quantity: shortageMap.get(k) ?? 0,
      };
    });

  return { items: filtered, availableSizes, availableColours };
}

export async function createStockItemTx(params: {
  style_code: string;
  product_name: string;
  size: string;
  colour: string;
  available_quantity: number;
  notes?: string | null;
  actor_id: string | null;
  actor_name: string;
}): Promise<{ item: StockItemRecord; autoAllocatedUnits: number }> {
  await connectToDatabase();

  const { style_code, style_key } = normalizeStyleCode(
    params.style_code,
    params.product_name
  );
  if (style_code === "Not specified") {
    throw new Error("Style Number / Product Code is required.");
  }
  const { size, size_key } = normalizeStockSize(params.size);
  const { colour, colour_key } = normalizeStockColour(params.colour);
  const qty = Math.max(0, Math.round(Number(params.available_quantity || 0)));

  return prisma.$transaction(async (tx) => {
    const existing = await tx.stockItem.findUnique({
      where: {
        style_key_size_key_colour_key: {
          style_key,
          size_key,
          colour_key,
        },
      },
    });
    if (existing) {
      throw new Error(
        `Stock for ${style_code} (${size} · ${colour}) already exists. Update its quantity instead.`
      );
    }

    const created = await tx.stockItem.create({
      data: {
        id: crypto.randomUUID(),
        style_code,
        style_key,
        product_name: params.product_name.trim(),
        size,
        size_key,
        colour,
        colour_key,
        available_quantity: qty,
        notes: params.notes?.trim() || null,
        updated_by: params.actor_id,
      },
    });

    if (qty > 0) {
      await tx.stockMovement.create({
        data: {
          stock_item_id: created.id,
          movement_type: "INITIAL",
          quantity_delta: qty,
          previous_qty: 0,
          new_qty: qty,
          notes: `Initial stock added for ${style_code} (${size} · ${colour})`,
          actor_id: params.actor_id,
          actor_name: params.actor_name,
        },
      });
    }

    const { allocatedUnits } = await rebalanceWaitingRequirementsTx(
      [{ style_key, size_key, colour_key }],
      tx,
      { actor_id: params.actor_id, actor_name: params.actor_name }
    );

    const refreshed = await tx.stockItem.findUnique({ where: { id: created.id } });

    await tx.staffActivityLog.create({
      data: {
        staff_id: params.actor_id,
        staff_name: params.actor_name,
        action_type: "STOCK_CREATED",
        entity_type: "stock",
        entity_id: created.id,
        description: `${params.actor_name} added stock ${style_code} · ${size} · ${colour} (${qty} PCS)`,
        metadata: { style_code, size, colour, qty, autoAllocatedUnits: allocatedUnits },
      },
    });

    return {
      item: serializeDoc<StockItemRecord>(refreshed ?? created),
      autoAllocatedUnits: allocatedUnits,
    };
  });
}

export async function updateStockItemTx(params: {
  id: string;
  style_code?: string;
  product_name?: string;
  size?: string;
  colour?: string;
  available_quantity?: number;
  add_quantity?: number;
  notes?: string | null;
  actor_id: string | null;
  actor_name: string;
}): Promise<{ item: StockItemRecord; autoAllocatedUnits: number }> {
  await connectToDatabase();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.stockItem.findUnique({ where: { id: params.id } });
    if (!existing) throw new Error("Stock item not found.");

    const nextProductName =
      params.product_name !== undefined
        ? params.product_name.trim()
        : existing.product_name;

    const { style_code, style_key } =
      params.style_code !== undefined
        ? normalizeStyleCode(params.style_code, nextProductName)
        : { style_code: existing.style_code, style_key: existing.style_key };

    if (style_code === "Not specified") {
      throw new Error("Style Number / Product Code is required.");
    }

    const { size, size_key } =
      params.size !== undefined
        ? normalizeStockSize(params.size)
        : { size: existing.size, size_key: existing.size_key };

    const { colour, colour_key } =
      params.colour !== undefined
        ? normalizeStockColour(params.colour)
        : { colour: existing.colour, colour_key: existing.colour_key };

    const keyChanged =
      style_key !== existing.style_key ||
      size_key !== existing.size_key ||
      colour_key !== existing.colour_key;

    if (keyChanged) {
      const conflict = await tx.stockItem.findUnique({
        where: {
          style_key_size_key_colour_key: { style_key, size_key, colour_key },
        },
      });
      if (conflict && conflict.id !== existing.id) {
        throw new Error(
          `Another stock entry already exists for ${style_code} (${size} · ${colour}).`
        );
      }
    }

    const prevQty = existing.available_quantity;
    let nextQty = prevQty;
    let movementType: "MANUAL_ADD" | "MANUAL_SET" = "MANUAL_SET";

    if (params.add_quantity !== undefined && params.add_quantity !== 0) {
      nextQty = Math.max(0, prevQty + Math.round(Number(params.add_quantity)));
      movementType = "MANUAL_ADD";
    } else if (params.available_quantity !== undefined) {
      nextQty = Math.max(0, Math.round(Number(params.available_quantity)));
      movementType = "MANUAL_SET";
    }

    const updated = await tx.stockItem.update({
      where: { id: existing.id },
      data: {
        style_code,
        style_key,
        product_name: nextProductName,
        size,
        size_key,
        colour,
        colour_key,
        available_quantity: nextQty,
        notes: params.notes !== undefined ? params.notes?.trim() || null : existing.notes,
        updated_by: params.actor_id,
      },
    });

    if (nextQty !== prevQty) {
      await tx.stockMovement.create({
        data: {
          stock_item_id: updated.id,
          movement_type: movementType,
          quantity_delta: nextQty - prevQty,
          previous_qty: prevQty,
          new_qty: nextQty,
          notes: `Stock updated manually (${prevQty} → ${nextQty} PCS)`,
          actor_id: params.actor_id,
          actor_name: params.actor_name,
        },
      });
    }

    // Sync product name to any open production requirements matching this key
    await tx.productionRequirement.updateMany({
      where: {
        style_key,
        size_key,
        colour_key,
        status: { in: ["OPEN", "PARTIALLY_ASSIGNED"] },
      },
      data: {
        product_name: nextProductName,
        style_code,
        size,
        colour,
      },
    });

    const { allocatedUnits } = await rebalanceWaitingRequirementsTx(
      [{ style_key, size_key, colour_key }],
      tx,
      { actor_id: params.actor_id, actor_name: params.actor_name }
    );

    const refreshed = await tx.stockItem.findUnique({ where: { id: updated.id } });

    await tx.staffActivityLog.create({
      data: {
        staff_id: params.actor_id,
        staff_name: params.actor_name,
        action_type: "STOCK_UPDATED",
        entity_type: "stock",
        entity_id: updated.id,
        description: `${params.actor_name} updated stock ${style_code} · ${size} · ${colour} (${prevQty} → ${nextQty} PCS)`,
        metadata: {
          style_code,
          size,
          colour,
          previous_qty: prevQty,
          new_qty: nextQty,
          autoAllocatedUnits: allocatedUnits,
        },
      },
    });

    return {
      item: serializeDoc<StockItemRecord>(refreshed ?? updated),
      autoAllocatedUnits: allocatedUnits,
    };
  });
}

export async function deleteStockItemTx(params: {
  id: string;
  actor_id: string | null;
  actor_name: string;
}): Promise<{ deleted: true; id: string }> {
  await connectToDatabase();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.stockItem.findUnique({ where: { id: params.id } });
    if (!existing) throw new Error("Stock item not found.");

    await tx.stockItem.delete({ where: { id: existing.id } });

    await tx.staffActivityLog.create({
      data: {
        staff_id: params.actor_id,
        staff_name: params.actor_name,
        action_type: "STOCK_DELETED",
        entity_type: "stock",
        entity_id: existing.id,
        description: `${params.actor_name} deleted stock entry ${existing.style_code} · ${existing.size} · ${existing.colour}`,
      },
    });

    return { deleted: true, id: existing.id };
  });
}

// =============================================================================
// Production Required & Job Sheets Services
// =============================================================================

export interface ProductionProductSection {
  sectionKey: string;
  product_name: string;
  style_code: string;
  style_key: string;
  total_unassigned_qty: number;
  items: ProductionGroupedItem[];
}

export async function getProductionRequiredOverview(): Promise<{
  groupedItems: ProductionGroupedItem[];
  productSections: ProductionProductSection[];
  totalUnitsRequired: number;
  totalProducts: number;
}> {
  await connectToDatabase();

  const reqs = await prisma.productionRequirement.findMany({
    where: {
      unassigned_qty: { gt: 0 },
      status: { in: ["OPEN", "PARTIALLY_ASSIGNED"] },
      order: { order_status: { in: ACTIVE_DEMAND_STATUSES } },
    },
    orderBy: [{ product_name: "asc" }, { created_at: "asc" }],
  });

  const itemMap = new Map<string, ProductionGroupedItem>();

  for (const r of reqs) {
    const gKey = `${r.style_key}::${r.size_key}::${r.colour_key}`;
    const existing = itemMap.get(gKey) ?? {
      groupKey: gKey,
      product_name: r.product_name,
      style_code: r.style_code,
      style_key: r.style_key,
      size: r.size,
      size_key: r.size_key,
      colour: r.colour,
      colour_key: r.colour_key,
      total_required_qty: 0,
      total_allocated_qty: 0,
      total_shortage_qty: 0,
      total_assigned_qty: 0,
      total_unassigned_qty: 0,
      order_count: 0,
      order_numbers: [],
    };

    existing.total_required_qty += r.required_qty;
    existing.total_allocated_qty += r.allocated_qty;
    existing.total_shortage_qty += r.shortage_qty;
    existing.total_assigned_qty += r.assigned_qty;
    existing.total_unassigned_qty += r.unassigned_qty;
    if (!existing.order_numbers.includes(r.order_number)) {
      existing.order_numbers.push(r.order_number);
      existing.order_count += 1;
    }

    itemMap.set(gKey, existing);
  }

  const groupedItems = Array.from(itemMap.values()).sort((a, b) => {
    const p = a.product_name.localeCompare(b.product_name);
    if (p !== 0) return p;
    const s = compareSizes(a.size, b.size);
    if (s !== 0) return s;
    return a.colour.localeCompare(b.colour);
  });

  const sectionMap = new Map<string, ProductionProductSection>();
  for (const item of groupedItems) {
    const secKey = `${item.product_name.toUpperCase()}::${item.style_key}`;
    const sec = sectionMap.get(secKey) ?? {
      sectionKey: secKey,
      product_name: item.product_name,
      style_code: item.style_code,
      style_key: item.style_key,
      total_unassigned_qty: 0,
      items: [],
    };
    sec.total_unassigned_qty += item.total_unassigned_qty;
    sec.items.push(item);
    sectionMap.set(secKey, sec);
  }

  const productSections = Array.from(sectionMap.values());
  const totalUnitsRequired = groupedItems.reduce(
    (sum, i) => sum + i.total_unassigned_qty,
    0
  );

  return {
    groupedItems,
    productSections,
    totalUnitsRequired,
    totalProducts: productSections.length,
  };
}

export async function generateJobSheetTx(params: {
  items: Array<{
    style_key: string;
    size_key: string;
    colour_key: string;
    quantity: number;
  }>;
  generated_date?: string;
  prepared_by?: string | null;
  checked_by?: string | null;
  approved_by?: string | null;
  notes?: string | null;
  actor_id: string | null;
  actor_name: string;
}): Promise<JobSheetRecord> {
  if (!params.items || params.items.length === 0) {
    throw new Error("Select at least one production item to generate a job sheet.");
  }

  // Merge duplicate keys in request payload to prevent double-counting
  const mergedRequested = new Map<
    string,
    { style_key: string; size_key: string; colour_key: string; quantity: number }
  >();
  for (const rawItem of params.items) {
    const qty = Math.round(Number(rawItem.quantity || 0));
    if (qty <= 0) continue;
    const k = keyString(rawItem);
    const cur = mergedRequested.get(k);
    if (cur) {
      cur.quantity += qty;
    } else {
      mergedRequested.set(k, { ...rawItem, quantity: qty });
    }
  }

  if (mergedRequested.size === 0) {
    throw new Error("Assigned quantities must be greater than zero.");
  }

  await connectToDatabase();

  return prisma.$transaction(async (tx) => {
    const jobSheetNumber = await getNextJobSheetNumber(tx);
    const generatedDate = params.generated_date || getColomboDateString();
    const jobSheetId = crypto.randomUUID();

    const itemsToCreate: Array<{
      id: string;
      product_name: string;
      style_code: string;
      style_key: string;
      size: string;
      size_key: string;
      colour: string;
      colour_key: string;
      quantity: number;
      sort_order: number;
      allocations: Array<{ production_requirement_id: string; quantity: number }>;
    }> = [];

    let sortOrder = 0;
    const distinctProductSections = new Set<string>();
    let totalQuantity = 0;

    for (const reqItem of mergedRequested.values()) {
      const openReqs = await tx.productionRequirement.findMany({
        where: {
          style_key: reqItem.style_key,
          size_key: reqItem.size_key,
          colour_key: reqItem.colour_key,
          unassigned_qty: { gt: 0 },
          status: { in: ["OPEN", "PARTIALLY_ASSIGNED"] },
          order: { order_status: { in: ACTIVE_DEMAND_STATUSES } },
        },
        orderBy: { created_at: "asc" },
      });

      const availableUnassigned = openReqs.reduce(
        (sum, r) => sum + r.unassigned_qty,
        0
      );

      if (availableUnassigned < reqItem.quantity) {
        const label =
          openReqs[0]
            ? `${openReqs[0].product_name} (${openReqs[0].style_code} · ${openReqs[0].size} · ${openReqs[0].colour})`
            : `${reqItem.style_key} · ${reqItem.size_key} · ${reqItem.colour_key}`;
        throw new Error(
          `Only ${availableUnassigned} PCS unassigned remaining for ${label}, cannot assign ${reqItem.quantity} PCS.`
        );
      }

      let remainingToAssign = reqItem.quantity;
      const allocLinks: Array<{
        production_requirement_id: string;
        quantity: number;
      }> = [];

      for (const r of openReqs) {
        if (remainingToAssign <= 0) break;
        const take = Math.min(remainingToAssign, r.unassigned_qty);
        if (take <= 0) continue;

        remainingToAssign -= take;
        const nextAssigned = r.assigned_qty + take;
        const nextUnassigned = Math.max(0, r.shortage_qty - nextAssigned);
        const nextStatus = computeProductionStatus(
          r.shortage_qty,
          nextAssigned,
          nextUnassigned
        );

        await tx.productionRequirement.update({
          where: { id: r.id },
          data: {
            assigned_qty: nextAssigned,
            unassigned_qty: nextUnassigned,
            status: nextStatus,
          },
        });

        allocLinks.push({ production_requirement_id: r.id, quantity: take });
      }

      const ref = openReqs[0];
      distinctProductSections.add(
        `${ref.product_name.toUpperCase()}::${ref.style_key}`
      );
      totalQuantity += reqItem.quantity;

      itemsToCreate.push({
        id: crypto.randomUUID(),
        product_name: ref.product_name,
        style_code: ref.style_code,
        style_key: ref.style_key,
        size: ref.size,
        size_key: ref.size_key,
        colour: ref.colour,
        colour_key: ref.colour_key,
        quantity: reqItem.quantity,
        sort_order: sortOrder++,
        allocations: allocLinks,
      });
    }

    const created = await tx.jobSheet.create({
      data: {
        id: jobSheetId,
        job_sheet_number: jobSheetNumber,
        generated_date: generatedDate,
        total_quantity: totalQuantity,
        product_count: distinctProductSections.size,
        status: "PENDING",
        prepared_by: params.prepared_by?.trim() || params.actor_name,
        checked_by: params.checked_by?.trim() || null,
        approved_by: params.approved_by?.trim() || null,
        notes: params.notes?.trim() || null,
        created_by: params.actor_id,
        updated_by: params.actor_id,
        items: {
          create: itemsToCreate.map((it) => ({
            id: it.id,
            product_name: it.product_name,
            style_code: it.style_code,
            style_key: it.style_key,
            size: it.size,
            size_key: it.size_key,
            colour: it.colour,
            colour_key: it.colour_key,
            quantity: it.quantity,
            sort_order: it.sort_order,
            allocations: {
              create: it.allocations,
            },
          })),
        },
      },
      include: {
        items: { orderBy: { sort_order: "asc" } },
      },
    });

    await tx.staffActivityLog.create({
      data: {
        staff_id: params.actor_id,
        staff_name: params.actor_name,
        action_type: "JOB_SHEET_CREATED",
        entity_type: "job_sheet",
        entity_id: created.id,
        description: `${params.actor_name} generated ${jobSheetNumber} (${totalQuantity} PCS across ${distinctProductSections.size} product section(s))`,
        metadata: {
          job_sheet_number: jobSheetNumber,
          total_quantity: totalQuantity,
          product_count: distinctProductSections.size,
        },
      },
    });

    return serializeDoc<JobSheetRecord>(created);
  });
}

export async function updateJobSheetTx(params: {
  id: string;
  status?: JobSheetStatus;
  generated_date?: string;
  prepared_by?: string | null;
  checked_by?: string | null;
  approved_by?: string | null;
  notes?: string | null;
  items?: Array<{
    id?: string;
    product_name: string;
    style_code: string;
    size: string;
    colour: string;
    quantity: number;
  }>;
  actor_id: string | null;
  actor_name: string;
}): Promise<JobSheetRecord> {
  await connectToDatabase();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.jobSheet.findUnique({
      where: { id: params.id },
      include: {
        items: {
          include: { allocations: true },
          orderBy: { sort_order: "asc" },
        },
      },
    });
    if (!existing) throw new Error("Job sheet not found.");

    let totalQuantity = existing.total_quantity;
    let productCount = existing.product_count;

    if (params.items) {
      if (params.items.length === 0) {
        throw new Error("A job sheet must contain at least one item.");
      }

      const existingItemById = new Map(existing.items.map((it) => [it.id, it]));
      const keptIds = new Set(
        params.items.map((i) => i.id).filter((id): id is string => Boolean(id))
      );

      // 1. Release allocations for removed items
      for (const oldItem of existing.items) {
        if (!keptIds.has(oldItem.id)) {
          for (const alloc of oldItem.allocations) {
            const req = await tx.productionRequirement.findUnique({
              where: { id: alloc.production_requirement_id },
            });
            if (req) {
              const nextAssigned = Math.max(0, req.assigned_qty - alloc.quantity);
              const nextUnassigned = Math.max(0, req.shortage_qty - nextAssigned);
              await tx.productionRequirement.update({
                where: { id: req.id },
                data: {
                  assigned_qty: nextAssigned,
                  unassigned_qty: nextUnassigned,
                  status: computeProductionStatus(
                    req.shortage_qty,
                    nextAssigned,
                    nextUnassigned
                  ),
                },
              });
            }
          }
          await tx.jobSheetItem.delete({ where: { id: oldItem.id } });
        }
      }

      // 2. Update kept items & create new items
      const distinctSections = new Set<string>();
      totalQuantity = 0;

      for (let idx = 0; idx < params.items.length; idx++) {
        const inp = params.items[idx];
        const qty = Math.max(1, Math.round(Number(inp.quantity || 1)));
        const norm = buildNormalizedStockKey({
          style_code: inp.style_code,
          product_name: inp.product_name,
          size: inp.size,
          colour: inp.colour,
        });

        distinctSections.add(`${norm.product_name.toUpperCase()}::${norm.style_key}`);
        totalQuantity += qty;

        const oldItem = inp.id ? existingItemById.get(inp.id) : undefined;
        if (oldItem) {
          // If quantity decreased, release excess from linked ProductionRequirements
          let linkedTotal = oldItem.allocations.reduce((s, a) => s + a.quantity, 0);
          if (qty < linkedTotal) {
            let toRelease = linkedTotal - qty;
            for (const alloc of oldItem.allocations) {
              if (toRelease <= 0) break;
              const rel = Math.min(toRelease, alloc.quantity);
              toRelease -= rel;
              linkedTotal -= rel;

              const req = await tx.productionRequirement.findUnique({
                where: { id: alloc.production_requirement_id },
              });
              if (req) {
                const nextAssigned = Math.max(0, req.assigned_qty - rel);
                const nextUnassigned = Math.max(0, req.shortage_qty - nextAssigned);
                await tx.productionRequirement.update({
                  where: { id: req.id },
                  data: {
                    assigned_qty: nextAssigned,
                    unassigned_qty: nextUnassigned,
                    status: computeProductionStatus(
                      req.shortage_qty,
                      nextAssigned,
                      nextUnassigned
                    ),
                  },
                });
              }

              if (alloc.quantity - rel <= 0) {
                await tx.jobSheetRequirementAllocation.delete({
                  where: { id: alloc.id },
                });
              } else {
                await tx.jobSheetRequirementAllocation.update({
                  where: { id: alloc.id },
                  data: { quantity: alloc.quantity - rel },
                });
              }
            }
          } else if (qty > oldItem.quantity) {
            // Try to pull extra from unassigned requirements if available
            let extraNeeded = qty - oldItem.quantity;
            const openReqs = await tx.productionRequirement.findMany({
              where: {
                style_key: norm.style_key,
                size_key: norm.size_key,
                colour_key: norm.colour_key,
                unassigned_qty: { gt: 0 },
                status: { in: ["OPEN", "PARTIALLY_ASSIGNED"] },
              },
              orderBy: { created_at: "asc" },
            });
            for (const r of openReqs) {
              if (extraNeeded <= 0) break;
              const take = Math.min(extraNeeded, r.unassigned_qty);
              extraNeeded -= take;
              const nextAssigned = r.assigned_qty + take;
              const nextUnassigned = Math.max(0, r.shortage_qty - nextAssigned);
              await tx.productionRequirement.update({
                where: { id: r.id },
                data: {
                  assigned_qty: nextAssigned,
                  unassigned_qty: nextUnassigned,
                  status: computeProductionStatus(
                    r.shortage_qty,
                    nextAssigned,
                    nextUnassigned
                  ),
                },
              });
              await tx.jobSheetRequirementAllocation.create({
                data: {
                  job_sheet_item_id: oldItem.id,
                  production_requirement_id: r.id,
                  quantity: take,
                },
              });
            }
          }

          await tx.jobSheetItem.update({
            where: { id: oldItem.id },
            data: {
              product_name: norm.product_name,
              style_code: norm.style_code,
              style_key: norm.style_key,
              size: norm.size,
              size_key: norm.size_key,
              colour: norm.colour,
              colour_key: norm.colour_key,
              quantity: qty,
              sort_order: idx,
            },
          });
        } else {
          await tx.jobSheetItem.create({
            data: {
              id: crypto.randomUUID(),
              job_sheet_id: existing.id,
              product_name: norm.product_name,
              style_code: norm.style_code,
              style_key: norm.style_key,
              size: norm.size,
              size_key: norm.size_key,
              colour: norm.colour,
              colour_key: norm.colour_key,
              quantity: qty,
              sort_order: idx,
            },
          });
        }
      }
      productCount = distinctSections.size;
    }

    const updated = await tx.jobSheet.update({
      where: { id: existing.id },
      data: {
        status: params.status ?? existing.status,
        generated_date: params.generated_date ?? existing.generated_date,
        prepared_by:
          params.prepared_by !== undefined
            ? params.prepared_by?.trim() || null
            : existing.prepared_by,
        checked_by:
          params.checked_by !== undefined
            ? params.checked_by?.trim() || null
            : existing.checked_by,
        approved_by:
          params.approved_by !== undefined
            ? params.approved_by?.trim() || null
            : existing.approved_by,
        notes: params.notes !== undefined ? params.notes?.trim() || null : existing.notes,
        total_quantity: totalQuantity,
        product_count: productCount,
        updated_by: params.actor_id,
      },
      include: {
        items: { orderBy: { sort_order: "asc" } },
      },
    });

    await tx.staffActivityLog.create({
      data: {
        staff_id: params.actor_id,
        staff_name: params.actor_name,
        action_type: "JOB_SHEET_UPDATED",
        entity_type: "job_sheet",
        entity_id: updated.id,
        description: `${params.actor_name} updated ${updated.job_sheet_number} (${updated.status})`,
      },
    });

    return serializeDoc<JobSheetRecord>(updated);
  });
}

export async function deleteJobSheetTx(params: {
  id: string;
  actor_id: string | null;
  actor_name: string;
}): Promise<{ deleted: true; id: string; job_sheet_number: string }> {
  await connectToDatabase();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.jobSheet.findUnique({
      where: { id: params.id },
      include: {
        items: { include: { allocations: true } },
      },
    });
    if (!existing) throw new Error("Job sheet not found.");

    // Restore assigned quantities back to ProductionRequirements
    for (const item of existing.items) {
      for (const alloc of item.allocations) {
        const req = await tx.productionRequirement.findUnique({
          where: { id: alloc.production_requirement_id },
        });
        if (req) {
          const nextAssigned = Math.max(0, req.assigned_qty - alloc.quantity);
          const nextUnassigned = Math.max(0, req.shortage_qty - nextAssigned);
          await tx.productionRequirement.update({
            where: { id: req.id },
            data: {
              assigned_qty: nextAssigned,
              unassigned_qty: nextUnassigned,
              status: computeProductionStatus(
                req.shortage_qty,
                nextAssigned,
                nextUnassigned
              ),
            },
          });
        }
      }
    }

    await tx.jobSheet.delete({ where: { id: existing.id } });

    await tx.staffActivityLog.create({
      data: {
        staff_id: params.actor_id,
        staff_name: params.actor_name,
        action_type: "JOB_SHEET_DELETED",
        entity_type: "job_sheet",
        entity_id: existing.id,
        description: `${params.actor_name} deleted job sheet ${existing.job_sheet_number}`,
      },
    });

    return {
      deleted: true,
      id: existing.id,
      job_sheet_number: existing.job_sheet_number,
    };
  });
}

export async function getStockOverviewStats(): Promise<{
  totalSkus: number;
  totalAvailableUnits: number;
  totalAllocatedUnits: number;
  totalProductionRequiredUnits: number;
  outOfStockSkus: number;
  totalJobSheets: number;
  pendingJobSheets: number;
  recentMovements: StockMovementRecord[];
}> {
  await connectToDatabase();

  const [stockItems, allocAgg, reqAgg, totalJobSheets, pendingJobSheets, movementDocs] =
    await Promise.all([
      prisma.stockItem.findMany({ select: { available_quantity: true } }),
      prisma.stockAllocation.aggregate({ _sum: { allocated_qty: true } }),
      prisma.productionRequirement.aggregate({
        where: {
          unassigned_qty: { gt: 0 },
          status: { in: ["OPEN", "PARTIALLY_ASSIGNED"] },
          order: { order_status: { in: ACTIVE_DEMAND_STATUSES } },
        },
        _sum: { unassigned_qty: true },
      }),
      prisma.jobSheet.count(),
      prisma.jobSheet.count({ where: { status: "PENDING" } }),
      prisma.stockMovement.findMany({
        orderBy: { created_at: "desc" },
        take: 15,
      }),
    ]);

  return {
    totalSkus: stockItems.length,
    totalAvailableUnits: stockItems.reduce((s, i) => s + i.available_quantity, 0),
    totalAllocatedUnits: allocAgg._sum.allocated_qty ?? 0,
    totalProductionRequiredUnits: reqAgg._sum.unassigned_qty ?? 0,
    outOfStockSkus: stockItems.filter((i) => i.available_quantity === 0).length,
    totalJobSheets,
    pendingJobSheets,
    recentMovements: movementDocs.map((m) => serializeDoc<StockMovementRecord>(m)),
  };
}
