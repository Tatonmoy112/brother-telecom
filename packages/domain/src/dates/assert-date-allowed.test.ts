import { describe, expect, it } from "vitest";

import { assertDateAllowed } from "./assert-date-allowed.js";

const today = "2026-11-30";

describe("assertDateAllowed (FR-GEN-004 to 006)", () => {
  it("allows today for anyone", () => {
    expect(() => {
      assertDateAllowed({ date: today, today, canBackdate: false });
    }).not.toThrow();
  });

  it("allows an earlier date for a user who may backdate", () => {
    expect(() => {
      assertDateAllowed({ date: "2026-11-01", today, canBackdate: true });
    }).not.toThrow();
  });

  it("allows exactly the date of the device's latest event", () => {
    expect(() => {
      assertDateAllowed({
        date: "2026-11-20",
        today,
        canBackdate: true,
        lastEventOn: "2026-11-20",
      });
    }).not.toThrow();
  });

  it("refuses a future date, even for the Owner", () => {
    expect(() => {
      assertDateAllowed({ date: "2026-12-01", today, canBackdate: true });
    }).toThrow(expect.objectContaining({ code: "DATE_INVALID" }));
  });

  it("refuses something that is not a date", () => {
    expect(() => {
      assertDateAllowed({ date: "2026-02-30", today, canBackdate: true });
    }).toThrow(expect.objectContaining({ code: "DATE_INVALID" }));
  });

  it("refuses yesterday for a user who may not backdate", () => {
    expect(() => {
      assertDateAllowed({ date: "2026-11-29", today, canBackdate: false });
    }).toThrow(expect.objectContaining({ code: "BACKDATE_NOT_ALLOWED" }));
  });

  it("refuses a date before the device's latest event", () => {
    expect(() => {
      assertDateAllowed({
        date: "2026-11-19",
        today,
        canBackdate: true,
        lastEventOn: "2026-11-20",
      });
    }).toThrow(expect.objectContaining({ code: "DATE_BEFORE_DEVICE_EVENT" }));
  });

  it("reports the future date first when several rules are broken", () => {
    expect(() => {
      assertDateAllowed({
        date: "2027-01-01",
        today,
        canBackdate: false,
        lastEventOn: "2027-06-01",
      });
    }).toThrow(expect.objectContaining({ code: "DATE_INVALID" }));
  });
});
