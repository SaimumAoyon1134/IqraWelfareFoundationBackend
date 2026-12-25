import { env } from "../config/env";
import { AppError } from "../utils/AppError";
import { logger } from "../utils/logger";

export type GatewayState = "VALID" | "INVALID" | "UNKNOWN";

/** What the gateway told US, server to server. Nothing in here ever comes from the donor's browser. */
export interface GatewayResult {
  state: GatewayState;
  tranId?: string | undefined;
  valId?: string | undefined;
  /** Amount as the gateway reports it, e.g. "500.00" */
  amount?: string | undefined;
  currency?: string | undefined;
  bankTranId?: string | undefined;
  channel?: string | undefined;
}

export interface PaymentGateway {
  isConfigured(): boolean;
  /** Starts a payment and returns the gateway's hosted payment page. */
  createSession(input: { transactionId: string; amount: number; donor: { name: string; email: string; phone: string } }): Promise<{ redirectUrl: string }>;
  /** Asks the gateway to confirm a payment by its validation id. */
  validate(valId: string): Promise<GatewayResult>;
  /** Asks the gateway for the state of one of OUR transactions. */
  queryByTranId(tranId: string): Promise<GatewayResult>;
}

const BASE = { sandbox: "https://sandbox.sslcommerz.com", live: "https://securepay.sslcommerz.com" } as const;
const TIMEOUT_MS = 15_000;
const base = () => BASE[env.SSLCOMMERZ_MODE];

const unavailable = (err: unknown, action: string): never => {
  logger.error({ err, action }, "Payment gateway error");
  throw new AppError(502, "The payment service is temporarily unavailable. Please try again.");
};

async function getJson(path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  const url = new URL(path, base());
  for (const [k, v] of Object.entries({ ...params, store_id: env.SSLCOMMERZ_STORE_ID as string, store_passwd: env.SSLCOMMERZ_STORE_PASSWORD as string, format: "json" })) {
    url.searchParams.set(k, v);
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Gateway answered HTTP ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);

/** Maps one gateway record to our result. Only an explicit VALID/VALIDATED counts as paid. */
function toResult(r: Record<string, unknown>): GatewayResult {
  const status = String(r.status ?? "").toUpperCase();
  const state: GatewayState =
    status === "VALID" || status === "VALIDATED" ? "VALID"
    : ["INVALID_TRANSACTION", "FAILED", "CANCELLED", "EXPIRED"].includes(status) ? "INVALID"
    : "UNKNOWN";
  return {
    state,
    tranId: str(r.tran_id), valId: str(r.val_id), amount: str(r.amount),
    currency: str(r.currency_type) ?? str(r.currency), bankTranId: str(r.bank_tran_id), channel: str(r.card_type),
  };
}

/**
 * SSLCommerz integration. IMPORTANT: field and endpoint names follow SSLCommerz's public developer documentation as
 * I know it; confirm them against the sandbox before going live (see docs/DONATIONS.md, "Go-live checklist").
 */
export const paymentGateway: PaymentGateway = {
  isConfigured: () => Boolean(env.SSLCOMMERZ_STORE_ID && env.SSLCOMMERZ_STORE_PASSWORD && env.API_PUBLIC_URL),

  async createSession({ transactionId, amount, donor }) {
    if (!paymentGateway.isConfigured()) throw new AppError(503, "Online payments are not available right now");
    const callback = (name: string) => `${env.API_PUBLIC_URL}/api/v1/donations/gateway/${name}`;
    const form = new URLSearchParams({
      store_id: env.SSLCOMMERZ_STORE_ID as string,
      store_passwd: env.SSLCOMMERZ_STORE_PASSWORD as string,
      total_amount: String(amount),
      currency: "BDT",
      tran_id: transactionId,
      success_url: callback("success"),
      fail_url: callback("fail"),
      cancel_url: callback("cancel"),
      ipn_url: callback("ipn"),
      cus_name: donor.name,
      cus_email: donor.email,
      cus_phone: donor.phone,
      cus_add1: "Not provided",
      cus_city: "Dhaka",
      cus_country: "Bangladesh",
      shipping_method: "NO",
      product_name: "Donation",
      product_category: "Donation",
      product_profile: "non-physical-goods",
    });
    try {
      const res = await fetch(new URL("/gwprocess/v4/api.php", base()), { method: "POST", body: form, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`Gateway answered HTTP ${res.status}`);
      const data = (await res.json()) as Record<string, unknown>;
      const page = str(data.GatewayPageURL);
      if (String(data.status).toUpperCase() !== "SUCCESS" || !page) throw new Error(`Session refused: ${String(data.failedreason ?? "unknown reason")}`);
      // Never forward the donor to an address that is not the gateway's own.
      const host = new URL(page).hostname;
      if (new URL(page).protocol !== "https:" || !(host === "sslcommerz.com" || host.endsWith(".sslcommerz.com"))) throw new Error("Unexpected payment page address");
      return { redirectUrl: page };
    } catch (err) {
      return unavailable(err, "createSession");
    }
  },

  async validate(valId) {
    try {
      return toResult(await getJson("/validator/api/validationserverAPI.php", { val_id: valId }));
    } catch (err) {
      logger.error({ err }, "Payment validation request failed");
      return { state: "UNKNOWN" }; // an outage must never look like "paid" or "failed"
    }
  },

  async queryByTranId(tranId) {
    try {
      const data = await getJson("/validator/api/merchantTransIDvalidationAPI.php", { tran_id: tranId });
      const elements = Array.isArray(data.element) ? (data.element as Record<string, unknown>[]) : [];
      const results = elements.map(toResult);
      // A donor may retry inside one session: any VALID attempt wins; otherwise report a definite failure only if there is one.
      return results.find((r) => r.state === "VALID") ?? results.find((r) => r.state === "INVALID") ?? { state: "UNKNOWN" };
    } catch (err) {
      logger.error({ err }, "Payment status request failed");
      return { state: "UNKNOWN" };
    }
  },
};
