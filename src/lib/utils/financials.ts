import type { PaymentMethod, PaymentStatus } from "@/types/database";

export interface FinancialBreakdown {
  productSubtotal: number;
  discount: number;
  deliveryFee: number;
  grandTotal: number;
  amountPaid: number;
  outstandingBalance: number;
  codCollectionAmount: number;
}

export function calculateOrderFinancials(input: {
  productSubtotal: number;
  discount?: number;
  deliveryFee?: number;
  amountPaid?: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
}): FinancialBreakdown {
  const productSubtotal = Math.max(0, roundMoney(input.productSubtotal || 0));
  const discount = Math.max(0, roundMoney(input.discount || 0));
  const deliveryFee = Math.max(0, roundMoney(input.deliveryFee || 0));
  const grandTotal = Math.max(0, roundMoney(productSubtotal - discount + deliveryFee));
  const amountPaid = Math.max(0, roundMoney(input.amountPaid || 0));
  const outstandingBalance = Math.max(0, roundMoney(grandTotal - amountPaid));

  const codCollectionAmount =
    input.paymentMethod === "COD" &&
    input.paymentStatus !== "PAID" &&
    input.paymentStatus !== "REFUNDED"
      ? outstandingBalance
      : 0;

  return {
    productSubtotal,
    discount,
    deliveryFee,
    grandTotal,
    amountPaid,
    outstandingBalance,
    codCollectionAmount,
  };
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
