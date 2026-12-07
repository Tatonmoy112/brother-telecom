import { describe, expect, it } from "vitest";
import {
  saleDeviceDetails,
  salePhoneIssue,
  saleProductFields,
} from "../src/domain/sale-entry";
import { saleStock } from "./fixtures/sale-stock";

describe("sale IMEI selection", () => {
  it("resolves purchased identity without copying prices or modifying inventory", () => {
    const state = saleStock();
    const before = structuredClone(state);
    const device = state.devices[0];
    const details = saleDeviceDetails(state, device.id)!;
    expect(details).toEqual({
      deviceId: device.id,
      brand: state.brands[0].id,
      model: state.models[0].id,
      storage: "256 GB",
      ram: "8 GB",
      color: "Black",
    });
    expect(salePhoneIssue(state, [details], details)).toBeNull();
    expect(state).toEqual(before);
  });

  it("supports inventory without recorded RAM", () => {
    const state = saleStock();
    const details = saleDeviceDetails(state, state.devices.at(-1)!.id)!;
    expect(details.ram).toBe("__none");
    expect(salePhoneIssue(state, [details], details)).toBeNull();
  });

  it.each(saleProductFields)(
    "rejects changed or cleared %s while retaining the device identity",
    (field) => {
      const state = saleStock();
      const details = saleDeviceDetails(state, state.devices[0].id)!;
      for (const value of ["different", ""]) {
        const phone = { ...details, [field]: value };
        expect(salePhoneIssue(state, [phone], phone)).toBe("mismatch");
        expect(phone.deviceId).toBe(details.deviceId);
      }
    },
  );

  it("rejects missing, unknown, and duplicate devices", () => {
    const state = saleStock();
    const details = saleDeviceDetails(state, state.devices[0].id)!;
    expect(salePhoneIssue(state, [details], { ...details, deviceId: "" })).toBe(
      "missing",
    );
    expect(
      salePhoneIssue(state, [details], { ...details, deviceId: "unknown" }),
    ).toBe("unavailable");
    expect(salePhoneIssue(state, [details, { ...details }], details)).toBe(
      "duplicate",
    );
  });

  it.each([
    "Sold",
    "Quarantined",
    "Returned to Supplier",
    "Written Off",
  ] as const)("rejects a device that becomes %s", (status) => {
    const state = saleStock();
    const details = saleDeviceDetails(state, state.devices[0].id)!;
    state.devices[0].status = status;
    expect(salePhoneIssue(state, [details], details)).toBe("unavailable");
  });

  it("cannot resolve missing catalog links", () => {
    const state = saleStock();
    state.variants = [];
    expect(saleDeviceDetails(state, state.devices[0].id)).toBeNull();
  });
});
