import { addDays } from "@bt/domain";
import type { BusinessDate } from "@bt/domain";

import { businessDateOf } from "./clock.js";

// Arithmetic on instants, for schedules and retention periods. It lives beside the clock because
// this is the one folder that may construct dates; none of these functions reads the current time.

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/**
 * Asia/Dhaka is six hours ahead of UTC all year; Bangladesh has no daylight saving time. The test
 * of this file checks the constant against the time-zone database that `businessDateOf` uses.
 */
const SHOP_UTC_OFFSET = "+06:00";

const TIME_OF_DAY = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;

/** The instant `amountMs` before the given one. */
export const subtractMs = (instant: Date, amountMs: number): Date =>
  new Date(instant.getTime() - amountMs);

/** The instant a number of milliseconds after the start of Unix time. */
export const instantOf = (epochMs: number): Date => new Date(epochMs);

/** The instant `amountMs` after the given one. */
export const addMs = (instant: Date, amountMs: number): Date =>
  new Date(instant.getTime() + amountMs);

/** The instant `days` whole days (24 hours each) before the given one. */
export const subtractDays = (instant: Date, days: number): Date =>
  subtractMs(instant, days * DAY_MS);

/** The start of the hour the instant lies in. Whole hours are the same in the shop and in UTC. */
export const startOfHour = (instant: Date): Date =>
  new Date(Math.floor(instant.getTime() / HOUR_MS) * HOUR_MS);

/** The instant at which a day of the shop begins: midnight on the shop's clocks. */
export const startOfShopDay = (date: BusinessDate): Date =>
  new Date(`${date}T00:00:00.000${SHOP_UTC_OFFSET}`);

/**
 * The most recent instant, at or before `instant`, at which the shop's clocks showed `time`
 * (`HH:MM`). For example the last time it was 04:00 in the shop.
 */
export const latestShopTime = (time: string, instant: Date): Date => {
  if (!TIME_OF_DAY.test(time)) {
    throw new RangeError("A time of day is written HH:MM, from 00:00 to 23:59.");
  }
  const today = businessDateOf(instant);
  const candidate = new Date(`${today}T${time}:00.000${SHOP_UTC_OFFSET}`);
  return candidate.getTime() <= instant.getTime()
    ? candidate
    : new Date(`${addDays(today, -1)}T${time}:00.000${SHOP_UTC_OFFSET}`);
};
