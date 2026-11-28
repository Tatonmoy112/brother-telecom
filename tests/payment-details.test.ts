import { describe, expect, it } from "vitest";
import {
  paymentDescription,
  validatePaymentDetails,
} from "../src/domain/payment-details";
import { createSeed } from "./fixtures/seed";
import { transact, today } from "../src/domain/engine";
import { saleSettlement } from "../src/domain/customers";
import { validateWorkspace } from "../src/domain/validation";

describe("method-only immediate payment", () => {
  it.each(["Cash", "Bank transfer", "Mobile wallet"] as const)(
    "posts a fully paid %s sale without tracking metadata",
    (method) => {
      const before = createSeed();
      const device = before.devices.find((d) => d.status === "In Stock")!;
      const { state, reference } = transact(
        before,
        "owner",
        {
          type: "sale",
          input: {
            date: today(),
            customerId: before.customers![0].id,
            customer: "",
            phone: "",
            lines: [{ deviceId: device.id, price: 11000000, discount: 0 }],
            received: 11000000,
            tendered: 11000000,
            method,
            reference: "",
          },
        },
        "method-test",
      );
      expect(
        saleSettlement(
          state,
          state.sales.find((sale) => sale.id === reference)!,
        ).due,
      ).toBe(0);
      expect(() => validateWorkspace(state)).not.toThrow();
    },
  );
  it("allows omitted tracking and validates explicitly supplied metadata", () => {
    expect(() =>
      validatePaymentDetails("Bank transfer", 100, ""),
    ).not.toThrow();
    expect(() =>
      validatePaymentDetails("Mobile wallet", 100, ""),
    ).not.toThrow();
    expect(() =>
      validatePaymentDetails("Bank transfer", 100, "", {
        kind: "bank",
        bankName: "",
      }),
    ).toThrow(/Bank name/);
  });
  it("preserves masking for optional historical tracking", () => {
    expect(
      paymentDescription(
        { kind: "bank", bankName: "Bank", accountNumber: "1234567890" },
        true,
      ),
    ).toContain("7890");
    expect(
      paymentDescription(
        { kind: "bank", bankName: "Bank", accountNumber: "1234567890" },
        true,
      ),
    ).not.toContain("1234567890");
  });
});
