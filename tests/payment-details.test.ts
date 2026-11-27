import { describe, expect, it } from "vitest";
import { createSeed } from "./fixtures/seed";
import { transact, today } from "../src/domain/engine";
import { validateWorkspace } from "../src/domain/validation";
import { invoicePayments, saleSettlement } from "../src/domain/customers";
import {
  paymentDescription,
  validatePaymentDetails,
} from "../src/domain/payment-details";
import type { Command, DemoState } from "../src/domain/types";

const base = createSeed();
const bank = {
  kind: "bank" as const,
  bankName: "Eastern Bank",
  accountNumber: "001234567890",
  accountName: "Counter account",
  branch: "Dhanmondi",
};
const mobile = {
  kind: "mobile" as const,
  providerName: "bKash",
  walletNumber: "01700123456",
};
const run = (state: DemoState, command: Command) =>
  transact(state, "owner", command, crypto.randomUUID());
function credit() {
  return run(base, {
    type: "saleEntry",
    newCustomer: {
      name: "Payment Customer",
      phone: "01933112244",
      email: "",
      address: "",
      notes: "",
    },
    input: {
      date: today(),
      customer: "",
      phone: "",
      paymentMode: "Credit sale",
      dueDate: today(),
      lines: [
        {
          deviceId: base.devices.find(
            (d) => d.variantId === "variant-1" && d.status === "In Stock",
          )!.id,
          price: 11000000,
          discount: 0,
        },
      ],
      received: 6000000,
      tendered: 6000000,
      method: "Bank transfer",
      reference: "BANK-SALE",
      paymentDetails: bank,
    },
  });
}
describe("structured payment tracking", () => {
  it("requires a provider and transaction ID only for positive non-cash movements", () => {
    expect(() =>
      validatePaymentDetails("Cash", 100, "", undefined),
    ).not.toThrow();
    expect(() =>
      validatePaymentDetails("Bank transfer", 0, "", undefined),
    ).not.toThrow();
    expect(() =>
      validatePaymentDetails("Bank transfer", 100, "", bank),
    ).toThrow("Transaction ID");
    expect(() =>
      validatePaymentDetails("Bank transfer", 100, "BANK-1", mobile),
    ).toThrow("Bank name");
    expect(() =>
      validatePaymentDetails("Mobile wallet", 100, "MFS-1", bank),
    ).toThrow("provider");
    expect(() =>
      validatePaymentDetails("Mobile wallet", 100, "MFS-1", mobile),
    ).not.toThrow();
  });
  it("stages a preview without touching source records or consuming invoice numbering", () => {
    const before = JSON.stringify(base);
    const result = credit();
    expect(JSON.stringify(base)).toBe(before);
    expect(result.state.settings.invoiceSequence).toBe(
      base.settings.invoiceSequence + 1,
    );
    const sale = result.state.sales.at(-1)!;
    expect(sale.paymentDetails).toEqual(bank);
    expect(saleSettlement(result.state, sale).due).toBe(5000000);
    expect(sale.total - sale.lines[0].cost).toBe(1000000);
    expect(() => validateWorkspace(result.state)).not.toThrow();
  });
  it("stores later collections separately and keeps refunds linked when references are transaction IDs", () => {
    const first = credit();
    const sale = first.state.sales.at(-1)!;
    const collected = run(first.state, {
      type: "collectCustomer",
      customerId: sale.customerId!,
      saleId: sale.id,
      date: today(),
      amount: 3000000,
      method: "Mobile wallet",
      reference: "MFS-COLLECT",
      paymentDetails: mobile,
      notes: "",
    });
    expect(saleSettlement(collected.state, sale).due).toBe(2000000);
    expect(collected.state.payments.at(-1)!.paymentDetails).toEqual(mobile);
    const result = run(collected.state, {
      type: "customerReturn",
      saleId: sale.id,
      deviceId: sale.lines[0].deviceId,
      imei: sale.lines[0].imei1,
      amount: 11000000,
      reason: "Inspected return",
      date: today(),
      method: "Bank transfer",
      paymentReference: "BANK-REFUND",
      paymentDetails: bank,
    });
    expect(result.state.payments.at(-1)!.reference).toBe("BANK-REFUND");
    expect(result.state.payments.at(-1)!.returnId).toBe(result.reference);
    expect(result.state.payments.at(-1)!.amount).toBe(9000000);
    expect(saleSettlement(result.state, result.state.sales.at(-1)!).due).toBe(
      0,
    );
    expect(() => validateWorkspace(result.state)).not.toThrow();
  });
  it("requires fresh refund tracking on cancellation and preserves original payment details", () => {
    const first = credit();
    const sale = first.state.sales.at(-1)!;
    expect(() =>
      run(first.state, {
        type: "cancelSale",
        saleId: sale.id,
        date: today(),
        reason: "Cancelled",
        method: "Bank transfer",
      }),
    ).toThrow("Transaction ID");
    const result = run(first.state, {
      type: "cancelSale",
      saleId: sale.id,
      date: today(),
      reason: "Cancelled",
      method: "Mobile wallet",
      reference: "MFS-CANCEL",
      paymentDetails: mobile,
    });
    expect(result.state.sales.at(-1)!.paymentDetails).toEqual(bank);
    expect(result.state.sales.at(-1)!.cancellation?.paymentDetails).toEqual(
      mobile,
    );
    expect(result.state.payments.at(-1)!.amount).toBe(6000000);
    expect(() => validateWorkspace(result.state)).not.toThrow();
  });
  it("masks accounts in public document fields and keeps leading zeroes internally", () => {
    expect(paymentDescription(bank)).toContain("001234567890");
    expect(paymentDescription(bank, true)).toContain("7890");
    expect(paymentDescription(bank, true)).not.toContain("00123456");
    const result = credit();
    const sale = result.state.sales.at(-1)!;
    expect(JSON.stringify(invoicePayments(result.state, sale))).not.toContain(
      "001234567890",
    );
  });
  it("accepts unchanged historical workspaces without optional payment metadata", () => {
    const legacy = structuredClone(base);
    legacy.payments.forEach((p) => delete p.paymentDetails);
    legacy.sales.forEach((s) => delete s.paymentDetails);
    expect(() => validateWorkspace(legacy)).not.toThrow();
  });
});
