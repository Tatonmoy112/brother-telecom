import { afterEach, describe, expect, it } from "vitest";

import { fixedClock } from "../clock/fixed-clock.js";

import { intervalMs, isDue, latestDueAt } from "./schedule.js";
import type { Schedule } from "./schedule.js";

// When a job should run (docs/11-deployment-operations.md §8). The shop's day is Asia/Dhaka, six
// hours ahead of UTC: 04:00 in the shop is 22:00 UTC the evening before.

const at = (iso: string): Date => fixedClock(iso).now();
const HOURLY: Schedule = { kind: "hourly" };
const DAILY_4AM: Schedule = { kind: "daily", at: "04:00" };

const due = (schedule: Schedule, now: string): string =>
  latestDueAt(schedule, at(now)).toISOString();

describe("latestDueAt", () => {
  it("is the start of the hour for an hourly job", () => {
    expect(due(HOURLY, "2026-12-02T10:25:13.123Z")).toBe("2026-12-02T10:00:00.000Z");
    expect(due(HOURLY, "2026-12-02T10:00:00.000Z")).toBe("2026-12-02T10:00:00.000Z");
    expect(due(HOURLY, "2026-12-02T09:59:59.999Z")).toBe("2026-12-02T09:00:00.000Z");
  });

  it("is today's time in the shop once that time has come", () => {
    // 09:00 in Dhaka on 2 December.
    expect(due(DAILY_4AM, "2026-12-02T03:00:00.000Z")).toBe("2026-12-01T22:00:00.000Z");
  });

  it("is yesterday's time one minute before", () => {
    // 03:59 in Dhaka on 2 December.
    expect(due(DAILY_4AM, "2026-12-01T21:59:00.000Z")).toBe("2026-11-30T22:00:00.000Z");
  });

  it("is the scheduled instant itself, exactly on time", () => {
    expect(due(DAILY_4AM, "2026-12-01T22:00:00.000Z")).toBe("2026-12-01T22:00:00.000Z");
    expect(due(DAILY_4AM, "2026-12-01T21:59:59.999Z")).toBe("2026-11-30T22:00:00.000Z");
  });

  it("handles a job at midnight and one late in the evening in the shop", () => {
    expect(due({ kind: "daily", at: "00:00" }, "2026-12-01T18:00:00.000Z")).toBe(
      "2026-12-01T18:00:00.000Z",
    );
    expect(due({ kind: "daily", at: "23:30" }, "2026-12-01T18:00:00.000Z")).toBe(
      "2026-12-01T17:30:00.000Z",
    );
  });

  it("crosses the year end and a leap day", () => {
    expect(due(DAILY_4AM, "2026-12-31T21:00:00.000Z")).toBe("2026-12-30T22:00:00.000Z");
    expect(due(DAILY_4AM, "2026-12-31T23:00:00.000Z")).toBe("2026-12-31T22:00:00.000Z");
    expect(due(DAILY_4AM, "2028-02-29T10:00:00.000Z")).toBe("2028-02-28T22:00:00.000Z");
    expect(due(DAILY_4AM, "2028-03-01T10:00:00.000Z")).toBe("2028-02-29T22:00:00.000Z");
  });

  describe("whatever time zone the server runs in", () => {
    const original = process.env["TZ"];
    afterEach(() => {
      if (original === undefined) {
        delete process.env["TZ"];
      } else {
        process.env["TZ"] = original;
      }
    });

    it.each(["UTC", "Asia/Dhaka", "America/New_York"])("answers the same with TZ=%s", (zone) => {
      process.env["TZ"] = zone;

      expect(due(DAILY_4AM, "2026-12-02T03:00:00.000Z")).toBe("2026-12-01T22:00:00.000Z");
      expect(due(HOURLY, "2026-12-02T10:25:00.000Z")).toBe("2026-12-02T10:00:00.000Z");
    });
  });

  it.each(["4:00", "24:00", "04:60", "0400", "04:00:00", "", "aa:bb", "-1:00"])(
    "refuses the time %j",
    (time) => {
      expect(() =>
        latestDueAt({ kind: "daily", at: time }, at("2026-12-02T03:00:00.000Z")),
      ).toThrow(RangeError);
    },
  );
});

describe("isDue", () => {
  const now = at("2026-12-02T03:00:00.000Z");

  it("is due when the job has never run", () => {
    expect(isDue(DAILY_4AM, now, undefined)).toBe(true);
  });

  it("is due when the last run started before the latest scheduled time", () => {
    expect(isDue(DAILY_4AM, now, at("2026-12-01T21:59:59.999Z"))).toBe(true);
    expect(isDue(DAILY_4AM, now, at("2026-11-20T22:00:00.000Z"))).toBe(true);
  });

  it("is not due when a run started at or after it, whatever became of that run", () => {
    expect(isDue(DAILY_4AM, now, at("2026-12-01T22:00:00.000Z"))).toBe(false);
    expect(isDue(DAILY_4AM, now, at("2026-12-02T02:59:00.000Z"))).toBe(false);
  });

  it("is due again in the next period", () => {
    const lastRun = at("2026-12-01T22:00:05.000Z");

    expect(isDue(DAILY_4AM, at("2026-12-02T21:59:59.000Z"), lastRun)).toBe(false);
    expect(isDue(DAILY_4AM, at("2026-12-02T22:00:00.000Z"), lastRun)).toBe(true);
    expect(isDue(HOURLY, at("2026-12-01T22:59:59.000Z"), lastRun)).toBe(false);
    expect(isDue(HOURLY, at("2026-12-01T23:00:00.000Z"), lastRun)).toBe(true);
  });

  it("is not confused by a last run that lies in the future (a clock set back)", () => {
    expect(isDue(HOURLY, now, at("2026-12-02T05:00:00.000Z"))).toBe(false);
  });
});

describe("intervalMs", () => {
  it("is an hour or a day", () => {
    expect(intervalMs(HOURLY)).toBe(3_600_000);
    expect(intervalMs(DAILY_4AM)).toBe(86_400_000);
  });
});
