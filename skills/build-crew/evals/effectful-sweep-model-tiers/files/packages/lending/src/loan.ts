/** The outcome of checking out a book. `error` is set only when `ok` is false. */
export interface CheckoutResult {
  ok: boolean;
  loanId?: string;
  error?: string;
}

/** A short label for a loan status. */
export const statusLabel = (status: string): string =>
  status === "returned" ? "Returned" : status === "overdue" ? "Overdue" : "On loan";
