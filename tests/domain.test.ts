import { describe, expect, it } from "vitest";
import { createSeed } from "../src/domain/seed";
import {
  distribute,
  financialEvents,
  makeImei,
  modelFor,
  paidPurchase,
  purchaseDue,
  saleFinancials,
  supplierBalance,
  supplierAdvance,
  today,
  transact,
  validImei,
} from "../src/domain/engine";
import type {
  Command,
  DemoState,
  PurchaseInput,
  SaleInput,
} from "../src/domain/types";

function firstPhone(s: DemoState) {
  return s.devices.find(
    (d) =>
      d.variantId === "variant-1" &&
      d.supplierId === "supplier-1" &&
      d.status === "In Stock",
  )!;
}
function saleInput(s: DemoState, patch: Partial<SaleInput> = {}): SaleInput {
  const d = firstPhone(s);
  return {
    date: today(),
    customer: "Test client",
    phone: "",
    lines: [{ deviceId: d.id, price: 11000000, discount: 0 }],
    received: 11000000,
    tendered: 11000000,
    method: "Cash",
    reference: "",
    ...patch,
  };
}
function purchaseInput(
  imeis = [makeImei(8000), makeImei(8001)],
): PurchaseInput {
  return {
    date: today(),
    supplierId: "supplier-1",
    bill: "",
    notes: "",
    discount: 0,
    incidental: 0,
    paid: 12000000,
    method: "Cash",
    reference: "",
    lines: [
      {
        variantId: "variant-1",
        quantity: imeis.length,
        rate: 10000000,
        devices: imeis.map((imei1) => ({
          imei1,
          imei2: "",
          serial: "",
          condition: "New",
          warranty: "",
        })),
      },
    ],
  };
}
function run(
  s: DemoState,
  command: Command,
  actor = "owner",
  key = crypto.randomUUID(),
) {
  return transact(s, actor, command, key);
}

