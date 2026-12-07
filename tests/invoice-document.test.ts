import { describe, it, expect } from "vitest";
import { createSeed } from "./fixtures/seed";
import { invoiceDocument } from "../src/lib/invoice-document";
import { invoicePayments, saleSettlement } from "../src/domain/customers";
import { branding } from "../src/lib/branding";
import { transact } from "../src/domain/engine";

describe("shared customer invoice document", () => {
  it("snapshots official artwork for new sales without overwriting saved business details or history", () => {
    const state = createSeed("2026-11-27");
    state.settings.name = "Saved Branch Business";
    state.settings.logo = "data:image/png;base64,old-logo";
    const history = JSON.stringify(state.sales);
    const device = state.devices.find(
      (device) => device.status === "In Stock",
    )!;
    const result = transact(
      state,
      "owner",
      {
        type: "saleEntry",
        newCustomer: {
          name: "Brand Test",
          phone: "01900123456",
          address: "Dhaka",
          email: "",
          notes: "",
        },
        input: {
          date: "2026-11-27",
          customer: "",
          phone: "",
          lines: [{ deviceId: device.id, price: 11000000, discount: 0 }],
          received: 11000000,
          tendered: 11000000,
          method: "Cash",
          reference: "",
          paymentMode: "Full payment",
        },
      },
      "branding-test",
    ).state;
    expect(result.sales.at(-1)!.invoice).toMatchObject({
      name: state.settings.name,
      logo: branding.logo.src,
      address: state.settings.address,
      phone: state.settings.phone,
      warranty: state.settings.warranty,
      terms: state.settings.terms,
    });
    expect(result.settings.logo).toBe(state.settings.logo);
    expect(JSON.stringify(result.sales.slice(0, -1))).toBe(history);
    expect(JSON.stringify(state.sales)).toBe(history);
  });
  it("uses snapshots and shared settlement values without exposing acquisition information", () => {
    const state = createSeed();
    for (const sale of state.sales) {
      sale.invoice.logo = "data:image/png;base64,legacy-upload";
      const before = JSON.stringify(sale);
      const document = invoiceDocument(
        sale,
        saleSettlement(state, sale),
        invoicePayments(state, sale),
      );
      expect(document.business.name).toBe(sale.invoice.name);
      expect(document.business.logo).toBe(branding.logo.src);
      expect(JSON.stringify(sale)).toBe(before);
      expect(document.customer.name).toBe(sale.customer || "Walk-in customer");
      expect(document.totals.find((row) => row.label === "Paid")?.value).toBe(
        sale.received,
      );
      expect(document.items.map((line) => line.imei)).toEqual(
        sale.lines.map((line) => line.imei1),
      );
      const content = JSON.stringify(document);
      expect(content).not.toMatch(
        /"cost"|"supplierId"|"actor"|"notes"|"customerId"/,
      );
      if (sale.method !== "Cash")
        expect(
          document.totals.some((row) => row.label === "Cash tendered"),
        ).toBe(false);
      if (sale.cancellation)
        expect(
          document.settlement.some((line) => line.startsWith("Cancelled:")),
        ).toBe(true);
    }
  }, 15000);
});
