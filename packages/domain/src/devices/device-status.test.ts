import { describe, expect, it } from "vitest";

import {
  DEVICE_STATUSES,
  DEVICE_TRIGGERS,
  type DeviceStatus,
  type DeviceTrigger,
  eventTypeFor,
  nextDeviceStatus,
} from "./device-status.js";

/** Every move the life cycle allows (SRS §4, §7.4, §8.1). Anything not listed here must be refused. */
const ALLOWED: readonly (readonly [DeviceStatus, DeviceTrigger, DeviceStatus])[] = [
  ["in_stock", "sale", "sold"],
  ["sold", "sale_cancelled", "in_stock"],
  ["sold", "customer_return", "quarantined"],
  ["sold", "customer_return_restock", "in_stock"],
  ["in_stock", "quarantine", "quarantined"],
  ["quarantined", "release", "in_stock"],
  ["in_stock", "write_off", "written_off"],
  ["quarantined", "write_off", "written_off"],
  ["written_off", "recover", "quarantined"],
  ["in_stock", "supplier_return", "returned_to_supplier"],
  ["quarantined", "supplier_return", "returned_to_supplier"],
  ["quarantined", "return_voided", "sold"],
  ["in_stock", "return_voided", "sold"],
  ["in_stock", "purchase_voided", "voided"],
  ["in_stock", "opening_stock_voided", "voided"],
  ["returned_to_supplier", "supplier_return_voided_to_stock", "in_stock"],
  ["returned_to_supplier", "supplier_return_voided_to_quarantine", "quarantined"],
];

describe("nextDeviceStatus (SRS §4)", () => {
  it.each(ALLOWED)("%s + %s → %s", (from, trigger, to) => {
    expect(nextDeviceStatus(from, trigger)).toBe(to);
  });

  it("refuses every other pair of status and trigger", () => {
    const allowed = new Set(ALLOWED.map(([from, trigger]) => `${from}|${trigger}`));
    let refused = 0;

    for (const from of DEVICE_STATUSES) {
      for (const trigger of DEVICE_TRIGGERS) {
        if (allowed.has(`${from}|${trigger}`)) {
          continue;
        }
        expect(() => nextDeviceStatus(from, trigger), `${from} + ${trigger}`).toThrow(
          expect.objectContaining({ code: "INVALID_DEVICE_STATE" }),
        );
        refused++;
      }
    }

    expect(refused).toBe(DEVICE_STATUSES.length * DEVICE_TRIGGERS.length - ALLOWED.length);
  });

  it("lets nothing leave the final status Voided", () => {
    for (const trigger of DEVICE_TRIGGERS) {
      expect(() => nextDeviceStatus("voided", trigger)).toThrow();
    }
  });

  it("lets a phone be sold again after it was returned and released", () => {
    let status: DeviceStatus = "in_stock";
    for (const trigger of ["sale", "customer_return", "release", "sale"] as const) {
      status = nextDeviceStatus(status, trigger);
    }
    expect(status).toBe("sold");
  });
});

describe("eventTypeFor", () => {
  it.each([
    ["sale", "sold"],
    ["customer_return", "customer_return"],
    ["customer_return_restock", "customer_return"],
    ["write_off", "written_off"],
    ["supplier_return_voided_to_stock", "supplier_return_voided"],
    ["supplier_return_voided_to_quarantine", "supplier_return_voided"],
  ] as const)("records %s as a %s event", (trigger, type) => {
    expect(eventTypeFor(trigger)).toBe(type);
  });

  it("has an event type for every trigger", () => {
    for (const trigger of DEVICE_TRIGGERS) {
      expect(eventTypeFor(trigger)).toMatch(/^[a-z_]+$/);
    }
  });
});
