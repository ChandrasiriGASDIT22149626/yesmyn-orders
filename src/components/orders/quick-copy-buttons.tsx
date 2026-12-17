"use client";

import React, { useState } from "react";
import { Check, Copy, MapPin, Package, Phone, Hash } from "lucide-react";
import { copyToClipboard, formatOrderCopyText } from "@/lib/utils/clipboard";
import { useToast } from "@/components/ui/toast-provider";
import type { OrderRecord } from "@/types/database";
import { cn } from "@/components/ui/primitives";

export function QuickCopyDetailsButton({
  order,
  size = "sm",
  fullWidth = false,
}: {
  order: OrderRecord;
  size?: "xs" | "sm" | "md";
  fullWidth?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();

  async function handleCopy() {
    const text = formatOrderCopyText(order);
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(true);
      toast.success("Customer details copied", `${order.order_number} ready to paste`);
      setTimeout(() => setCopied(false), 1800);
    } else {
      toast.error("Copy failed", "Please allow clipboard permissions");
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-xl font-medium transition active:scale-[0.98]",
        copied
          ? "border border-emerald-600 bg-emerald-600 text-white"
          : "border border-zinc-950 bg-zinc-950 text-white hover:bg-zinc-800",
        size === "xs" && "px-2.5 py-1 text-xs",
        size === "sm" && "px-3 py-1.5 text-xs",
        size === "md" && "px-4 py-2.5 text-sm",
        fullWidth && "w-full"
      )}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "COPIED" : "COPY DETAILS"}
    </button>
  );
}

export function MiniCopyChip({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon?: "phone" | "address" | "order" | "product";
}) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();

  async function handleCopy(e: React.MouseEvent) {
    e.stopPropagation();
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopied(true);
      toast.success(`${label} copied`, value);
      setTimeout(() => setCopied(false), 1600);
    } else {
      toast.error("Copy failed");
    }
  }

  const IconComp =
    icon === "phone"
      ? Phone
      : icon === "address"
        ? MapPin
        : icon === "product"
          ? Package
          : Hash;

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={`Copy ${label}: ${value}`}
      className={cn(
        "inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition",
        copied
          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
          : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
      )}
    >
      {copied ? <Check className="h-3 w-3" /> : <IconComp className="h-3 w-3" />}
      <span>{copied ? "Copied" : label}</span>
    </button>
  );
}
