import { readWorkspaceSnapshot } from "../src/store/workspace";
import { describe, expect, it } from "vitest";
import { createLegacySeed } from "./fixtures/seed";
import {
  transact,
  today,
  makeImei,
  purchaseDue,
  supplierBalance,
} from "../src/domain/engine";
import { saleSettlement } from "../src/domain/customers";
import { validateWorkspace } from "../src/domain/validation";
import type { PurchaseInput, SaleInput } from "../src/domain/types";
const base = () => createLegacySeed();
const purchase = (): PurchaseInput => ({
  supplierId: "supplier-1",
  date: today(),
  bill: "NEW-BILL",
  notes: "",
  discount: 0,
  incidental: 0,
  paid: 20000,
  method: "Cash",
  reference: "",
  lines: [
    {
      variantId: "variant-1",
      quantity: 2,
      rate: 10000,
      devices: [1, 2].map((n) => ({
        imei1: makeImei(99900 + n),
        imei2: "",
        serial: "",
        condition: "New",
        warranty: "",
        targetPrice: 12000 + n,
      })),
    },
  ],
});
function sale(s = base()): SaleInput {
  return {
    date: today(),
    customerId: s.customers![0].id,
    customer: "",
    phone: "",
    lines: s.devices
      .filter((d) => d.status === "In Stock")
      .slice(0, 2)
      .map((d, i) => ({ deviceId: d.id, price: 10000 + i, discount: 0 })),
    discount: 101,
    received: 19900,
    tendered: 19900,
    method: "Cash",
    reference: "",
  };
}
describe("immediate-payment invariants", () => {
  it("stores different target prices on identical variants and pays the purchase itself", () => {
    const previous = base();
    previous.settings.paymentMethods = ["Mobile wallet"];
    const { state, reference } = transact(
      previous,
      "owner",
      { type: "purchase", input: purchase() },
      "cash",
    );
    const devices = state.devices.filter((d) => d.purchaseId === reference);
    expect(devices.map((d) => d.targetPrice)).toEqual([12001, 12002]);
    expect(new Set(devices.map((d) => d.variantId)).size).toBe(1);
    expect(purchaseDue(state, reference)).toBe(0);
    expect(supplierBalance(state, "supplier-1")).toBe(0);
    expect(state.payments.at(-1)?.allocations).toEqual([
      { purchaseId: reference, amount: 20000 },
    ]);
    expect(previous.devices).not.toEqual(state.devices);
  });
  it.each([0, -1, 1.5, Number.NaN])(
    "rejects invalid target price %s atomically",
    (targetPrice) => {
      const previous = base(),
        original = structuredClone(previous),
        input = purchase();
      input.lines[0].devices[0].targetPrice = targetPrice;
      expect(() =>
        transact(previous, "owner", { type: "purchase", input }, "invalid"),
      ).toThrow(/Target price/);
      expect(previous).toEqual(original);
    },
  );
  it("allocates the invoice discount exactly without changing device costs", () => {
    const previous = base(),
      input = sale(previous);
    const { state, reference } = transact(
      previous,
      "owner",
      { type: "sale", input },
      "discount",
    );
    const posted = state.sales.find((row) => row.id === reference)!;
    expect(posted.lines.map((line) => line.discount)).toEqual([51, 50]);
    expect(posted.total).toBe(19900);
    expect(posted.received).toBe(19900);
    expect(saleSettlement(state, posted).due).toBe(0);
    expect(() => validateWorkspace(state)).not.toThrow();
    expect(state.devices.map((d) => d.cost)).toEqual(
      previous.devices.map((d) => d.cost),
    );
  });
  it.each([20001, -1, 0.1])(
    "rejects invalid invoice discount %s",
    (discount) => {
      const previous = base(),
        input = { ...sale(previous), discount };
      expect(() =>
        transact(previous, "owner", { type: "sale", input }, "bad-discount"),
      ).toThrow();
    },
  );
  it("requires a complete registered customer and blocks direct credit commands", () => {
    const previous = base();
    const input = sale(previous);
    delete input.customerId;
    expect(() =>
      transact(previous, "owner", { type: "sale", input }, "anonymous"),
    ).toThrow(/Customer name/);
    expect(() =>
      transact(
        previous,
        "owner",
        {
          type: "sale",
          input: { ...sale(previous), paymentMode: "Credit sale" },
        },
        "credit",
      ),
    ).toThrow(/disabled/);
    expect(() =>
      transact(
        previous,
        "owner",
        {
          type: "supplier",
          record: { ...previous.suppliers[0], id: "NEW", opening: 100 },
        },
        "opening",
      ),
    ).toThrow(/opening balances/);
  });
  it("blocks supplier credit returns and advances", () => {
    const previous = base();
    const device = previous.devices.find((d) => d.status === "In Stock")!;
    expect(() =>
      transact(
        previous,
        "owner",
        {
          type: "supplierReturn",
          deviceId: device.id,
          amount: device.cost,
          reason: "Defect",
          method: "Cash",
          settlement: "Credit",
          date: today(),
        },
        "credit-return",
      ),
    ).toThrow(/immediate refund/);
    expect(() =>
      transact(
        previous,
        "owner",
        {
          type: "settings",
          record: { ...previous.settings, allowAdvances: true },
        },
        "advances",
      ),
    ).toThrow(/advances are disabled/);
  });
  it("returns a zero-net discounted phone without manufacturing a cash refund", () => {
    const previous = base(),
      input = sale(previous);
    input.discount = 20000;
    input.received = 1;
    input.tendered = 1;
    const posted = transact(
      previous,
      "owner",
      { type: "sale", input },
      "deep-discount",
    );
    const invoice = posted.state.sales.at(-1)!;
    const line = invoice.lines.find((line) => line.price === line.discount)!;
    const count = posted.state.payments.length;
    const result = transact(
      posted.state,
      "owner",
      {
        type: "customerReturn",
        saleId: invoice.id,
        deviceId: line.deviceId,
        imei: line.imei1,
        amount: 0,
        date: today(),
        method: "Cash",
        reason: "Returned",
      },
      "zero-refund",
    );
    expect(result.state.payments).toHaveLength(count);
    expect(
      result.state.devices.find((d) => d.id === line.deviceId)?.status,
    ).toBe("Quarantined");
    expect(() => validateWorkspace(result.state)).not.toThrow();
  });
  it("respects disabled sale methods while purchases remain payable in Cash", () => {
    const previous = base();
    previous.settings.paymentMethods = ["Mobile wallet"];
    expect(() =>
      transact(
        previous,
        "owner",
        { type: "sale", input: sale(previous) },
        "disabled-method",
      ),
    ).toThrow(/disabled/);
    expect(() =>
      transact(
        previous,
        "owner",
        { type: "purchase", input: purchase() },
        "cash-purchase",
      ),
    ).not.toThrow();
  });
  it("reads historical credit records without settling or rewriting their amounts", () => {
    const legacy = base();
    const invoice = legacy.sales[0];
    invoice.received = 6000000;
    invoice.tendered = 6000000;
    invoice.paymentMode = "Credit sale";
    invoice.dueDate = today();
    legacy.payments.find(
      (payment) =>
        payment.kind === "Sales collection" && payment.saleId === invoice.id,
    )!.amount = 6000000;
    const raw = JSON.stringify({ data: legacy, userId: "owner" });
    const snapshot = readWorkspaceSnapshot(raw);
    const retained = snapshot.data.sales.find(
      (sale) => sale.id === invoice.id,
    )!;
    expect(retained.received).toBe(6000000);
    expect(retained.total).toBe(invoice.total);
    expect(saleSettlement(snapshot.data, retained).due).toBe(
      invoice.total - 6000000,
    );
    expect(snapshot.data.payments).toHaveLength(legacy.payments.length);
  });
  it("loads historical devices without target prices", () => {
    const previous = base();
    delete previous.devices[0].targetPrice;
    expect(() => validateWorkspace(previous)).not.toThrow();
  });
});
