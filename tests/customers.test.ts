import { describe, expect, it } from "vitest";
import { createLegacySeed, createSeed } from "./fixtures/seed";
import { enrichSeed } from "./fixtures/seed-expansion";
import {
  financialEvents,
  saleFinancials,
  today,
  transact,
} from "../src/domain/engine";
import {
  buildCustomerLedger,
  customerBalance,
  migrateCustomers,
  normalizeMobile,
  saleSettlement,
  validMobile,
  validateCustomers,
} from "../src/domain/customers";
import { loadWorkspace } from "../src/store/workspace";
import type { Command, DemoState, SaleInput } from "../src/domain/types";

const base = createSeed();
const contact = {
  name: "Credit customer",
  phone: "+880 1711-223344",
  email: "",
  address: "Dhanmondi, Dhaka",
  notes: "Internal contact note",
};
const day = (offset = 0) =>
  new Date(Date.parse(today()) + offset * 86400000).toISOString().slice(0, 10);
function run(
  s: DemoState,
  command: Command,
  user = "owner",
  key = crypto.randomUUID(),
) {
  return transact(s, user, command, key);
}
function input(s = base, patch: Partial<SaleInput> = {}): SaleInput {
  const devices = s.devices.filter(
    (d) =>
      d.variantId === "variant-1" &&
      d.status === "In Stock" &&
      d.acquired <= day(-2),
  );
  return {
    date: day(-2),
    customer: "",
    phone: "",
    lines: [{ deviceId: devices[0].id, price: 11000000, discount: 0 }],
    received: 6000000,
    tendered: 6000000,
    method: "Cash",
    reference: "INITIAL",
    paymentMode: "Credit sale",
    dueDate: day(7),
    ...patch,
  };
}
function credit(patch: Partial<SaleInput> = {}) {
  const result = run(base, {
    type: "saleEntry",
    input: input(base, patch),
    newCustomer: contact,
  });
  return { ...result, sale: result.state.sales.at(-1)! };
}

