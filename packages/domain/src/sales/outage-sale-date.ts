import {
  addDays,
  type BusinessDate,
  compareDates,
  isBusinessDate,
  latestDate,
} from "../dates/business-date.js";
import { DomainError } from "../errors.js";

/** How far back an outage sale may be dated (document 11 §11.4). */
export const OUTAGE_MAX_DAYS_BACK = 7;

export type OutageSale = {
  /** The date written in the paper book. */
  readonly paperDate: BusinessDate;
  readonly today: BusinessDate;
  /** The date of the latest event of each phone on the sale. */
  readonly deviceLastEventOn: readonly BusinessDate[];
};

/**
 * The date an outage sale is recorded with (FR-SAL-028).
 *
 * It is the paper date whenever the rules allow. When they do not, the sale is still accepted and
 * dated with the earliest date that is allowed: not more than seven days back, and not before the
 * latest event of any phone on it. The paper date itself is stored beside it.
 */
export const outageSaleDate = ({
  paperDate,
  today,
  deviceLastEventOn,
}: OutageSale): BusinessDate => {
  if (!isBusinessDate(paperDate) || compareDates(paperDate, today) === 1) {
    throw new DomainError("DATE_INVALID", "outage.paperDate");
  }
  return latestDate([paperDate, addDays(today, -OUTAGE_MAX_DAYS_BACK), ...deviceLastEventOn]);
};
