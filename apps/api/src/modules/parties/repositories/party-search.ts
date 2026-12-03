import { normalizeMobile } from "@bt/domain";
import { ilike, or } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { searchPattern } from "../../../platform/db/search-pattern.js";

// The search of the supplier list and of the customer list (SRS FR-SUP-002, FR-CUS-002): both
// look for the text in the name, the mobile and the address, and both find a mobile however it
// was typed.

/** The columns a party is searched by. `suppliers` and `customers` both have them. */
type PartyColumns = {
  readonly name: AnyPgColumn;
  readonly phone: AnyPgColumn;
  readonly address: AnyPgColumn;
};

/** The fewest digits of a typed mobile worth searching for in its stored form. */
const MOBILE_SEARCH_MIN_DIGITS = 3;

/**
 * The search text as part of a stored mobile, when it is one: `+880 1712-34` is searched as
 * `0171234`. `undefined` for text that is not digits once the separators are gone, or too short.
 */
const mobilePatternOf = (text: string | undefined): string | undefined => {
  const digits = normalizeMobile(text ?? "");
  return /^\d+$/.test(digits) && digits.length >= MOBILE_SEARCH_MIN_DIGITS
    ? searchPattern(digits)
    : undefined;
};

/** The parties whose name, mobile or address holds the search text; `undefined` for no search. */
export const matchingParty = (columns: PartyColumns, text: string | undefined): SQL | undefined => {
  const pattern = searchPattern(text);
  if (pattern === undefined) {
    return undefined;
  }
  const asMobile = mobilePatternOf(text);
  return or(
    ilike(columns.name, pattern),
    ilike(columns.phone, pattern),
    ilike(columns.address, pattern),
    asMobile === undefined ? undefined : ilike(columns.phone, asMobile),
  );
};
