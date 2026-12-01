import { z } from "zod";

/** Text that is trimmed first and then measured (FR-GEN-008), so "   " is empty, not three characters. */
export const trimmedText = (min: number, max: number): z.ZodString =>
  z.string().trim().min(min).max(max);

/** The reason required by returns, voids, stock actions and corrections: 1 to 300 characters. */
export const reasonSchema = trimmedText(1, 300);

/**
 * Search text of a list (FR-GEN-018): at most 100 characters. `%` and `_` are ordinary characters
 * here; the repository escapes them before they reach a `LIKE`.
 */
export const searchTextSchema = trimmedText(0, 100);
