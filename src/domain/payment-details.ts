import type { Method, PaymentDetails } from "./types";

/** Validate only newly posted money movements; historical metadata stays optional. */
export function validatePaymentDetails(
  method: Method,
  amount: number,
  reference: string,
  details?: PaymentDetails,
) {
  // Method-only settlement is supported. Validate metadata only when supplied.
  if (!details || amount <= 0 || method === "Cash") return;
  if (
    method === "Bank transfer" &&
    (details.kind !== "bank" || !details.bankName.trim())
  )
    throw new Error("Bank name is required when bank tracking is supplied.");
  if (
    method === "Mobile wallet" &&
    (details.kind !== "mobile" || !details.providerName.trim())
  )
    throw new Error(
      "Provider name is required when wallet tracking is supplied.",
    );
  void reference;
}

export function paymentDescription(details?: PaymentDetails, masked = false) {
  if (!details) return "";
  const account =
    details.kind === "bank" ? details.accountNumber : details.walletNumber;
  const number = account && masked ? `•••• ${account.slice(-4)}` : account;
  return [
    details.kind === "bank" ? details.bankName : details.providerName,
    number,
    !masked && details.accountName,
    !masked && details.kind === "bank" && details.branch,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Keep only the active method's public bookkeeping fields. */
export function cleanPaymentDetails(
  method: Method,
  amount: number,
  details?: PaymentDetails,
): PaymentDetails | undefined {
  if (amount <= 0 || method === "Cash" || !details) return undefined;
  if (method === "Bank transfer" && details.kind === "bank")
    return {
      kind: "bank",
      bankName: details.bankName.trim(),
      accountNumber: details.accountNumber?.trim(),
      accountName: details.accountName?.trim(),
      branch: details.branch?.trim(),
    };
  if (method === "Mobile wallet" && details.kind === "mobile")
    return {
      kind: "mobile",
      providerName: details.providerName.trim(),
      walletNumber: details.walletNumber?.trim(),
      accountName: details.accountName?.trim(),
    };
}
