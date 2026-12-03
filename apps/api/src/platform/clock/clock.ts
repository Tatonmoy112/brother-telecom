import type { BusinessDate } from "@bt/domain";

// The only place allowed to read the system clock (docs/16-engineering-standards.md §6).
// Everything else receives a `Clock`, so a test can set the time and a command can read "today"
// once and use the same date in every step (docs/08-lld.md §1.2).

export type Clock = {
  /** The current instant. */
  readonly now: () => Date;
  /** The shop's calendar date at this instant (SRS FR-GEN-003). */
  readonly today: () => BusinessDate;
};

/** The shop's time zone. Fixed: the business has one shop (docs/06-database-design.md §4.3). */
export const SHOP_TIME_ZONE = "Asia/Dhaka";

// The zone is named here, so the answer does not depend on the server's own `TZ` setting.
const shopCalendar = new Intl.DateTimeFormat("en-US", {
  timeZone: SHOP_TIME_ZONE,
  calendar: "gregory",
  numberingSystem: "latn",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

/**
 * The shop's calendar date at an instant, as `YYYY-MM-DD`.
 * Also used to tell on which business day a stored timestamp fell, for example `created_at`.
 */
export const businessDateOf = (instant: Date): BusinessDate => {
  // `formatToParts` throws a RangeError for an invalid date, which is what a caller should see.
  const parts = shopCalendar.formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes, width: number): string =>
    (parts.find((each) => each.type === type)?.value ?? "").padStart(width, "0");

  return `${part("year", 4)}-${part("month", 2)}-${part("day", 2)}`;
};

// A fixed, sortable form: the Swedish locale writes a date and a time as `YYYY-MM-DD HH:MM:SS`.
const shopDateTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: SHOP_TIME_ZONE,
  calendar: "gregory",
  numberingSystem: "latn",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/**
 * The shop's date and time at an instant, as `YYYY-MM-DD HH:MM:SS`: how an export shows when
 * something happened (docs/09-security.md §7: stored in UTC, displayed in Asia/Dhaka).
 */
export const shopDateTimeOf = (instant: Date): string => {
  const parts = shopDateTime.formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((each) => each.type === type)?.value ?? "";

  return `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}:${part("second")}`;
};

export const systemClock: Clock = {
  now: () => new Date(),
  today: () => businessDateOf(new Date()),
};
