"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  CheckCircle2,
  MapPin,
  Plus,
  Sparkles,
  UserCheck,
  Loader2,
  ArrowRight,
} from "lucide-react";
import {
  ORDER_SIZES,
  ORDER_SOURCES,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_CONFIG,
  SRI_LANKAN_DISTRICTS,
} from "@/lib/constants";
import { getColomboDateString, formatLKR } from "@/lib/utils/date";
import { calculateOrderFinancials } from "@/lib/utils/financials";
import { normalizeSriLankanPhone } from "@/lib/utils/phone";
import { orderFormSchema, type OrderFormValues } from "@/lib/validations/schemas";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Card } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast-provider";
import { QuickCopyDetailsButton } from "@/components/orders/quick-copy-buttons";
import type {
  CourierCompany,
  Customer,
  CustomerAddress,
  OrderRecord,
} from "@/types/database";

interface ProductSuggestion {
  product_code: string;
  product_name: string | null;
}

export function OrderForm({
  mode,
  initialOrder,
  couriers,
  defaultDeliveryFee,
  onSuccess,
}: {
  mode: "create" | "edit";
  initialOrder?: OrderRecord;
  couriers: CourierCompany[];
  defaultDeliveryFee: number;
  onSuccess?: (order: OrderRecord) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const todayLk = getColomboDateString();

  const [submissionToken, setSubmissionToken] = useState<string>(() =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`
  );
  const [submitting, setSubmitting] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<OrderRecord | null>(null);
  const [matchedCustomers, setMatchedCustomers] = useState<Customer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [lookingUpPhone, setLookingUpPhone] = useState(false);
  const [productSuggestions, setProductSuggestions] = useState<ProductSuggestion[]>([]);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<OrderFormValues>({
    resolver: zodResolver(orderFormSchema),
    defaultValues: initialOrder
      ? {
          order_source: initialOrder.order_source,
          external_order_id: initialOrder.external_order_id ?? "",
          customer_id: initialOrder.customer_id,
          customer_name: initialOrder.customer_name,
          customer_phone: initialOrder.customer_phone,
          delivery_address: initialOrder.delivery_address,
          city: initialOrder.city,
          district: initialOrder.district,
          product_code: initialOrder.product_code,
          product_name: initialOrder.product_name ?? "",
          size: initialOrder.size,
          custom_size_details: initialOrder.custom_size_details ?? "",
          quantity: initialOrder.quantity,
          product_subtotal: Number(initialOrder.product_subtotal),
          discount: Number(initialOrder.discount),
          delivery_fee: Number(initialOrder.delivery_fee),
          amount_paid: Number(initialOrder.amount_paid),
          payment_method: initialOrder.payment_method,
          payment_status: initialOrder.payment_status,
          payment_reference: initialOrder.payment_reference ?? "",
          payment_proof_url: initialOrder.payment_proof_url ?? "",
          order_date: initialOrder.order_date,
          expected_dispatch_date: initialOrder.expected_dispatch_date,
          courier_id: initialOrder.courier_id ?? "",
          tracking_number: initialOrder.tracking_number ?? "",
          courier_reference_number: initialOrder.courier_reference_number ?? "",
          notes: initialOrder.notes ?? "",
        }
      : {
          order_source: "whatsapp",
          external_order_id: "",
          customer_id: null,
          customer_name: "",
          customer_phone: "",
          delivery_address: "",
          city: "",
          district: "Colombo",
          product_code: "",
          product_name: "",
          size: "M",
          custom_size_details: "",
          quantity: 1,
          product_subtotal: 0,
          discount: 0,
          delivery_fee: defaultDeliveryFee,
          amount_paid: 0,
          payment_method: "COD",
          payment_status: "UNPAID",
          payment_reference: "",
          payment_proof_url: "",
          order_date: todayLk,
          expected_dispatch_date: todayLk,
          courier_id: "",
          tracking_number: "",
          courier_reference_number: "",
          notes: "",
        },
  });

  const phoneVal = watch("customer_phone");
  const sizeVal = watch("size");
  const subtotalVal = watch("product_subtotal");
  const discountVal = watch("discount");
  const deliveryFeeVal = watch("delivery_fee");
  const amountPaidVal = watch("amount_paid");
  const paymentMethodVal = watch("payment_method");
  const paymentStatusVal = watch("payment_status");
  const productCodeVal = watch("product_code");
  const districtVal = watch("district");
  const courierIdVal = watch("courier_id");

  // Load recent product code suggestions
  useEffect(() => {
    fetch("/api/orders/product-codes")
      .then((r) => (r.ok ? r.json() : { products: [] }))
      .then((d) => setProductSuggestions(d.products ?? []))
      .catch(() => {});
  }, []);

  // Debounced customer lookup by Sri Lankan phone number
  useEffect(() => {
    if (mode === "edit") return;
    const digits = (phoneVal || "").replace(/[^0-9]/g, "");
    if (digits.length < 4) {
      setMatchedCustomers([]);
      return;
    }

    const timer = setTimeout(async () => {
      setLookingUpPhone(true);
      try {
        const res = await fetch(
          `/api/customers?phone=${encodeURIComponent(phoneVal)}&pageSize=5`
        );
        if (res.ok) {
          const data = await res.json();
          setMatchedCustomers(data.customers ?? []);
        }
      } finally {
        setLookingUpPhone(false);
      }
    }, 280);

    return () => clearTimeout(timer);
  }, [phoneVal, mode]);

  const financials = useMemo(
    () =>
      calculateOrderFinancials({
        productSubtotal: Number(subtotalVal || 0),
        discount: Number(discountVal || 0),
        deliveryFee: Number(deliveryFeeVal || 0),
        amountPaid: Number(amountPaidVal || 0),
        paymentMethod: paymentMethodVal,
        paymentStatus: paymentStatusVal,
      }),
    [
      subtotalVal,
      discountVal,
      deliveryFeeVal,
      amountPaidVal,
      paymentMethodVal,
      paymentStatusVal,
    ]
  );

  function applyCustomer(customer: Customer, chosenAddress?: CustomerAddress) {
    setSelectedCustomer(customer);
    setValue("customer_id", customer.id);
    setValue("customer_name", customer.full_name, { shouldValidate: true });
    setValue("customer_phone", customer.phone, { shouldValidate: true });

    const addr =
      chosenAddress ??
      customer.addresses?.find((a) => a.is_default) ??
      customer.addresses?.[0];

    if (addr) {
      setValue("delivery_address", addr.address_line, { shouldValidate: true });
      setValue("city", addr.city, { shouldValidate: true });
      setValue("district", addr.district, { shouldValidate: true });
    }
    toast.info("Customer populated", `${customer.full_name} (${customer.total_orders} prior orders)`);
  }

  function handlePaymentStatusQuickFill(newStatus: OrderFormValues["payment_status"]) {
    setValue("payment_status", newStatus);
    if (newStatus === "PAID") {
      setValue("amount_paid", financials.grandTotal);
    } else if (newStatus === "UNPAID") {
      setValue("amount_paid", 0);
    }
  }

  async function onSubmit(values: OrderFormValues) {
    if (submitting) return;
    setSubmitting(true);

    try {
      const endpoint =
        mode === "edit" && initialOrder
          ? `/api/orders/${initialOrder.id}`
          : "/api/orders";
      const method = mode === "edit" ? "PATCH" : "POST";

      const payload = {
        ...values,
        customer_phone: normalizeSriLankanPhone(values.customer_phone),
        courier_id: values.courier_id || null,
        ...(mode === "create" ? { submission_token: submissionToken } : {}),
      };

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok) {
        toast.error("Could not save order", json.error || "Please check the fields.");
        return;
      }

      const savedOrder = json.order as OrderRecord;
      window.dispatchEvent(new Event("yesmyn:orders-updated"));
      toast.success(
        mode === "edit" ? "Order updated" : "Order created",
        `${savedOrder.order_number} saved to database`
      );

      if (onSuccess) {
        onSuccess(savedOrder);
      } else if (mode === "create") {
        setCreatedOrder(savedOrder);
        // Generate fresh idempotency token for the next order
        setSubmissionToken(crypto.randomUUID());
      } else {
        router.push(`/orders/${savedOrder.id}`);
        router.refresh();
      }
    } catch {
      toast.error("Network error", "Could not reach server. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function startNewBlankOrder() {
    setCreatedOrder(null);
    setSelectedCustomer(null);
    setMatchedCustomers([]);
    reset({
      order_source: "whatsapp",
      external_order_id: "",
      customer_id: null,
      customer_name: "",
      customer_phone: "",
      delivery_address: "",
      city: "",
      district: "Colombo",
      product_code: "",
      product_name: "",
      size: "M",
      custom_size_details: "",
      quantity: 1,
      product_subtotal: 0,
      discount: 0,
      delivery_fee: defaultDeliveryFee,
      amount_paid: 0,
      payment_method: "COD",
      payment_status: "UNPAID",
      payment_reference: "",
      payment_proof_url: "",
      order_date: todayLk,
      expected_dispatch_date: todayLk,
      courier_id: "",
      tracking_number: "",
      courier_reference_number: "",
      notes: "",
    });
  }

  const productOptions = useMemo(
    () =>
      productSuggestions.map((p) => ({
        value: p.product_code,
        label: p.product_code,
        sublabel: p.product_name ?? undefined,
      })),
    [productSuggestions]
  );

  const districtOptions = useMemo(
    () => SRI_LANKAN_DISTRICTS.map((d) => ({ value: d, label: d })),
    []
  );

  const courierOptions = useMemo(
    () =>
      couriers
        .filter((c) => c.is_active || c.id === initialOrder?.courier_id)
        .map((c) => ({
          value: c.id,
          label: c.name,
          sublabel: c.code + (c.is_active ? "" : " (Inactive)"),
        })),
    [couriers, initialOrder?.courier_id]
  );

  if (createdOrder && mode === "create") {
    return (
      <Card className="mx-auto max-w-2xl p-8">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-zinc-950">
            Order {createdOrder.order_number} Created
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            Saved directly to PostgreSQL for {createdOrder.customer_name} (
            {createdOrder.customer_phone}).
          </p>

          <div className="mt-6 w-full rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-left font-mono text-xs leading-relaxed text-zinc-700">
            <div>Order No: {createdOrder.order_number}</div>
            <div>Customer: {createdOrder.customer_name}</div>
            <div>Phone: {createdOrder.customer_phone}</div>
            <div>
              Address: {createdOrder.delivery_address}, {createdOrder.city}
            </div>
            <div>District: {createdOrder.district}</div>
            <div>
              Product: {createdOrder.product_code} · Size {createdOrder.size} ×{" "}
              {createdOrder.quantity}
            </div>
            <div>Grand Total: {formatLKR(createdOrder.grand_total)}</div>
          </div>

          <div className="mt-6 flex w-full flex-col gap-3 sm:flex-row sm:justify-center">
            <QuickCopyDetailsButton order={createdOrder} size="md" />
            <button
              type="button"
              onClick={startNewBlankOrder}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
            >
              <Plus className="h-4 w-4" />
              <span>Add Another Order</span>
            </button>
            <Link
              href={`/orders/${createdOrder.id}`}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <span>View Order</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      {/* 1. Order Channel & Dates */}
      <Card className="p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-950">
              1. Order Channel &amp; Identification
            </h2>
            <p className="text-xs text-zinc-500">
              {mode === "create"
                ? "Order Number (YES-XXXXXX) is automatically assigned by the database upon save."
                : `Editing order ${initialOrder?.order_number}`}
            </p>
          </div>
          <span className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1 font-mono text-xs font-medium text-zinc-700">
            {mode === "create" ? "YES-XXXXXX (Auto)" : initialOrder?.order_number}
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Order Source *
            </label>
            <select
              {...register("order_source")}
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
            >
              {ORDER_SOURCES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              External / Website Ref ID
            </label>
            <input
              type="text"
              {...register("external_order_id")}
              disabled={mode === "edit"}
              placeholder="Optional e.g. WEB-4821"
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none disabled:bg-zinc-50"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Order Date (LK) *
            </label>
            <input
              type="date"
              {...register("order_date")}
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
            />
            {errors.order_date && (
              <p className="mt-1 text-xs text-rose-600">{errors.order_date.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Expected Dispatch Date *
            </label>
            <input
              type="date"
              {...register("expected_dispatch_date")}
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
            />
            {errors.expected_dispatch_date && (
              <p className="mt-1 text-xs text-rose-600">
                {errors.expected_dispatch_date.message}
              </p>
            )}
          </div>
        </div>
      </Card>

      {/* 2. Customer & Sri Lankan Delivery Address */}
      <Card className="p-6">
        <div className="mb-4 flex items-center justify-between border-b border-zinc-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-950">
              2. Customer &amp; Delivery Details
            </h2>
            <p className="text-xs text-zinc-500">
              Type a phone number to auto-match existing YESMYN customers and saved addresses.
            </p>
          </div>
          {lookingUpPhone && (
            <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Checking customers...
            </span>
          )}
        </div>

        {/* Auto-matched Existing Customers */}
        {mode === "create" && matchedCustomers.length > 0 && (
          <div className="mb-4 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Matching Existing Customers Found</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {matchedCustomers.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => applyCustomer(c)}
                  className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-left text-xs transition hover:border-zinc-950"
                >
                  <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <div>
                    <div className="font-medium text-zinc-950">{c.full_name}</div>
                    <div className="text-[11px] text-zinc-500">
                      {c.phone} · {c.total_orders} orders
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Saved Addresses Selector if existing customer selected */}
        {selectedCustomer?.addresses && selectedCustomer.addresses.length > 0 && (
          <div className="mb-4 rounded-xl border border-zinc-200 bg-white p-3">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-zinc-700">
              <MapPin className="h-3.5 w-3.5 text-zinc-500" />
              <span>Saved Addresses for {selectedCustomer.full_name}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {selectedCustomer.addresses.map((addr) => (
                <button
                  key={addr.id}
                  type="button"
                  onClick={() => applyCustomer(selectedCustomer, addr)}
                  className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-left text-xs text-zinc-700 transition hover:border-zinc-900 hover:bg-white"
                >
                  <span className="font-semibold text-zinc-950">{addr.label}:</span>{" "}
                  {addr.address_line}, {addr.city} ({addr.district})
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Customer Phone (Sri Lanka) *
            </label>
            <input
              type="tel"
              {...register("customer_phone")}
              placeholder="0771234567 or +94771234567"
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
            />
            {errors.customer_phone && (
              <p className="mt-1 text-xs text-rose-600">{errors.customer_phone.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Customer Full Name *
            </label>
            <input
              type="text"
              {...register("customer_name")}
              placeholder="e.g. Kasun Perera"
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
            />
            {errors.customer_name && (
              <p className="mt-1 text-xs text-rose-600">{errors.customer_name.message}</p>
            )}
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Full Delivery Address *
            </label>
            <input
              type="text"
              {...register("delivery_address")}
              placeholder="e.g. No 25, Colombo Road"
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
            />
            {errors.delivery_address && (
              <p className="mt-1 text-xs text-rose-600">
                {errors.delivery_address.message}
              </p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              City *
            </label>
            <input
              type="text"
              {...register("city")}
              placeholder="e.g. Gampaha"
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
            />
            {errors.city && (
              <p className="mt-1 text-xs text-rose-600">{errors.city.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              District *
            </label>
            <SearchableSelect
              options={districtOptions}
              value={districtVal}
              onChange={(val) => setValue("district", val, { shouldValidate: true })}
              placeholder="Select Sri Lankan district"
              searchPlaceholder="Search district..."
            />
            {errors.district && (
              <p className="mt-1 text-xs text-rose-600">{errors.district.message}</p>
            )}
          </div>
        </div>
      </Card>

      {/* 3. Garment & Product Details */}
      <Card className="p-6">
        <div className="mb-4 border-b border-zinc-100 pb-3">
          <h2 className="text-sm font-semibold text-zinc-950">
            3. Product &amp; Sizing Details
          </h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Product / Dress Code *
            </label>
            <SearchableSelect
              options={productOptions}
              value={productCodeVal}
              onChange={(val) => {
                setValue("product_code", val, { shouldValidate: true });
                const found = productSuggestions.find((p) => p.product_code === val);
                if (found?.product_name) {
                  setValue("product_name", found.product_name);
                }
              }}
              allowCustomValue
              placeholder="Select or type code"
              searchPlaceholder="Type e.g. YM-DR01..."
            />
            {errors.product_code && (
              <p className="mt-1 text-xs text-rose-600">{errors.product_code.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Product Description (Optional)
            </label>
            <input
              type="text"
              {...register("product_name")}
              placeholder="e.g. Linen Midi Dress - Ivory"
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Size *
            </label>
            <select
              {...register("size")}
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
            >
              {ORDER_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">
              Quantity *
            </label>
            <input
              type="number"
              min={1}
              {...register("quantity")}
              className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
            />
            {errors.quantity && (
              <p className="mt-1 text-xs text-rose-600">{errors.quantity.message}</p>
            )}
          </div>

          {sizeVal === "Custom" && (
            <div className="sm:col-span-2 lg:col-span-4">
              <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                Custom Size Measurements *
              </label>
              <input
                type="text"
                {...register("custom_size_details")}
                placeholder="e.g. Bust 36, Waist 29, Length 46"
                className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
              />
              {errors.custom_size_details && (
                <p className="mt-1 text-xs text-rose-600">
                  {errors.custom_size_details.message}
                </p>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* 4. Pricing, Payment & Courier */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <div className="mb-4 border-b border-zinc-100 pb-3">
            <h2 className="text-sm font-semibold text-zinc-950">
              4. Financials &amp; Payment Details
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                Product Subtotal (LKR) *
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                {...register("product_subtotal")}
                className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                Discount (LKR)
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                {...register("discount")}
                className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                Delivery Fee (LKR)
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                {...register("delivery_fee")}
                className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                Payment Method *
              </label>
              <select
                {...register("payment_method")}
                className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
              >
                {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            {mode === "create" ? (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                  Initial Payment Status *
                </label>
                <select
                  value={paymentStatusVal}
                  onChange={(e) =>
                    handlePaymentStatusQuickFill(
                      e.target.value as OrderFormValues["payment_status"]
                    )
                  }
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
                >
                  {Object.entries(PAYMENT_STATUS_CONFIG).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                  Payment Status
                </label>
                <div className="flex h-10 items-center rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-500">
                  Manage payment updates via Record Payment modal
                </div>
              </div>
            )}

            {mode === "create" && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                  Amount Already Paid (LKR)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  {...register("amount_paid")}
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-sm text-zinc-950 focus:border-zinc-950 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                Payment Reference / Slip No
              </label>
              <input
                type="text"
                {...register("payment_reference")}
                placeholder="e.g. BOC-88412"
                className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
              />
            </div>

            {paymentMethodVal === "BANK_TRANSFER" && (
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                  Payment Proof Link (Optional)
                </label>
                <input
                  type="text"
                  {...register("payment_proof_url")}
                  placeholder="Paste receipt image URL or storage reference"
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="mt-5 grid grid-cols-3 gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs">
            <div>
              <div className="text-zinc-500">Grand Total</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-950">
                {formatLKR(financials.grandTotal)}
              </div>
            </div>
            <div>
              <div className="text-zinc-500">Balance Due</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-950">
                {formatLKR(financials.outstandingBalance)}
              </div>
            </div>
            <div>
              <div className="text-zinc-500">COD To Collect</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-emerald-700">
                {formatLKR(financials.codCollectionAmount)}
              </div>
            </div>
          </div>
        </Card>

        <Card className="p-6">
          <div className="mb-4 border-b border-zinc-100 pb-3">
            <h2 className="text-sm font-semibold text-zinc-950">
              5. Courier Assignment &amp; Notes
            </h2>
          </div>

          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                Courier Provider
              </label>
              <SearchableSelect
                options={courierOptions}
                value={courierIdVal || ""}
                onChange={(val) => setValue("courier_id", val || "")}
                placeholder="Assign courier provider (optional)"
                searchPlaceholder="Search couriers..."
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                  Tracking Number
                </label>
                <input
                  type="text"
                  {...register("tracking_number")}
                  placeholder="Optional waybill / tracking no"
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
                />
              </div>

              {mode === "edit" && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                    Courier Ref Number
                  </label>
                  <input
                    type="text"
                    {...register("courier_reference_number")}
                    placeholder="Optional courier reference"
                    className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                Additional Notes
              </label>
              <textarea
                rows={4}
                {...register("notes")}
                placeholder="Delivery instructions, gift wrapping note, call before delivery..."
                className="w-full rounded-xl border border-zinc-200 bg-white p-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
              />
            </div>
          </div>
        </Card>
      </div>

      <div className="flex items-center justify-end gap-3">
        <Link
          href={mode === "edit" && initialOrder ? `/orders/${initialOrder.id}` : "/orders"}
          className="rounded-xl border border-zinc-200 bg-white px-5 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
        >
          Cancel
        </Link>
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-2 rounded-xl bg-zinc-950 px-6 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-zinc-800 disabled:opacity-60"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>
            {submitting
              ? "Saving to Database..."
              : mode === "edit"
                ? "Save Order Changes"
                : "Create Order"}
          </span>
        </button>
      </div>
    </form>
  );
}
