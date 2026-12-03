import { describe, expect, it } from "vitest";

import { detailOfViolation } from "./policy-report.js";

// What is kept of a browser's policy-violation report (document 08 §6; document 06,
// TBL-security_events: "never a request body"). Security events hold no customer data, so every
// address loses its query and fragment, and nothing of the page's content is kept.

const FULL = {
  directive: "script-src-elem",
  blocked: "https://evil.example/x.js",
  document: "https://shop.example/sales/new",
  source: "https://shop.example/assets/app.js",
  line: 14,
  disposition: "enforce",
};

describe("detailOfViolation", () => {
  it("keeps the directive, the blocked address, the page's path, the source, the line", () => {
    expect(detailOfViolation(FULL)).toEqual({
      directive: "script-src-elem",
      blocked: "https://evil.example/x.js",
      document: "/sales/new",
      source: "https://shop.example/assets/app.js",
      line: "14",
      disposition: "enforce",
    });
  });

  it("says `unknown` for a report that names no directive, and keeps nothing else it lacks", () => {
    expect(detailOfViolation({})).toEqual({ directive: "unknown" });
  });

  it("removes the query and the fragment of every address", () => {
    const detail = detailOfViolation({
      ...FULL,
      blocked: "https://evil.example/collect?mobile=01711000000#top",
      document: "https://shop.example/customers?search=01711000000#result",
      source: "https://shop.example/assets/app.js?v=01711000000",
    });

    expect(JSON.stringify(detail)).not.toContain("01711000000");
    expect(detail).toMatchObject({
      blocked: "https://evil.example/collect",
      document: "/customers",
      source: "https://shop.example/assets/app.js",
    });
  });

  it("removes a name and password written into an address", () => {
    const detail = detailOfViolation({ ...FULL, blocked: "https://someone:secret@evil.example/a" });

    expect(detail["blocked"]).toBe("https://evil.example/a");
  });

  it.each(["inline", "eval", "wasm-eval", "self", "trusted-types-policy"])(
    "keeps the keyword `%s` a browser sends in place of an address",
    (keyword) => {
      expect(detailOfViolation({ ...FULL, blocked: keyword })["blocked"]).toBe(keyword);
    },
  );

  it.each([
    ["data:text/html;base64,PHNjcmlwdD4=", "data"],
    ["blob:https://shop.example/0b6c", "blob"],
    ["chrome-extension://abcdefgh/content.js", "chrome-extension"],
    ["data", "data"],
  ])("keeps only the scheme of %s", (blocked, kept) => {
    expect(detailOfViolation({ ...FULL, blocked })["blocked"]).toBe(kept);
  });

  it("cuts text that is not an address at its query, and to a fixed length", () => {
    const relative = detailOfViolation({ ...FULL, blocked: "/search?q=01711000000" });
    const long = detailOfViolation({ ...FULL, blocked: `not an address ${"x".repeat(5000)}` });

    expect(relative["blocked"]).toBe("/search");
    expect(long["blocked"]).toHaveLength(200);
  });

  it("keeps the path of a page whose address cannot be read, without its query", () => {
    expect(detailOfViolation({ ...FULL, document: "/sales/new?x=1" })["document"]).toBe(
      "/sales/new",
    );
  });

  it("keeps only the name of the directive", () => {
    const older = detailOfViolation({ directive: "script-src 'self' 'nonce-abc123'" });

    expect(older).toEqual({ directive: "script-src" });
  });

  it("cuts a directive of 5,000 characters to 100", () => {
    expect(detailOfViolation({ directive: "a".repeat(5000) })["directive"]).toHaveLength(100);
  });

  it("cuts a very long address to 200 characters", () => {
    const blocked = `https://evil.example/${"p".repeat(5000)}`;

    expect(detailOfViolation({ ...FULL, blocked })["blocked"]).toHaveLength(200);
  });

  it("removes control characters and line breaks, so a value cannot forge a log line", () => {
    const detail = detailOfViolation({
      directive: "script-src\r\n\u0000-elem",
      blocked: "in\u0007line",
    });

    expect(detail).toEqual({ directive: "script-src-elem", blocked: "inline" });
  });

  it("drops a value that is empty once cleaned", () => {
    expect(detailOfViolation({ directive: " \n ", blocked: "", source: "  " })).toEqual({
      directive: "unknown",
    });
  });

  it.each([0, -3, 1.5, 10_000_001, Number.NaN, Number.POSITIVE_INFINITY])(
    "drops the line number %s",
    (line) => {
      expect(detailOfViolation({ ...FULL, line })).not.toHaveProperty("line");
    },
  );

  it("keeps `report` as a disposition and drops anything else", () => {
    expect(detailOfViolation({ ...FULL, disposition: "report" })["disposition"]).toBe("report");
    expect(detailOfViolation({ ...FULL, disposition: "<script>" })).not.toHaveProperty(
      "disposition",
    );
  });

  it("gives only short text values, whatever it is sent", () => {
    const huge = "z".repeat(8000);
    const detail = detailOfViolation({
      directive: huge,
      blocked: huge,
      document: huge,
      source: huge,
      line: 5,
      disposition: huge,
    });

    for (const value of Object.values(detail)) {
      expect(value.length).toBeLessThanOrEqual(200);
    }
    expect(Object.keys(detail).sort()).toEqual([
      "blocked",
      "directive",
      "document",
      "line",
      "source",
    ]);
  });
});
