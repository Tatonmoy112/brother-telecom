import { describe, it, expect } from "vitest";
import { createSeed } from "./fixtures/seed";
import { invoiceDocument } from "../src/lib/invoice-document";
import { invoicePayments, saleSettlement } from "../src/domain/customers";

describe("shared customer invoice document", () => {
  it("uses snapshots and shared settlement values without exposing acquisition information", () => {
    const state = createSeed();
    for (const sale of state.sales) {
      const document = invoiceDocument(
        sale,
        saleSettlement(state, sale),
        invoicePayments(state, sale),
      );
      expect(document.business.name).toBe(sale.invoice.name);
      expect(document.customer.name).toBe(sale.customer || "Walk-in customer");
      expect(
        document.totals.find((row) => row.label === "Current outstanding")
          ?.value,
      ).toBe(saleSettlement(state, sale).due);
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
  });
});
