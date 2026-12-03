import { describe, expect, it } from "vitest";

import { CSV_BYTE_ORDER_MARK, csvCell, csvLine } from "./csv.js";

// The cells of every CSV export (SRS FR-RPT-003; docs/09-security.md §5; threat T-15). A name or a
// note typed by anyone ends up in a file the Owner opens in a spreadsheet, where a cell that
// begins with `=` would be run as a formula.

describe("csvCell", () => {
  it("leaves plain text as it is", () => {
    expect(csvCell("Samsung Galaxy A15")).toBe("Samsung Galaxy A15");
    expect(csvCell("sale.confirm")).toBe("sale.confirm");
    expect(csvCell("BT-1001")).toBe("BT-1001");
  });

  it("leaves an empty cell empty", () => {
    expect(csvCell("")).toBe("");
  });

  it.each([
    ["=1+1", "'=1+1"],
    ["+8801711000000", "'+8801711000000"],
    ["-5", "'-5"],
    ["@SUM(A1)", "'@SUM(A1)"],
    ["\tcmd", "'\tcmd"],
  ])("puts an apostrophe before a cell that begins %j", (cell, escaped) => {
    expect(csvCell(cell)).toBe(escaped);
  });

  it("puts an apostrophe before a cell that begins with a carriage return, and quotes it", () => {
    expect(csvCell("\r=1")).toBe('"\'\r=1"');
  });

  it.each(["a=b", "1+1", "well-known", "name@example", "a\tb"])(
    "does not touch %j, where the sign is not at the start",
    (cell) => {
      expect(csvCell(cell)).toBe(cell);
    },
  );

  it("quotes a cell that holds a comma", () => {
    expect(csvCell("Dhaka, Bangladesh")).toBe('"Dhaka, Bangladesh"');
  });

  it("quotes a cell that holds a quote, and doubles the quote", () => {
    expect(csvCell('the "blue" one')).toBe('"the ""blue"" one"');
  });

  it("quotes a cell that holds a line break of either kind", () => {
    expect(csvCell("line one\nline two")).toBe('"line one\nline two"');
    expect(csvCell("line one\r\nline two")).toBe('"line one\r\nline two"');
  });

  it("both escapes and quotes a formula that holds quotes and commas", () => {
    expect(csvCell('=HYPERLINK("http://x.example","click")')).toBe(
      '"\'=HYPERLINK(""http://x.example"",""click"")"',
    );
  });

  it("escapes a formula only once, however many signs it begins with", () => {
    expect(csvCell("==1")).toBe("'==1");
    expect(csvCell("-=+@")).toBe("'-=+@");
  });

  it("leaves a cell that already begins with an apostrophe alone", () => {
    expect(csvCell("'=1")).toBe("'=1");
  });

  it("keeps Bangla text unchanged", () => {
    expect(csvCell("ব্রাদার টেলিকম")).toBe("ব্রাদার টেলিকম");
  });

  it("keeps a cell of 10,000 characters whole", () => {
    const long = "x".repeat(10_000);

    expect(csvCell(long)).toBe(long);
  });
});

describe("csvLine", () => {
  it("joins the cells with commas and ends the line with CRLF", () => {
    expect(csvLine(["a", "b", "c"])).toBe("a,b,c\r\n");
  });

  it("escapes each cell", () => {
    expect(csvLine(["=1", "x, y", ""])).toBe('\'=1,"x, y",\r\n');
  });

  it("writes a line of one cell, and a line of none", () => {
    expect(csvLine(["only"])).toBe("only\r\n");
    expect(csvLine([])).toBe("\r\n");
  });
});

describe("CSV_BYTE_ORDER_MARK", () => {
  it("is the one character a spreadsheet reads as the sign of UTF-8", () => {
    expect(CSV_BYTE_ORDER_MARK).toHaveLength(1);
    expect(CSV_BYTE_ORDER_MARK.codePointAt(0)).toBe(0xfeff);
  });
});
