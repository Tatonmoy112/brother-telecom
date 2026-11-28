import { describe, expect, it } from "vitest";
import { createLegacySeed } from "./fixtures/seed";
import {
  attributeValues,
  makeImei,
  purchaseDue,
  supplierBalance,
  today,
  transact,
} from "../src/domain/engine";
import type { InlineProduct, PurchaseEntryInput } from "../src/domain/types";

const product = (): InlineProduct => ({
  brand: { kind: "new", name: "Fairphone" },
  model: { kind: "new", name: "Fairphone 6" },
  storage: "512 GB",
  color: "Forest Green",
  region: "EU",
  ram: "12 GB",
  code: "FP6",
  suggestedPrice: 11000000,
  attributes: "Connectivity: 5G",
});
function input(): PurchaseEntryInput {
  return {
    supplier: {
      kind: "new",
      name: "New Wholesale Partner",
      phone: "01888999001",
      contact: "Fahim",
      address: "Dhaka",
      notes: "Weekly deliveries",
    },
    date: today(),
    bill: "INV-900",
    notes: "",
    discount: 0,
    incidental: 0,
    paid: 20000000,
    method: "Cash",
    reference: "BANK-900",
    lines: [
      {
        product: { kind: "new", details: product() },
        quantity: 2,
        rate: 10000000,
        devices: [90000, 90001].map((n) => ({
          targetPrice: 11000000,
          imei1: makeImei(n),
          imei2: "",
          serial: "",
          condition: "New",
          warranty: "12 months",
        })),
      },
    ],
  };
}

