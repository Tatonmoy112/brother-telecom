// The text of a CSV export (SRS FR-RPT-003; docs/09-security.md §5; threat T-15). Every export
// of the application writes its cells through these functions, so the rule is in one place.

/** Put first in the file, it tells a spreadsheet that the text is UTF-8, so Bangla shows right. */
export const CSV_BYTE_ORDER_MARK = "﻿";

/** A spreadsheet runs a cell that begins with one of these as a formula or a command. */
const FORMULA_START = /^[=+\-@\t\r]/u;
/** A cell holding one of these must be quoted, or it would end the cell or the line. */
const NEEDS_QUOTES = /[",\r\n]/u;

/**
 * One cell as it is written to the file.
 *
 * A name, a note or a reason is typed by anyone and opened by the Owner in a spreadsheet. A cell
 * that begins like a formula therefore gets an apostrophe in front, which makes the spreadsheet
 * show it as text. Then the usual CSV rule: a cell with a comma, a quote or a line break is put
 * in quotes, and its quotes are doubled.
 */
export const csvCell = (text: string): string => {
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

/** One line of the file: the cells, each escaped, and the line end spreadsheets expect. */
export const csvLine = (cells: readonly string[]): string => `${cells.map(csvCell).join(",")}\r\n`;
