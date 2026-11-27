"use client";
import { useState } from "react";
import type { Method, PaymentDetails } from "@/domain/types";
import { Combo, Field } from "./ui";

export function usePaymentDetails() {
  const [bank, setBank] = useState<Extract<PaymentDetails, { kind: "bank" }>>({
    kind: "bank",
    bankName: "",
    accountNumber: "",
    accountName: "",
    branch: "",
  });
  const [mobile, setMobile] = useState<
    Extract<PaymentDetails, { kind: "mobile" }>
  >({ kind: "mobile", providerName: "", walletNumber: "", accountName: "" });
  return {
    bank,
    mobile,
    setBank,
    setMobile,
    forMethod: (method: Method) =>
      method === "Bank transfer"
        ? bank
        : method === "Mobile wallet"
          ? mobile
          : undefined,
  };
}
export type PaymentDraft = ReturnType<typeof usePaymentDetails>;
export function PaymentDetailsFields({
  method,
  amount,
  reference,
  onReference,
  details,
  recipient = "receiving",
  disabled = false,
}: {
  method: Method;
  amount: number;
  reference: string;
  onReference: (value: string) => void;
  details: PaymentDraft;
  recipient?: string;
  disabled?: boolean;
}) {
  const required = amount > 0 && method !== "Cash";
  const bank = method === "Bank transfer";
  const current = bank ? details.bank : details.mobile;
  const update = (key: string, value: string) =>
    bank
      ? details.setBank({ ...details.bank, [key]: value })
      : details.setMobile({ ...details.mobile, [key]: value });
  return (
    <div className="payment-tracking span-2">
      <div className="payment-tracking-heading">
        <h3>
          {method === "Cash"
            ? "Receipt details"
            : `${bank ? "Bank transfer" : "Mobile wallet"} details`}
        </h3>
        <p>
          {method === "Cash"
            ? "Add a receipt reference if available."
            : `Record the ${recipient} account. ${amount > 0 ? "Provider and transaction ID are required." : "No payment is being recorded; tracking details are optional."}`}
        </p>
      </div>
      <div className="form-grid">
        {method !== "Cash" && (
          <Field label={bank ? "Bank name" : "MFS / provider name"}>
            {bank ? (
              <input
                aria-label="Bank name"
                disabled={disabled}
                required={required}
                value={details.bank.bankName}
                onChange={(e) => update("bankName", e.target.value)}
                placeholder="Enter bank name"
              />
            ) : (
              <Combo
                label="MFS / provider name"
                required={required && !disabled}
                value={details.mobile.providerName}
                freeText={details.mobile.providerName}
                onTextChange={(value) => update("providerName", value)}
                onChange={(value) => update("providerName", value)}
                options={["bKash", "Nagad", "Rocket", "Upay"].map((value) => ({
                  value,
                  label: value,
                }))}
                placeholder="Select or type provider"
              />
            )}
          </Field>
        )}
        <Field
          label={
            method === "Cash" ? "Receipt / payment reference" : "Transaction ID"
          }
          hint={required ? "Required for this payment." : "Optional."}
        >
          <input
            aria-label={
              method === "Cash" ? "Payment reference" : "Transaction ID"
            }
            required={required}
            disabled={disabled}
            value={reference}
            onChange={(e) => onReference(e.target.value)}
            placeholder={
              method === "Cash" ? "Receipt reference" : "Enter transaction ID"
            }
          />
        </Field>
        {method !== "Cash" && (
          <>
            <Field
              label={
                bank
                  ? "Receiving account number"
                  : "Receiving wallet / mobile number"
              }
            >
              <input
                aria-label={
                  bank
                    ? "Receiving account number"
                    : "Receiving wallet / mobile number"
                }
                disabled={disabled}
                inputMode="numeric"
                value={
                  bank
                    ? (details.bank.accountNumber ?? "")
                    : (details.mobile.walletNumber ?? "")
                }
                onChange={(e) =>
                  update(
                    bank ? "accountNumber" : "walletNumber",
                    e.target.value,
                  )
                }
                placeholder="Optional"
              />
            </Field>
            <Field label="Account holder">
              <input
                aria-label="Account holder"
                disabled={disabled}
                value={current.accountName ?? ""}
                onChange={(e) => update("accountName", e.target.value)}
                placeholder="Optional"
              />
            </Field>
            {bank && (
              <Field label="Branch">
                <input
                  aria-label="Branch"
                  disabled={disabled}
                  value={details.bank.branch ?? ""}
                  onChange={(e) => update("branch", e.target.value)}
                  placeholder="Optional"
                />
              </Field>
            )}
          </>
        )}
      </div>
    </div>
  );
}