describe("customer identity and atomic checkout", () => {
  it("rejects credit invoice totals outside safe integer money precision", () => {
    const devices = base.devices
      .filter((d) => d.variantId === "variant-1" && d.status === "In Stock")
      .slice(0, 2);
    expect(() =>
      credit({
        date: today(),
        lines: devices.map((d) => ({
          deviceId: d.id,
          price: Number.MAX_SAFE_INTEGER,
          discount: 0,
        })),
        received: 0,
        tendered: 0,
      }),
    ).toThrow(/Invoice total/);
  });
  it("normalizes Bangladesh numbers and rejects duplicate mobile identities without merging names", () => {
    expect(normalizeMobile(contact.phone)).toBe("01711223344");
    expect(normalizeMobile("8801711223344")).toBe("01711223344");
    expect(validMobile("+8801711223344")).toBe(true);
    expect(validMobile("01211223344")).toBe(false);
    const first = credit();
    expect(() =>
      run(first.state, {
        type: "customer",
        record: {
          ...contact,
          id: "duplicate",
          phone: "01711223344",
          active: true,
        },
      }),
    ).toThrow(/already exists/);
    const other = run(first.state, {
      type: "customer",
      record: {
        ...contact,
        id: "same-name",
        phone: "01811223344",
        active: true,
      },
    });
    expect(
      other.state.customers?.filter((c) => c.name === contact.name),
    ).toHaveLength(2);
  });
  it("leaves no contact, sequence, stock or ledger changes when checkout fails", () => {
    const snapshot = JSON.stringify(base);
    expect(() =>
      run(base, {
        type: "saleEntry",
        newCustomer: contact,
        input: input(base, { lines: [] }),
      }),
    ).toThrow(/device/);
    expect(() =>
      run(base, {
        type: "saleEntry",
        newCustomer: contact,
        input: input(base, { dueDate: day(-3) }),
      }),
    ).toThrow(/Repayment/);
    expect(JSON.stringify(base)).toBe(snapshot);
  });
  it("freezes invoice customer details while future sales use the edited profile", () => {
    const first = credit();
    const customer = first.state.customers!.find(
      (c) => c.id === first.sale.customerId,
    )!;
    const edited = run(first.state, {
      type: "customer",
      record: { ...customer, name: "Updated name", address: "Uttara" },
    });
    expect(edited.state.sales.at(-1)?.customer).toBe(contact.name);
    expect(edited.state.sales.at(-1)?.customerAddress).toBe(contact.address);
    const second = run(edited.state, {
      type: "sale",
      input: input(edited.state, { customerId: customer.id }),
    });
    expect(second.state.sales.at(-1)?.customer).toBe("Updated name");
  });
  it("permits staff contact maintenance and paid checkout, but blocks credit, collections and deactivation", () => {
    const registered = run(
      base,
      {
        type: "customer",
        record: { ...contact, id: "staff-contact", active: true },
      },
      "staff",
    );
    const paid = run(
      registered.state,
      {
        type: "sale",
        input: input(registered.state, {
          paymentMode: "Full payment",
          received: 11000000,
          tendered: 11000000,
          customerId: "staff-contact",
        }),
      },
      "staff",
    );
    expect(paid.state.sales.at(-1)?.actor).toBe("staff");
    expect(() =>
      run(
        registered.state,
        {
          type: "sale",
          input: input(registered.state, { customerId: "staff-contact" }),
        },
        "staff",
      ),
    ).toThrow(/Owner/);
    expect(() =>
      run(
        registered.state,
        {
          type: "customer",
          record: { ...contact, id: "staff-contact", active: false },
        },
        "staff",
      ),
    ).toThrow(/Owner/);
    expect(() =>
      run(
        registered.state,
        {
          type: "collectCustomer",
          customerId: "staff-contact",
          date: today(),
          amount: 1,
          method: "Cash",
          reference: "",
          notes: "",
        },
        "staff",
      ),
    ).toThrow(/Owner|authorization/);
  });
});