describe("purchase entry with inline records", () => {
  it("creates a complete purchase, catalog, stock, payment and ledger together", () => {
    const before = createLegacySeed();
    const original = structuredClone(before);
    const { state, reference } = transact(
      before,
      "owner",
      { type: "purchaseEntry", input: input() },
      "inline-1",
    );
    expect(before).toEqual(original);
    const purchase = state.purchases.find((record) => record.id === reference)!;
    expect(purchase.total).toBe(20000000);
    expect(purchaseDue(state, reference)).toBe(0);
    expect(supplierBalance(state, purchase.supplierId)).toBe(0);
    expect(state.suppliers.at(-1)).toMatchObject({
      name: "New Wholesale Partner",
      opening: 0,
      active: true,
    });
    expect(state.brands.at(-1)?.name).toBe("Fairphone");
    expect(state.models.at(-1)?.name).toBe("Fairphone 6");
    expect(state.variants.at(-1)).toMatchObject({
      storage: "512 GB",
      region: "EU",
    });
    expect(state.settings).toEqual(before.settings);
    expect(attributeValues(state, "Color")).toContain("Forest Green");
    expect(attributeValues(state, "Region")).toContain("EU");
    expect(
      state.devices.filter((record) => record.purchaseId === reference),
    ).toHaveLength(2);
    expect(state.audit.slice(-5).map((record) => record.action)).toEqual([
      "supplier",
      "brand",
      "model",
      "variant",
      "purchase",
    ]);
    expect(() =>
      transact(
        state,
        "owner",
        { type: "purchaseEntry", input: input() },
        "inline-1",
      ),
    ).toThrow(/already been submitted/);
  });

  it.each(["imei", "payment", "variant"])(
    "rolls back every staged record after invalid %s",
    (failure) => {
      const before = createLegacySeed(),
        original = structuredClone(before),
        draft = input();
      if (failure === "imei") draft.lines[0].devices[0].imei1 = "123";
      if (failure === "payment") draft.paid = 30000000;
      if (failure === "variant" && draft.lines[0].product.kind === "new")
        draft.lines[0].product.details.color = "";
      expect(() =>
        transact(
          before,
          "owner",
          { type: "purchaseEntry", input: draft },
          "failed",
        ),
      ).toThrow();
      expect(before).toEqual(original);
    },
  );

  it("reuses normalized existing records and repeated inline products across multiple lines", () => {
    const before = createLegacySeed(),
      draft = input();
    draft.supplier = {
      kind: "new",
      name: "  dhaka   mobile HOUSE ",
      contact: "",
      phone: "",
      address: "",
      notes: "",
    };
    const existing = before.variants[0],
      model = before.models.find((record) => record.id === existing.modelId)!,
      brand = before.brands.find((record) => record.id === model.brandId)!;
    const details = {
      ...existing,
      brand: { kind: "new" as const, name: ` ${brand.name.toUpperCase()} ` },
      model: { kind: "new" as const, name: ` ${model.name.toUpperCase()} ` },
      storage: ` ${existing.storage.toLowerCase()} `,
    };
    draft.lines[0].product = { kind: "new", details };
    const line = draft.lines[0];
    draft.lines = line.devices.map((device) => ({
      ...line,
      quantity: 1,
      devices: [device],
    }));
    const { state, reference } = transact(
      before,
      "owner",
      { type: "purchaseEntry", input: draft },
      "reuse",
    );
    for (const key of ["suppliers", "brands", "models", "variants"] as const)
      expect(state[key]).toHaveLength(before[key].length);
    expect(
      state.purchases
        .find((record) => record.id === reference)
        ?.lines.map((record) => record.variantId),
    ).toEqual([existing.id, existing.id]);
    expect(state.suppliers[0]).toEqual(before.suppliers[0]);
  });

  it("creates only one copy of the same new product across lines", () => {
    const before = createLegacySeed(),
      draft = input(),
      line = draft.lines[0];
    draft.lines = line.devices.map((device) => ({
      ...line,
      quantity: 1,
      devices: [device],
    }));
    const { state, reference } = transact(
      before,
      "owner",
      { type: "purchaseEntry", input: draft },
      "repeat",
    );
    expect(state.variants).toHaveLength(before.variants.length + 1);
    const purchase = state.purchases.find((record) => record.id === reference)!;
    expect(purchase.lines[0].variantId).toBe(purchase.lines[1].variantId);
  });

  it("rejects duplicate phones, inactive matching records and mismatched brand/model IDs", () => {
    for (const kind of [
      "phone",
      "supplier",
      "brand",
      "model",
      "variant",
      "mismatch",
    ] as const) {
      const before = createLegacySeed(),
        draft = input();
      if (kind === "phone" && draft.supplier.kind === "new")
        draft.supplier.phone = before.suppliers[0].phone;
      if (kind === "supplier" && draft.supplier.kind === "new") {
        before.suppliers[0].active = false;
        draft.supplier.name = before.suppliers[0].name;
      }
      if (draft.lines[0].product.kind === "new") {
        const details = draft.lines[0].product.details,
          variant = before.variants[0],
          model = before.models.find(
            (record) => record.id === variant.modelId,
          )!,
          brand = before.brands.find((record) => record.id === model.brandId)!;
        if (["brand", "model", "variant", "mismatch"].includes(kind))
          details.brand = { kind: "existing", id: brand.id };
        if (kind === "brand") brand.active = false;
        if (kind === "model") {
          model.active = false;
          details.model = { kind: "new", name: model.name };
        }
        if (kind === "variant") {
          variant.active = false;
          Object.assign(details, variant, {
            model: { kind: "existing", id: model.id },
          });
        }
        if (kind === "mismatch")
          details.model = {
            kind: "existing",
            id: before.models.find((record) => record.brandId !== brand.id)!.id,
          };
      }
      const original = structuredClone(before);
      expect(() =>
        transact(
          before,
          "owner",
          { type: "purchaseEntry", input: draft },
          kind,
        ),
      ).toThrow();
      expect(before).toEqual(original);
    }
  });

  it("allows purchase-enabled staff to select existing records but prevents inline creation", () => {
    const before = createLegacySeed(),
      draft = input();
    before.users
      .find((record) => record.id === "staff")!
      .permissions.push("purchase");
    expect(() =>
      transact(
        before,
        "staff",
        { type: "purchaseEntry", input: draft },
        "staff-new",
      ),
    ).toThrow(/Only the owner/);
    draft.supplier = { kind: "existing", id: before.suppliers[0].id };
    draft.lines[0].product = { kind: "existing", id: before.variants[0].id };
    expect(
      transact(
        before,
        "staff",
        { type: "purchaseEntry", input: draft },
        "staff-existing",
      ).state.purchases,
    ).toHaveLength(before.purchases.length + 1);
  });

  it("resolves against records created in a newer snapshot without duplicating them", () => {
    const before = createLegacySeed(),
      draft = input();
    const supplier = {
      ...before.suppliers[0],
      id: "newer-supplier",
      name: "New Wholesale Partner",
      phone: "01888999001",
      opening: 0,
    };
    const newer = transact(
      before,
      "owner",
      { type: "supplier", record: supplier },
      "other-tab",
    ).state;
    const { state, reference } = transact(
      newer,
      "owner",
      { type: "purchaseEntry", input: draft },
      "latest",
    );
    expect(state.suppliers).toHaveLength(newer.suppliers.length);
    expect(
      state.purchases.find((record) => record.id === reference)?.supplierId,
    ).toBe(supplier.id);
  });
});
