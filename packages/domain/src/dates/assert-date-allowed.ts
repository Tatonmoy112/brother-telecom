import { DomainError } from "../errors.js";

import { type BusinessDate, compareDates, isBusinessDate } from "./business-date.js";

export type DateCheck = {
  /** The business date the user chose for the transaction. */
  readonly date: BusinessDate;
  /** Today in the shop's time zone, from the clock module. */
  readonly today: BusinessDate;
  /** Whether this user may choose a date before today (the Owner; FR-GEN-005). */
  readonly canBackdate: boolean;
  /** The date of the device's most recent event, when the transaction is about one device. */
  readonly lastEventOn?: BusinessDate;
};

/**
 * Checks a transaction date (FR-GEN-004 to 006). The rules are tested in this order, so the first
 * broken one is reported: a real date, not in the future, not backdated without the right, and not
 * before the device's latest event.
 */
export const assertDateAllowed = ({ date, today, canBackdate, lastEventOn }: DateCheck): void => {
  if (!isBusinessDate(date) || compareDates(date, today) === 1) {
    throw new DomainError("DATE_INVALID");
  }
  if (!canBackdate && compareDates(date, today) === -1) {
    throw new DomainError("BACKDATE_NOT_ALLOWED");
  }
  if (lastEventOn !== undefined && compareDates(date, lastEventOn) === -1) {
    throw new DomainError("DATE_BEFORE_DEVICE_EVENT");
  }
};