describe("credit settlements and lifecycle", () => {
  it("separates overdue payment status from lifecycle and calculates cash change against the collection", () => {
    const first = credit({ dueDate: day(-1), tendered: 7000000 });
    expect(first.sale.status).toBe("Completed");
    expect(saleSettlement(first.state, first.sale).status).toBe("Overdue");
    expect(saleSettlement(first.state, first.sale, day(-1)).status).toBe(
      "Partially Paid",
    );
    expect(first.sale.tendered - first.sale.received).toBe(1000000);
  });
  it("posts 110,000 revenue and 10,000 profit, then collects 30,000 without adding revenue", () => {
    const first = credit();
    expect(saleSettlement(first.state, first.sale).due).toBe(5000000);
    expect(saleFinancials(first.state, first.sale).profit).toBe(1000000);
    expect(saleSettlement(first.state, first.sale).status).toBe(
      "Partially Paid",
    );
    const result = run(first.state, {
      type: "collectCustomer",
      customerId: first.sale.customerId!,
      date: day(-1),
      amount: 3000000,
      method: "Bank transfer",
      reference: "BANK-1",
      paymentDetails: {kind:"bank",bankName:"Test Bank"},
      notes: "",
    });
    expect(customerBalance(result.state, first.sale.customerId!)).toBe(2000000);
    expect(saleFinancials(result.state, first.sale).profit).toBe(1000000);
    expect(financialEvents(result.state)).toEqual(financialEvents(first.state));
    expect(saleSettlement(result.state, first.sale, day(-2)).due).toBe(5000000);
    expect(() => validateCustomers(result.state)).not.toThrow();
  });
  it("applies a 110,000 return to 100,000 due and refunds 10,000 on a two-device 220,000 invoice", () => {
    const devices = base.devices
      .filter(
        (d) =>
          d.variantId === "variant-1" &&
          d.status === "In Stock" &&
          d.acquired <= day(-2),
      )
      .slice(0, 2);
    const first = credit({
      lines: devices.map((d) => ({
        deviceId: d.id,
        price: 11000000,
        discount: 0,
      })),
      received: 12000000,
      tendered: 12000000,
    });
    const result = run(first.state, {
      type: "customerReturn",
      saleId: first.sale.id,
      deviceId: devices[0].id,
      imei: devices[0].imei1,
      amount: 11000000,
      reason: "Charging fault",
      method: "Cash",
      date: today(),
    });
    expect(result.state.returns.at(-1)).toMatchObject({
      amount: 11000000,
      dueReduction: 10000000,
      cashRefund: 1000000,
    });
    expect(saleSettlement(result.state, first.sale)).toMatchObject({
      due: 0,
      refunds: 1000000,
      returnValue: 11000000,
    });
    expect(
      result.state.devices.find((d) => d.id === devices[0].id)?.status,
    ).toBe("Quarantined");
    expect(() => validateCustomers(result.state)).not.toThrow();
    expect(() =>
      run(result.state, {
        type: "customerReturn",
        saleId: first.sale.id,
        deviceId: devices[0].id,
        imei: devices[0].imei1,
        amount: 11000000,
        reason: "Again",
        method: "Cash",
        date: today(),
      }),
    ).toThrow(/already/);
  });
  it("does not manufacture zero payments and cancels unpaid sales on the explicit cancellation date", () => {
    const first = credit({ received: 0, tendered: 0 });
    expect(
      first.state.payments.filter((p) => p.saleId === first.sale.id),
    ).toHaveLength(0);
    const cancelled = run(first.state, {
      type: "cancelSale",
      saleId: first.sale.id,
      reason: "Changed order",
      date: day(-1),
    });
    const sale = cancelled.state.sales.at(-1)!;
    expect(sale.cancellation).toMatchObject({
      date: day(-1),
      dueCleared: 11000000,
      refunded: 0,
    });
    expect(
      financialEvents(cancelled.state).find(
        (e) => e.saleId === sale.id && e.type === "Cancellation",
      )?.date,
    ).toBe(day(-1));
    expect(saleSettlement(cancelled.state, sale).due).toBe(0);
    expect(saleSettlement(cancelled.state, sale, day(-2)).due).toBe(11000000);
    expect(() => validateCustomers(cancelled.state)).not.toThrow();
  });
  it("cancels after later collections, refunding only actual net receipts", () => {
    const first = credit();
    const collected = run(first.state, {
      type: "collectCustomer",
      customerId: first.sale.customerId!,
      date: day(-1),
      amount: 3000000,
      method: "Cash",
      reference: "",
      notes: "",
    });
    const cancelled = run(collected.state, {
      type: "cancelSale",
      saleId: first.sale.id,
      reason: "Order cancelled",
      date: today(),
    });
    expect(cancelled.state.sales.at(-1)?.cancellation).toMatchObject({
      dueCleared: 2000000,
      refunded: 9000000,
    });
    expect(
      saleSettlement(cancelled.state, cancelled.state.sales.at(-1)!),
    ).toMatchObject({ due: 0, netCollected: 0 });
    expect(() => validateCustomers(cancelled.state)).not.toThrow();
  });
  it("unpaid returns reduce dues without refunding money or offsetting other invoices", () => {
    const first = credit({ received: 0, tendered: 0 });
    const second = run(first.state, {
      type: "sale",
      input: input(first.state, {
        customerId: first.sale.customerId,
        received: 0,
        tendered: 0,
      }),
    });
    const line = first.sale.lines[0];
    const returned = run(second.state, {
      type: "customerReturn",
      saleId: first.sale.id,
      deviceId: line.deviceId,
      imei: line.imei1,
      amount: 11000000,
      reason: "Inspection",
      method: "Cash",
      date: today(),
    });
    expect(returned.state.returns.at(-1)?.cashRefund).toBe(0);
    expect(customerBalance(returned.state, first.sale.customerId!)).toBe(
      11000000,
    );
    expect(() => validateCustomers(returned.state)).not.toThrow();
  });
  it("allocates oldest first and rejects stale balances, excess, future and backdated collections", () => {
    const first = credit();
    const second = run(first.state, {
      type: "sale",
      input: input(first.state, {
        customerId: first.sale.customerId,
        date: day(-1),
        received: 0,
        tendered: 0,
      }),
    });
    const command: Command = {
      type: "collectCustomer",
      customerId: first.sale.customerId!,
      date: today(),
      amount: 6000000,
      method: "Cash",
      reference: "",
      notes: "",
    };
    const collected = run(second.state, command);
    expect(collected.state.payments.at(-1)?.customerAllocations).toEqual([
      { saleId: first.sale.id, amount: 5000000 },
      { saleId: second.reference, amount: 1000000 },
    ]);
    expect(() =>
      run(collected.state, {
        ...command,
        expectedDues: [{ saleId: first.sale.id, amount: 5000000 }],
      }),
    ).toThrow(/changed/);
    expect(() =>
      run(collected.state, { ...command, amount: 999999999 }),
    ).toThrow(/exceeds/);
    expect(() => run(collected.state, { ...command, date: day(1) })).toThrow(
      /future/,
    );
    expect(() =>
      run(collected.state, { ...command, date: day(-1), amount: 1 }),
    ).toThrow(/latest settlement/);
    expect(() => validateCustomers(collected.state)).not.toThrow();
  });
  it("allows inactive customers to settle old dues but cannot post new invoices for them", () => {
    const first = credit();
    const customer = first.state.customers!.find(
      (c) => c.id === first.sale.customerId,
    )!;
    const inactive = run(first.state, {
      type: "customer",
      record: { ...customer, active: false },
    });
    expect(() =>
      run(inactive.state, {
        type: "sale",
        input: input(inactive.state, { customerId: customer.id }),
      }),
    ).toThrow(/active customer/);
    const settled = run(inactive.state, {
      type: "collectCustomer",
      customerId: customer.id,
      date: today(),
      amount: 5000000,
      method: "Cash",
      reference: "",
      notes: "",
    });
    expect(customerBalance(settled.state, customer.id)).toBe(0);
  });
  it("keeps linked exchanges independent and protects duplicate transaction keys", () => {
    const first = credit({ received: 0, tendered: 0 });
    const l = first.sale.lines[0];
    const returned = run(first.state, {
      type: "customerReturn",
      saleId: first.sale.id,
      deviceId: l.deviceId,
      imei: l.imei1,
      amount: 11000000,
      reason: "Exchange model",
      method: "Cash",
      date: today(),
    });
    const replacement = run(
      returned.state,
      {
        type: "sale",
        input: input(returned.state, {
          date: today(),
          customerId: first.sale.customerId,
          exchangeReturnId: returned.reference,
        }),
      },
      "owner",
      "replacement",
    );
    expect(replacement.state.returns.at(-1)?.exchangeSaleId).toBe(
      replacement.reference,
    );
    expect(customerBalance(replacement.state, first.sale.customerId!)).toBe(
      5000000,
    );
    expect(() =>
      run(
        replacement.state,
        { type: "sale", input: input(replacement.state) },
        "owner",
        "replacement",
      ),
    ).toThrow(/already been submitted/);
    expect(() => validateCustomers(replacement.state)).not.toThrow();
  });
});

