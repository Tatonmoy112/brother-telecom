import { makeImei, today, transact } from "../../src/domain/engine";
import { createEmptyWorkspace } from "../../src/domain/workspace";
import type { PurchaseEntryInput } from "../../src/domain/types";

/** Small, valid inventory with shared variants, a color alternative, and missing RAM. */
export function saleStock() {
  const products = [
    {
      brand: "Test Brand",
      model: "Test Phone",
      storage: "256 GB",
      ram: "8 GB",
      color: "Black",
      count: 2,
    },
    {
      brand: "Test Brand",
      model: "Test Phone",
      storage: "256 GB",
      ram: "8 GB",
      color: "Blue",
      count: 1,
    },
    {
      brand: "Other Brand",
      model: "Other Phone",
      storage: "128 GB",
      ram: "4 GB",
      color: "White",
      count: 1,
    },
  ];
  let number = 98100;
  const input: PurchaseEntryInput = {
    supplier: {
      kind: "new",
      name: "Stock Supplier",
      phone: "01711223344",
      address: "Dhaka",
      contact: "",
      notes: "",
    },
    date: today(),
    bill: "IMEI-STOCK",
    notes: "",
    discount: 0,
    incidental: 0,
    paid: 4000000,
    method: "Cash",
    reference: "",
    lines: products.map(({ brand, model, storage, ram, color, count }) => ({
      product: {
        kind: "new",
        details: {
          brand: { kind: "new", name: brand },
          model: { kind: "new", name: model },
          storage,
          ram,
          color,
          region: "",
          code: "",
          attributes: "",
          suggestedPrice: 2000000,
        },
      },
      quantity: count,
      rate: 1000000,
      devices: Array.from({ length: count }, () => ({
        imei1: makeImei(number++),
        imei2: "",
        serial: "",
        condition: "New",
        warranty: "",
        targetPrice: 1800000,
      })),
    })),
  };
  const state = transact(
    createEmptyWorkspace(),
    "owner",
    { type: "purchaseEntry", input },
    "imei-stock",
  ).state;
  // Older inventory can omit RAM even though new purchase entry now requires it.
  state.variants.at(-1)!.ram = "";
  return state;
}
