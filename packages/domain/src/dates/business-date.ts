import { DomainError } from "../errors.js";

/**
 * A shop-local calendar date, `YYYY-MM-DD` (ADR-0008). It has no time and no time zone.
 *
 * Nothing here reads the clock: "today" is always passed in by the caller. The arithmetic counts
 * days on the calendar directly, so it cannot be shifted by a time zone or daylight saving.
 */
export type BusinessDate = string;

type CalendarDay = { readonly year: number; readonly month: number; readonly day: number };

const DATE_TEXT = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

const isLeapYear = (year: number): boolean =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

const daysInMonth = (year: number, month: number): number =>
  month === 2 && isLeapYear(year) ? 29 : (DAYS_IN_MONTH[month - 1] ?? 0);

const parse = (date: string): CalendarDay | null => {
  const match = DATE_TEXT.exec(date);
  if (match === null) {
    return null;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const isRealDay = month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
  return isRealDay ? { year, month, day } : null;
};

const mustParse = (date: string): CalendarDay => {
  const parsed = parse(date);
  if (parsed === null) {
    throw new DomainError("DATE_INVALID");
  }
  return parsed;
};

// Days since 1970-01-01 and back, by Howard Hinnant's civil-calendar algorithm. Years start in March
// inside it, which puts the leap day at the end of the year and removes every special case.
const toDayNumber = ({ year, month, day }: CalendarDay): number => {
  const shiftedYear = month <= 2 ? year - 1 : year;
  const era = Math.floor(shiftedYear / 400);
  const yearOfEra = shiftedYear - era * 400;
  const dayOfYear = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146_097 + dayOfEra - 719_468;
};

const fromDayNumber = (dayNumber: number): CalendarDay => {
  const shifted = dayNumber + 719_468;
  const era = Math.floor(shifted / 146_097);
  const dayOfEra = shifted - era * 146_097;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1_460) +
      Math.floor(dayOfEra / 36_524) -
      Math.floor(dayOfEra / 146_096)) /
      365,
  );
  const dayOfYear =
    dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const shiftedMonth = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * shiftedMonth + 2) / 5) + 1;
  const month = shiftedMonth < 10 ? shiftedMonth + 3 : shiftedMonth - 9;
  return { year: yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day };
};

const format = ({ year, month, day }: CalendarDay): BusinessDate =>
  [
    String(year).padStart(4, "0"),
    String(month).padStart(2, "0"),
    String(day).padStart(2, "0"),
  ].join("-");

/** True for `YYYY-MM-DD` naming a day that exists. */
export const isBusinessDate = (date: string): boolean => parse(date) !== null;

/** -1 when `left` is earlier, 0 when equal, 1 when later. */
export const compareDates = (left: BusinessDate, right: BusinessDate): -1 | 0 | 1 => {
  const difference = toDayNumber(mustParse(left)) - toDayNumber(mustParse(right));
  if (difference < 0) {
    return -1;
  }
  return difference > 0 ? 1 : 0;
};

/** The date `days` after `date`; a negative number goes back. */
export const addDays = (date: BusinessDate, days: number): BusinessDate => {
  if (!Number.isInteger(days)) {
    throw new DomainError("DATE_INVALID");
  }
  return format(fromDayNumber(toDayNumber(mustParse(date)) + days));
};

/** Whole days from `from` to `to`: positive when `to` is later. */
export const daysBetween = (from: BusinessDate, to: BusinessDate): number =>
  toDayNumber(mustParse(to)) - toDayNumber(mustParse(from));

/** The latest of the given dates. */
export const latestDate = (dates: readonly BusinessDate[]): BusinessDate => {
  const [first, ...rest] = dates;
  if (first === undefined) {
    throw new DomainError("DATE_INVALID");
  }
  return rest.reduce(
    (latest, date) => (compareDates(date, latest) === 1 ? date : latest),
    format(mustParse(first)),
  );
};
