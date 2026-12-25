import { vi } from "vitest";
import type { GatewayResult, PaymentGateway } from "../../src/services/sslcommerz.service";

/** What the fake gateway will answer when the app asks it (the app never believes the browser, only these answers). */
const validations = new Map<string, GatewayResult>();
const queries = new Map<string, GatewayResult>();

type SessionInput = { transactionId: string; amount: number; donor: { name: string; email: string; phone: string } };

export const paymentGateway = {
  isConfigured: vi.fn(() => true),
  createSession: vi.fn(async (i: SessionInput) => ({ redirectUrl: `https://sandbox.sslcommerz.com/gwprocess/v4/gw.php?session=${i.transactionId}` })),
  validate: vi.fn(async (valId: string): Promise<GatewayResult> => validations.get(valId) ?? { state: "UNKNOWN" }),
  queryByTranId: vi.fn(async (tranId: string): Promise<GatewayResult> => queries.get(tranId) ?? { state: "UNKNOWN" }),
} satisfies PaymentGateway;

/** A genuine confirmed payment for a donation. Override fields to simulate tampering. */
export const paid = (tranId: string, amount: number, o: Partial<GatewayResult> = {}): GatewayResult => ({
  state: "VALID", tranId, valId: `VAL-${tranId}`, amount: `${amount}.00`, currency: "BDT", bankTranId: "BANK-REF-1", channel: "BKASH-BKash", ...o,
});

export const setValidation = (valId: string, r: GatewayResult) => void validations.set(valId, r);
export const setQuery = (tranId: string, r: GatewayResult) => void queries.set(tranId, r);

export function resetGatewayMock(): void {
  validations.clear();
  queries.clear();
  for (const fn of Object.values(paymentGateway)) fn.mockReset();
  paymentGateway.isConfigured.mockImplementation(() => true);
  paymentGateway.createSession.mockImplementation(async (i) => ({ redirectUrl: `https://sandbox.sslcommerz.com/gwprocess/v4/gw.php?session=${i.transactionId}` }));
  paymentGateway.validate.mockImplementation(async (valId) => validations.get(valId) ?? { state: "UNKNOWN" });
  paymentGateway.queryByTranId.mockImplementation(async (tranId) => queries.get(tranId) ?? { state: "UNKNOWN" });
}
