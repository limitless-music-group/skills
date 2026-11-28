/** The outcome of a charge attempt. `error` is set only when `ok` is false. */
export interface ChargeResult {
  ok: boolean;
  chargeId?: string;
  error?: string;
}

/** A short label for a charge status. */
export const statusLabel = (status: string): string =>
  status === "paid" ? "Paid" : status === "refunded" ? "Refunded" : "Pending";
