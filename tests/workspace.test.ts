import { describe, expect, it } from "vitest";
import { validateWorkspace } from "../src/domain/validation";
import { createEmptyWorkspace, clearWorkspace } from "../src/domain/workspace";
import { createLegacySeed, createSeed } from "./fixtures/seed";
import { enrichSeed, LEGACY_SUPPLIER_NOTE } from "./fixtures/seed-expansion";
import {
  financialEvents,
  makeImei,
  purchaseDue,
  today,
  transact,
  validImei,
} from "../src/domain/engine";
import { loadWorkspace, WORKSPACE_STORAGE } from "../src/store/workspace";

function memory(raw: string | null = null) {
  let value = raw;
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next;
    },
  };
}

describe("expanded workspace activity", () => {
  it("fills every module with reconciled, varied operational history", () => {
    const state = createSeed();
    expect([
      state.suppliers.length,
      state.models.length,
      state.variants.length,
      state.devices.length,
      state.purchases.length,
      state.sales.length,
    ]).toEqual([12, 18, 40, 250, 60, 100]);
    expect(state.seedRevision).toBe(2);
    expect(() => validateWorkspace(state)).not.toThrow();
    const imeis = state.devices
      .flatMap((device) => [device.imei1, device.imei2])
      .filter(Boolean);
    expect(imeis.every(validImei)).toBe(true);
    expect(new Set(imeis).size).toBe(imeis.length);
    expect(new Set(state.devices.map((device) => device.status)).size).toBe(5);
    expect(state.sales.some((sale) => sale.lines.length > 1)).toBe(true);
    expect(state.sales.some((sale) => sale.status === "Cancelled")).toBe(true);
    expect(state.sales.some((sale) => sale.exchangeReturnId)).toBe(true);
    expect(state.returns.some((record) => record.settlement === "Credit")).toBe(
      true,
    );
    expect(state.returns.some((record) => record.settlement === "Refund")).toBe(
      true,
    );
    expect(state.adjustments.some((record) => record.type === "Recover")).toBe(
      true,
    );
    expect(state.purchases.some((record) => record.amendments.length)).toBe(
      true,
    );
    const dues = state.purchases.map((purchase) =>
      purchaseDue(state, purchase.id),
    );
    expect(dues.some((due) => due === 0)).toBe(true);
    expect(
      state.purchases.some((purchase, i) => dues[i] === purchase.total),
    ).toBe(true);
    expect(
      state.purchases.some(
        (purchase, i) => dues[i] > 0 && dues[i] < purchase.total,
      ),
    ).toBe(true);
    expect(
      new Set(financialEvents(state).map((event) => event.date)).size,
    ).toBeGreaterThan(70);
    for (const device of state.devices) {
      const events = state.events.filter(
        (event) => event.deviceId === device.id,
      );
      expect(events.length).toBeGreaterThan(0);
      expect(events.map((event) => event.date)).toEqual(
        events.map((event) => event.date).sort(),
      );
    }
  });

  it("preserves original records and custom settings, sanitizing only the exact old system note", () => {
    const original = createLegacySeed();
    original.suppliers[0].name = "My supplier edit";
    original.suppliers[0].notes = "Call before Friday delivery.";
    original.suppliers[1].notes = LEGACY_SUPPLIER_NOTE;
    original.users[0].name = "Custom Owner";
    original.settings.name = "Brother Telecom Main Branch";
    original.settings.logo = `data:image/png;base64,${"A".repeat(350000)}`;
    original.settings.paymentMethods = ["Cash"];
    original.settings.aging = [15, 45, 75];
    original.settings.invoiceSequence = 1001; // Intentionally points to an existing invoice.
    const snapshot = structuredClone(original);
    const state = enrichSeed(original);
    expect(original).toEqual(snapshot);
    expect(state.devices.slice(0, original.devices.length)).toEqual(
      original.devices,
    );
    expect(state.sales.slice(0, original.sales.length)).toEqual(original.sales);
    expect(state.purchases.slice(0, original.purchases.length)).toEqual(
      original.purchases,
    );
    expect(state.users).toEqual(original.users);
    expect(state.suppliers[0]).toEqual(original.suppliers[0]);
    expect(state.suppliers[1].notes).not.toMatch(/fictional|demo/i);
    expect({
      ...state.settings,
      invoiceSequence: original.settings.invoiceSequence,
    }).toEqual(original.settings);
    expect(new Set(state.sales.map((sale) => sale.id)).size).toBe(
      state.sales.length,
    );
    expect(state.settings.invoiceSequence).toBeGreaterThan(1100);
    expect(enrichSeed(state)).toBe(state);
    expect(JSON.stringify(state).length).toBeLessThan(1_500_000);
  });

  it("does not reactivate archived products or replace conflicting IDs and IMEIs", () => {
    const original = createLegacySeed();
    original.brands[0].active = false;
    original.suppliers[4].id = "SUP-WS2-00001";
    for (const collection of [
      original.devices,
      original.purchases,
      original.payments,
      original.ledger,
    ]) {
      for (const record of collection)
        if ("supplierId" in record && record.supplierId === "supplier-5")
          record.supplierId = original.suppliers[4].id;
    }
    const state = enrichSeed(original);
    expect(state.brands[0]).toEqual(original.brands[0]);
    expect(state.suppliers[4]).toEqual(original.suppliers[4]);
    expect(() => validateWorkspace(state)).not.toThrow();
  });

  it("rejects broken links and financial records before saving", () => {
    const state = createLegacySeed();
    state.devices[0].cost++;
    expect(() => enrichSeed(state)).toThrow(/reconcile/);
  });

  it("retains user-posted purchases and sales without replenishing stock they already sold", () => {
    let legacy = createLegacySeed();
    const bought = transact(
      legacy,
      "owner",
      {
        type: "purchase",
        input: {
          supplierId: "supplier-1",
          date: today(),
          bill: "MY-BILL-42",
          notes: "Saved before enrichment",
          discount: 0,
          incidental: 0,
          paid: 6000000,
          method: "Cash",
          reference: "SAVED-SETTLEMENT",
          lines: [
            {
              variantId: "variant-1",
              quantity: 1,
              rate: 10000000,
              devices: [
                {
                  imei1: makeImei(80000),
                  imei2: "",
                  serial: "MY-SERIAL",
                  condition: "New",
                  warranty: "12 months",
                },
              ],
            },
          ],
        },
      },
      "my-purchase",
    );
    legacy = bought.state;
    const device = legacy.devices.find(
      (record) =>
        record.variantId === "variant-1" &&
        record.purchaseId !== bought.reference,
    )!;
    const sold = transact(
      legacy,
      "staff",
      {
        type: "sale",
        input: {
          date: today(),
          customer: "My saved customer",
          phone: "01800000123",
          lines: [{ deviceId: device.id, price: 11000000, discount: 0 }],
          received: 11000000,
          tendered: 11000000,
          method: "Cash",
          reference: "",
        },
      },
      "my-sale",
    );
    const state = enrichSeed(sold.state);
    expect(
      state.purchases.find((record) => record.id === bought.reference),
    ).toEqual(bought.state.purchases.at(-1));
    expect(state.sales.find((record) => record.id === sold.reference)).toEqual(
      sold.state.sales.at(-1),
    );
    expect(
      state.devices.find((record) => record.id === device.id)?.status,
    ).toBe("Sold");
    expect(state.devices).toHaveLength(251);
    expect(state.sales).toHaveLength(101);
    expect(() => validateWorkspace(state)).not.toThrow();
  });
});

