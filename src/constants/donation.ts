/** Whole BDT (taka). Gateway amounts with a fractional part are refused. */
export const MIN_DONATION = 10;
export const MAX_DONATION = 10_000_000;
/** A repeated checkout request with the same Idempotency-Key returns the same payment page for this long. */
export const CHECKOUT_REPLAY_MS = 15 * 60_000;
/** Unpaid checkouts older than this are marked FAILED (EXPIRED) by the cleanup job. */
export const PENDING_EXPIRY_MS = 24 * 3600_000;
export const MAX_EXPORT_ROWS = 50_000;
