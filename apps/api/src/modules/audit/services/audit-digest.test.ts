import { describe, expect, it } from "vitest";

import { DIGEST_MAX_DAYS, digestDaysDue, digestObjectOf } from "./audit-digest.js";

// Which days a run of the audit digest covers (document 06 §4.9; document 08 §9). A digest is of
// one UTC day and is made at least one hour after that day has ended, so that no transaction that
// began in it is still open.

const at = (iso: string): Date => new Date(iso);

describe("digestDaysDue", () => {
  it("covers yesterday at the scheduled time, 01:00 UTC, when the day before is done", () => {
    expect(digestDaysDue(at("2026-03-05T01:00:00.000Z"), "2026-03-03")).toEqual(["2026-03-04"]);
  });

  it("does not yet cover the day that ended less than an hour ago", () => {
    expect(digestDaysDue(at("2026-03-05T00:59:59.999Z"), "2026-03-03")).toEqual([]);
    expect(digestDaysDue(at("2026-03-05T00:00:00.000Z"), "2026-03-02")).toEqual(["2026-03-03"]);
  });

  it("covers it from exactly one hour after it ended, and for the rest of that day", () => {
    expect(digestDaysDue(at("2026-03-05T01:00:00.000Z"), "2026-03-03")).toEqual(["2026-03-04"]);
    expect(digestDaysDue(at("2026-03-05T23:59:59.999Z"), "2026-03-03")).toEqual(["2026-03-04"]);
  });

  it("covers nothing when the last run already covered yesterday", () => {
    expect(digestDaysDue(at("2026-03-05T01:00:00.000Z"), "2026-03-04")).toEqual([]);
    expect(digestDaysDue(at("2026-03-05T15:00:00.000Z"), "2026-03-04")).toEqual([]);
  });

  it("covers every day missed while the worker was down, the oldest first", () => {
    expect(digestDaysDue(at("2026-03-05T01:00:00.000Z"), "2026-03-01")).toEqual([
      "2026-03-02",
      "2026-03-03",
      "2026-03-04",
    ]);
  });

  it("covers the latest 35 days after a longer gap", () => {
    const days = digestDaysDue(at("2026-03-05T01:00:00.000Z"), "2026-01-01");

    expect(DIGEST_MAX_DAYS).toBe(35);
    expect(days).toHaveLength(35);
    expect(days[0]).toBe("2026-01-29");
    expect(days.at(-1)).toBe("2026-03-04");
  });

  it("covers exactly 35 days when exactly 35 were missed", () => {
    const days = digestDaysDue(at("2026-03-05T01:00:00.000Z"), "2026-01-28");

    expect(days).toHaveLength(35);
    expect(days[0]).toBe("2026-01-29");
  });

  it.each([
    ["no earlier run", undefined],
    ["null", null],
    ["text that is no date", "yesterday"],
    ["a day that does not exist", "2026-02-30"],
    ["a number", 20_260_303],
    ["a day in the future", "2026-03-09"],
    ["today, which no run can have covered", "2026-03-05"],
  ])("covers yesterday only when the last run left %s", (_name, lastThrough) => {
    expect(digestDaysDue(at("2026-03-05T01:00:00.000Z"), lastThrough)).toEqual(["2026-03-04"]);
  });

  it("crosses the end of a month, of a year, and a leap day", () => {
    expect(digestDaysDue(at("2026-05-01T01:00:00.000Z"), "2026-04-28")).toEqual([
      "2026-04-29",
      "2026-04-30",
    ]);
    expect(digestDaysDue(at("2027-01-01T01:00:00.000Z"), "2026-12-29")).toEqual([
      "2026-12-30",
      "2026-12-31",
    ]);
    expect(digestDaysDue(at("2028-03-01T01:00:00.000Z"), "2028-02-27")).toEqual([
      "2028-02-28",
      "2028-02-29",
    ]);
  });

  it("counts days in UTC, not in the shop's time: 07:30 in the shop is 01:30 UTC", () => {
    // 2026-03-05T00:30 in the shop is still 4 March, 18:30 UTC: 3 March is the latest day due.
    expect(digestDaysDue(at("2026-03-04T18:30:00.000Z"), "2026-03-01")).toEqual([
      "2026-03-02",
      "2026-03-03",
    ]);
  });
});

describe("digestObjectOf", () => {
  const digest = { day: "2026-03-04", count: 12, sha256: "ab".repeat(32) };

  it("names the object by its day", () => {
    expect(digestObjectOf(digest).key).toBe("audit-digests/2026-03-04.json");
  });

  it("holds the day, the count and the hash, and nothing else", () => {
    const object = digestObjectOf(digest);

    expect(JSON.parse(object.body.toString("utf8"))).toEqual(digest);
    expect(object.mime).toBe("application/json");
  });

  it("is the same bytes every time, so writing a day twice changes nothing", () => {
    const again = digestObjectOf({ sha256: digest.sha256, count: 12, day: "2026-03-04" });

    expect(again.body.equals(digestObjectOf(digest).body)).toBe(true);
    expect(again.body.toString("utf8")).toBe(
      `{"day":"2026-03-04","count":12,"sha256":"${digest.sha256}"}\n`,
    );
  });
});