describe("clean browser workspace", () => {
  it("starts empty with generic access and configuration, then remains unchanged on refresh", () => {
    const storage = memory();
    const first = loadWorkspace(storage);
    expect(first.storageError).toBe("");
    for (const key of [
      "suppliers",
      "customers",
      "brands",
      "models",
      "variants",
      "devices",
      "purchases",
      "sales",
      "payments",
      "ledger",
      "customerLedger",
      "events",
      "returns",
      "adjustments",
      "audit",
      "processed",
    ] as const)
      expect(first.data[key]).toEqual([]);
    expect(first.data.users.map((u) => u.name)).toEqual([
      "Owner",
      "Sales Staff",
    ]);
    expect(first.data.settings).toMatchObject({
      name: "Brother Telecom",
      address: "",
      phone: "",
      invoiceSequence: 1001,
    });
    expect(() => validateWorkspace(first.data)).not.toThrow();
    const saved = storage.getItem();
    expect(loadWorkspace(storage).data).toEqual(first.data);
    expect(storage.getItem()).toBe(saved);
  });

  it("never reads or changes the previous workspace key", () => {
    const original = JSON.stringify({ data: createSeed(), userId: "owner" });
    const records = new Map([["brother-telecom-demo-v1", original]]);
    const reads: string[] = [];
    const loaded = loadWorkspace({
      getItem: (key) => {
        reads.push(key);
        return records.get(key) ?? null;
      },
      setItem: (key, value) => {
        records.set(key, value);
      },
    });
    expect(WORKSPACE_STORAGE).toBe("brother-telecom-workspace-v1");
    expect(loaded.data.devices).toEqual([]);
    expect(reads).not.toContain("brother-telecom-demo-v1");
    expect(records.get("brother-telecom-demo-v1")).toBe(original);
  });

  it("retains real records and selected account through schema migration without adding activity", () => {
    const original = createLegacySeed();
    original.settings.name = "Custom shop name";
    original.devices[0].notes = "Shelf B-04; packaging checked.";
    const storage = memory(JSON.stringify({ data: original, userId: "staff" }));
    const first = loadWorkspace(storage);
    expect(first.userId).toBe("staff");
    expect(first.data.settings).toEqual(original.settings);
    expect(first.data.devices).toEqual(original.devices);
    expect(first.data.purchases).toEqual(original.purchases);
    expect(
      first.data.sales.map((sale) => ({ ...sale, customerId: undefined })),
    ).toEqual(
      original.sales.map((sale) => ({ ...sale, customerId: undefined })),
    );
    expect(first.data.seedRevision).toBeUndefined();
    expect(loadWorkspace(storage).data).toEqual(first.data);
  });

  it("retains original saved bytes when a schema write fails", () => {
    const original = createLegacySeed();
    const raw = JSON.stringify({ data: original, userId: "owner" });
    const loaded = loadWorkspace({
      getItem: () => raw,
      setItem: () => {
        throw new Error("Quota exceeded");
      },
    });
    expect(loaded.data.devices).toEqual(original.devices);
    expect(loaded.data.seedRevision).toBeUndefined();
    expect(loaded.storageError).toMatch(/unchanged/);
  });

  it("preserves a newer cross-tab snapshot while opening", () => {
    const original = createEmptyWorkspace();
    const newer = structuredClone(original);
    newer.settings.name = "Newer edit";
    let reads = 0;
    let raw = JSON.stringify({ data: original, userId: "owner" });
    const storage = {
      getItem: () => {
        if (++reads === 2)
          raw = JSON.stringify({ data: newer, userId: "staff" });
        return raw;
      },
      setItem: (_key: string, next: string) => {
        raw = next;
      },
    };
    const loaded = loadWorkspace(storage);
    expect(loaded.data.settings.name).toBe("Newer edit");
    expect(loaded.userId).toBe("staff");
    expect(JSON.parse(raw).data).toEqual(newer);
  });

  it("leaves corrupt or unreadable storage untouched and shows a safe empty workspace", () => {
    for (const raw of ["not-json", JSON.stringify({ data: { version: 1 } })]) {
      let writes = 0;
      const result = loadWorkspace({
        getItem: () => raw,
        setItem: () => {
          writes++;
        },
      });
      expect(result.data.devices).toEqual([]);
      expect(result.storageError).toMatch(/could not be read/);
      expect(writes).toBe(0);
    }
    const result = loadWorkspace({
      getItem: () => {
        throw new Error("Denied");
      },
      setItem: () => {
        throw new Error("Unexpected write");
      },
    });
    expect(result.data.devices).toEqual([]);
    expect(result.storageError).toMatch(/could not be read/);
  });

  it("reports failed first-use persistence without pretending any data was saved", () => {
    const result = loadWorkspace({
      getItem: () => null,
      setItem: () => {
        throw new Error("Full");
      },
    });
    expect(result.data.devices).toEqual([]);
    expect(result.storageError).not.toBe("");
  });

  it("reset clears all linked business records and retains customized accounts and numbering", () => {
    const original = createSeed();
    original.settings.name = "Custom shop";
    original.users[0].name = "Custom Owner";
    const before = structuredClone(original);
    const cleared = clearWorkspace(original);
    expect(cleared.settings).toEqual(original.settings);
    expect(cleared.users).toEqual(original.users);
    expect(cleared.customers).toEqual([]);
    expect(cleared.devices).toEqual([]);
    expect(cleared.audit).toEqual([]);
    expect(cleared.processed).toEqual([]);
    expect(original).toEqual(before);
    expect(() => validateWorkspace(cleared)).not.toThrow();
  });
});