describe("reconciled presentation seed", () => {
  it("is deterministic for the same initialization date", () => {
    expect(createSeed()).toEqual(createSeed());
  });
  it("has ten available iPhones from five suppliers, with two each", () => {
    const s = createSeed();
    const ds = s.devices.filter(
      (d) => d.variantId === "variant-1" && d.status === "In Stock",
    );
    expect(ds).toHaveLength(10);
    for (const sup of s.suppliers.slice(0, 5))
      expect(ds.filter((d) => d.supplierId === sup.id)).toHaveLength(2);
  });
  it("has valid unique IMEIs and exact purchase cost allocations", () => {
    const s = createSeed();
    expect(new Set(s.devices.map((d) => d.imei1)).size).toBe(s.devices.length);
    expect(s.devices.every((d) => validImei(d.imei1))).toBe(true);
    for (const p of s.purchases)
      expect(
        s.devices
          .filter((d) => d.purchaseId === p.id)
          .reduce((a, d) => a + d.cost, 0),
      ).toBe(p.total);
  });
  it("reconciles supplier ledger balances to opening balances and purchase dues", () => {
    const s = createSeed();
    for (const sup of s.suppliers)
      expect(supplierBalance(s, sup.id)).toBe(
        sup.opening -
          s.payments
            .filter(
              (p) => p.supplierId === sup.id && p.kind === "Supplier payment",
            )
            .reduce((sum, p) => sum + p.openingAllocation, 0) +
          s.purchases
            .filter((p) => p.supplierId === sup.id)
            .reduce((a, p) => a + purchaseDue(s, p.id), 0) -
          supplierAdvance(s, sup.id),
      );
  });
});
describe("IMEI and integer money", () => {
  it("validates checksum, exact length and leading zeros", () => {
    expect(validImei("490154203237518")).toBe(true);
    expect(validImei("490154203237519")).toBe(false);
    expect(validImei("000000000000000")).toBe(true);
    expect(validImei("123")).toBe(false);
    expect(validImei("49015420323751a")).toBe(false);
  });
  it("preserves allocated totals including single-poisha remainders", () => {
    expect(distribute(10001, [1, 1, 1])).toEqual([3334, 3334, 3333]);
    expect(distribute(10001, [1, 2, 3]).reduce((a, b) => a + b, 0)).toBe(10001);
  });
});
describe("purchase and supplier payments", () => {
  it("applies an existing supplier advance to the next purchase without double-counting cash", () => {
    let s = createSeed();
    s.settings.allowAdvances = true;
    const balance = supplierBalance(s, "supplier-1");
    s = run(s, {
      type: "pay",
      supplierId: "supplier-1",
      date: today(),
      amount: balance + 1000000,
      method: "Cash",
      reference: "",
      notes: "",
    }).state;
    const input = purchaseInput();
    input.paid = 0;
    const r = run(s, { type: "purchase", input });
    expect(paidPurchase(r.state, r.reference)).toBe(1000000);
    expect(purchaseDue(r.state, r.reference)).toBe(19000000);
    expect(supplierBalance(r.state, "supplier-1")).toBe(19000000);
    expect(r.state.payments.at(-1)?.advance).toBe(0);
  });
  it("creates stock and BDT 80,000 due, then allocates BDT 30,000 to reach 50,000", () => {
    let s = createSeed();
    const before = supplierBalance(s, "supplier-1");
    const r = run(s, { type: "purchase", input: purchaseInput() });
    s = r.state;
    expect(purchaseDue(s, r.reference)).toBe(8000000);
    expect(supplierBalance(s, "supplier-1")).toBe(before + 8000000);
    s = run(s, {
      type: "pay",
      supplierId: "supplier-1",
      amount: 3000000,
      date: today(),
      method: "Cash",
      reference: "",
      notes: "",
      purchaseId: r.reference,
    }).state;
    expect(purchaseDue(s, r.reference)).toBe(5000000);
    expect(paidPurchase(s, r.reference)).toBe(15000000);
  });
  it("rejects duplicates across both IMEI slots, within a submission and historical records", () => {
    const s = createSeed();
    const p = purchaseInput();
    p.lines[0].devices[0].imei2 = s.devices.find(
      (d) => d.status === "Sold",
    )!.imei1;
    expect(() => run(s, { type: "purchase", input: p })).toThrow(
      /already exists/,
    );
    const same = purchaseInput([makeImei(9999), makeImei(9999)]);
    expect(() => run(s, { type: "purchase", input: same })).toThrow(
      /already exists/,
    );
    expect(s.devices).toHaveLength(250);
  });
  it("rejects quantity mismatch and excess purchase payment atomically", () => {
    const s = createSeed();
    const p = purchaseInput();
    p.lines[0].quantity = 3;
    expect(() => run(s, { type: "purchase", input: p })).toThrow(/Quantity/);
    expect(s.devices).toHaveLength(250);
    p.lines[0].quantity = 2;
    p.paid = 30000000;
    expect(() => run(s, { type: "purchase", input: p })).toThrow(
      /cannot exceed/,
    );
  });
  it("allocates payments to oldest unpaid purchase by default", () => {
    const s = createSeed();
    const oldest = s.purchases
      .filter((p) => p.supplierId === "supplier-1" && purchaseDue(s, p.id) > 0)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    const r = run(s, {
      type: "pay",
      supplierId: "supplier-1",
      amount: 1000000,
      date: today(),
      method: "Cash",
      reference: "",
      notes: "",
    });
    expect(r.state.payments.at(-1)?.allocations[0].purchaseId).toBe(oldest.id);
  });
  it("rejects overpayments until advances are enabled and identifies the advance", () => {
    const s = createSeed();
    const due = supplierBalance(s, "supplier-1");
    const cmd: Command = {
      type: "pay",
      supplierId: "supplier-1",
      date: today(),
      amount: due + 10000,
      method: "Cash",
      reference: "",
      notes: "",
    };
    expect(() => run(s, cmd)).toThrow(/exceeds/);
    s.settings.allowAdvances = true;
    const r = run(s, cmd);
    expect(r.state.payments.at(-1)?.advance).toBe(10000);
    expect(supplierBalance(r.state, "supplier-1")).toBe(-10000);
  });
});
describe("sales, returns and corrections", () => {
  it("sells the exact device, reduces model/supplier stock and earns BDT 10,000", () => {
    const s = createSeed();
    const id = firstPhone(s).id;
    const r = run(s, { type: "sale", input: saleInput(s) }, "staff");
    const stock = r.state.devices.filter(
      (d) => d.variantId === "variant-1" && d.status === "In Stock",
    );
    expect(stock).toHaveLength(9);
    expect(stock.filter((d) => d.supplierId === "supplier-1")).toHaveLength(1);
    expect(r.state.devices.find((d) => d.id === id)?.status).toBe("Sold");
    const sale = r.state.sales.at(-1)!;
    expect(saleFinancials(r.state, sale).profit).toBe(1000000);
    expect(sale.invoice).not.toHaveProperty("cost");
  });
  it("rejects underpayment, duplicate device lines and stale availability", () => {
    const s = createSeed();
    expect(() =>
      run(
        s,
        { type: "sale", input: saleInput(s, { received: 10000000 }) },
        "staff",
      ),
    ).toThrow(/full invoice/);
    const input = saleInput(s);
    input.lines.push(input.lines[0]);
    expect(() => run(s, { type: "sale", input }, "staff")).toThrow(/only once/);
    const sold = run(s, { type: "sale", input: saleInput(s) });
    expect(() =>
      run(sold.state, { type: "sale", input: saleInput(s) }),
    ).toThrow(/no longer available/);
  });
  it("blocks duplicate request keys", () => {
    const s = createSeed();
    const r = run(
      s,
      { type: "sale", input: saleInput(s) },
      "owner",
      "one-request",
    );
    expect(() =>
      run(
        r.state,
        { type: "sale", input: saleInput(r.state) },
        "owner",
        "one-request",
      ),
    ).toThrow(/already been submitted/);
  });
  it("quarantines a refund, reverses revenue/cost, blocks repeat refund and releases after inspection", () => {
    let s = createSeed();
    const d = firstPhone(s);
    const r = run(s, { type: "sale", input: saleInput(s) });
    s = r.state;
    const cmd: Command = {
      type: "customerReturn",
      saleId: r.reference,
      deviceId: d.id,
      imei: d.imei1,
      amount: 11000000,
      reason: "Display issue",
      method: "Cash",
      date: today(),
    };
    expect(() => run(s, { ...cmd, amount: 12000000 })).toThrow(/eligible/);
    s = run(s, cmd).state;
    expect(s.devices.find((x) => x.id === d.id)?.status).toBe("Quarantined");
    expect(saleFinancials(s, s.sales.at(-1)!)).toMatchObject({
      revenue: 0,
      cost: 0,
      profit: 0,
    });
    expect(() => run(s, cmd)).toThrow(/already/);
    s = run(s, {
      type: "adjust",
      deviceId: d.id,
      action: "Release after inspection",
      reason: "Inspection passed",
      date: today(),
    }).state;
    expect(s.devices.find((x) => x.id === d.id)?.status).toBe("In Stock");
  });
  it("records refunds on their event date instead of rewriting the original sale date", () => {
    const s = createSeed();
    const ret = s.returns.find((r) => r.kind === "Customer")!;
    const events = financialEvents(s).filter(
      (e) => e.saleId === ret.transactionId,
    );
    expect(events).toHaveLength(2);
    expect(events.find((e) => e.type === "Customer return")?.date).toBe(
      ret.date,
    );
    expect(events.reduce((a, e) => a + e.revenue - e.cost, 0)).toBe(0);
  });
  it("restores stock with a cancellation and preserves the original invoice", () => {
    const s = createSeed();
    const r = run(s, { type: "sale", input: saleInput(s) });
    const c = run(r.state, {
      type: "cancelSale",
      saleId: r.reference,
      reason: "Wrong invoice",
      date: today(),
    });
    expect(c.state.sales.at(-1)?.status).toBe("Cancelled");
    expect(
      c.state.devices.filter(
        (d) => d.variantId === "variant-1" && d.status === "In Stock",
      ),
    ).toHaveLength(10);
    expect(
      financialEvents(c.state)
        .filter((e) => e.saleId === r.reference)
        .reduce((a, e) => a + e.revenue, 0),
    ).toBe(0);
  });
  it("logs purchase amendments and prohibits them after sale", () => {
    const s = createSeed();
    const d = firstPhone(s);
    const p = s.purchases.find((p) => p.id === d.purchaseId)!;
    const c = run(s, {
      type: "amendPurchase",
      purchaseId: p.id,
      total: p.total + 10000,
      reason: "Bill corrected",
      date: today(),
    });
    expect(
      c.state.purchases.find((x) => x.id === p.id)?.amendments,
    ).toHaveLength(1);
    expect(c.state.devices.find((x) => x.id === d.id)?.cost).toBe(
      d.cost + 5000,
    );
    const sale = run(s, { type: "sale", input: saleInput(s) });
    expect(() =>
      run(sale.state, {
        type: "amendPurchase",
        purchaseId: p.id,
        total: p.total + 10000,
        reason: "Correction",
        date: today(),
      }),
    ).toThrow(/blocked/);
  });
  it("requires owner and reason for stock adjustments", () => {
    const s = createSeed();
    const cmd: Command = {
      type: "adjust",
      deviceId: firstPhone(s).id,
      action: "Write off",
      reason: "Lost",
      date: today(),
    };
    expect(() => run(s, cmd, "staff")).toThrow(/Owner/);
    expect(() => run(s, { ...cmd, reason: "" })).toThrow(/reason/);
    const r = run(s, cmd);
    expect(r.state.adjustments.at(-1)?.to).toBe("Written Off");
    expect(r.state.audit.at(-1)?.reason).toBe("Lost");
  });
  it("blocks staff from supplier, profit-related settings and financial corrections", () => {
    const s = createSeed();
    expect(() =>
      run(s, { type: "settings", record: s.settings }, "staff"),
    ).toThrow(/Owner/);
    expect(() =>
      run(
        s,
        {
          type: "pay",
          supplierId: "supplier-1",
          amount: 1,
          date: today(),
          method: "Cash",
          reference: "",
          notes: "",
        },
        "staff",
      ),
    ).toThrow(/Owner/);
  });
  it("reset creates a reconciled starting position after mutations", () => {
    const s = createSeed();
    const r = run(s, { type: "sale", input: saleInput(s) });
    expect(r.state.sales.length).toBe(s.sales.length + 1);
    const fresh = createSeed();
    expect(
      fresh.devices.filter(
        (d) =>
          modelFor(fresh, d.variantId)?.id === "model-1" &&
          d.variantId === "variant-1" &&
          d.status === "In Stock",
      ),
    ).toHaveLength(10);
  });
});
