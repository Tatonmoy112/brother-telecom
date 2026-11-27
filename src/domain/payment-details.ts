import type { Method, PaymentDetails } from "./types";

/** Validate only newly posted money movements; historical metadata stays optional. */
export function validatePaymentDetails(
  method: Method,
  amount: number,
  reference: string,
  details?: PaymentDetails,
) {
  if (amount <= 0 || method === "Cash") return;
  if (!reference.trim())
    throw new Error("Transaction ID is required for non-cash payments.");
  if (
    method === "Bank transfer" &&
    (details?.kind !== "bank" || !details.bankName.trim())
  )
    throw new Error("Bank name is required for bank transfers.");
  if (
    method === "Mobile wallet" &&
    (details?.kind !== "mobile" || !details.providerName.trim())
  )
    throw new Error(
      "MFS/provider name is required for mobile-wallet payments.",
    );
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
