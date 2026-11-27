import type { Command, Method, PaymentDetails } from "../../src/domain/types";

/** Explicit metadata for populated test transactions, never used by runtime initialization. */
export function withPaymentTracking(
  command: Command,
  cancellationMethod: Method = "Cash",
): Command {
  const draft = structuredClone(command);
  const payment = "input" in draft ? draft.input : draft;
  const method =
    "method" in payment
      ? payment.method
      : draft.type === "cancelSale"
        ? cancellationMethod
        : undefined;
  if (!method || method === "Cash") return draft;
  const details: PaymentDetails =
    method === "Bank transfer"
      ? {
          kind: "bank",
          bankName: "Fixture Bank",
          accountNumber: "00123456789",
          accountName: "Test account",
        }
      : { kind: "mobile", providerName: "bKash", walletNumber: "01700000001" };
  Object.assign(payment, { paymentDetails: details });
  if (draft.type === "customerReturn" || draft.type === "supplierReturn")
    draft.paymentReference ||= "FIXTURE-REFUND";
  else
    Object.assign(payment, {
      reference:
        ("reference" in payment && payment.reference) || "FIXTURE-TRANSFER",
    });
  return draft;
}