describe("independently versioned customer migration", () => {
  it("supports customer migration before the activity pack without losing later history", () => {
    const first = migrateCustomers(createLegacySeed());
    const customers = structuredClone(first.customers);
    const expanded = enrichSeed(first);
    expect(expanded.customers!.slice(0, customers!.length)).toEqual(customers);
    expect(expanded.customers!.length).toBeGreaterThan(customers!.length);
    expect(
      expanded.sales.every((sale) => saleSettlement(expanded, sale).due === 0),
    ).toBe(true);
    expect(() => validateCustomers(expanded)).not.toThrow();
  });
  it("merges only normalized mobiles, keeps name-only identities separate and links identifiable phone-only sales", () => {
    const legacy = structuredClone(base);
    delete legacy.customerRevision;
    delete legacy.customers;
    delete legacy.customerLedger;
    legacy.sales.forEach((sale) => {
      delete sale.customerId;
    });
    legacy.sales[0].customer = "Same name";
    legacy.sales[0].phone = "+8801711123456";
    legacy.sales[1].customer = "Changed invoice name";
    legacy.sales[1].phone = "01711123456";
    legacy.sales[2].customer = "Name only";
    legacy.sales[2].phone = "";
    legacy.sales[3].customer = "Name only";
    legacy.sales[3].phone = "";
    legacy.sales[4].customer = "";
    legacy.sales[4].phone = "01811123456";
    const result = migrateCustomers(legacy);
    expect(result.sales[0].customerId).toBe(result.sales[1].customerId);
    expect(result.sales[2].customerId).not.toBe(result.sales[3].customerId);
    expect(result.sales[4].customerId).toBeTruthy();
    expect(result.sales[4].customer).toBe("");
    expect(() => validateCustomers(result)).not.toThrow();
  });
  it("preserves original invoice snapshots, collections and zero historical dues; refresh is idempotent", () => {
    const legacy = structuredClone(base);
    delete legacy.customerRevision;
    delete legacy.customers;
    delete legacy.customerLedger;
    legacy.sales.forEach((sale) => {
      delete sale.customerId;
    });
    const original = structuredClone(legacy);
    const migrated = migrateCustomers(legacy);
    expect(legacy).toEqual(original);
    expect(migrated.customers!.length).toBeGreaterThan(50);
    expect(
      migrated.sales.map(({ customerId, ...sale }) => {
        void customerId;
        return sale;
      }),
    ).toEqual(original.sales);
    expect(migrated.payments).toEqual(original.payments);
    expect(
      migrated.sales.every((sale) => saleSettlement(migrated, sale).due === 0),
    ).toBe(true);
    expect(migrateCustomers(migrated)).toBe(migrated);
    expect(migrated.customerLedger).toEqual(buildCustomerLedger(migrated));
  });
  it("retains original bytes on storage failure and preserves newer edits during migration", () => {
    const legacy = structuredClone(base);
    delete legacy.customerRevision;
    delete legacy.customers;
    delete legacy.customerLedger;
    legacy.sales.forEach((sale) => {
      delete sale.customerId;
    });
    let raw = JSON.stringify({ data: legacy, userId: "staff" });
    const original = raw;
    const failed = loadWorkspace({
      getItem: () => raw,
      setItem: () => {
        throw Error("Quota");
      },
    });
    expect(failed.data).toEqual(legacy);
    expect(raw).toBe(original);
    expect(failed.storageError).toContain("unchanged");
    let reads = 0;
    const loaded = loadWorkspace({
      getItem: () => {
        if (++reads === 2) {
          legacy.settings.name = "Newer business";
          raw = JSON.stringify({ data: legacy, userId: "owner" });
        }
        return raw;
      },
      setItem: (_k, v) => {
        raw = v;
      },
    });
    expect(loaded.data.settings.name).toBe("Newer business");
    expect(loaded.data.customerRevision).toBe(1);
    expect(loaded.userId).toBe("owner");
    expect(
      loadWorkspace({
        getItem: () => raw,
        setItem: (_k, v) => {
          raw = v;
        },
      }).data,
    ).toEqual(loaded.data);
  });
});
