import { describe, expect, it } from "vitest";

import { cspReportRequestSchema } from "./csp-report.schema.js";

// The two shapes a browser sends (document 07, API-SET-08): a list of reports from `report-to`,
// and a single report from the older `report-uri`.

const MODERN = {
  type: "csp-violation",
  age: 12,
  url: "https://shop.example/sales/new",
  user_agent: "Mozilla/5.0",
  body: {
    documentURL: "https://shop.example/sales/new?step=2",
    referrer: "https://shop.example/",
    blockedURL: "https://evil.example/x.js?token=1",
    effectiveDirective: "script-src-elem",
    originalPolicy: "default-src 'self'; script-src 'self' 'nonce-abc'",
    sourceFile: "https://shop.example/assets/app.js",
    sample: "alert(1)",
    disposition: "enforce",
    statusCode: 200,
    lineNumber: 14,
    columnNumber: 3,
  },
};

const LEGACY = {
  "csp-report": {
    "document-uri": "https://shop.example/sales/new?step=2",
    referrer: "",
    "blocked-uri": "https://evil.example/x.js?token=1",
    "violated-directive": "script-src-elem",
    "effective-directive": "script-src-elem",
    "original-policy": "default-src 'self'",
    "source-file": "https://shop.example/assets/app.js",
    "script-sample": "alert(1)",
    disposition: "enforce",
    "status-code": 200,
    "line-number": 14,
  },
};

const VIOLATION = {
  directive: "script-src-elem",
  blocked: "https://evil.example/x.js?token=1",
  document: "https://shop.example/sales/new?step=2",
  source: "https://shop.example/assets/app.js",
  line: 14,
  disposition: "enforce",
};

describe("cspReportRequestSchema (API-SET-08)", () => {
  it("reads a list of reports as `report-to` sends it", () => {
    expect(cspReportRequestSchema.parse([MODERN])).toEqual([VIOLATION]);
  });

  it("reads a single report as the older `report-uri` sends it, to the same result", () => {
    expect(cspReportRequestSchema.parse(LEGACY)).toEqual([VIOLATION]);
  });

  it("takes only the fields that are used: the sample, the referrer and the policy are dropped", () => {
    const text = JSON.stringify(cspReportRequestSchema.parse([MODERN]));

    expect(text).not.toContain("alert(1)");
    expect(text).not.toContain("nonce-abc");
    expect(text).not.toContain("referrer");
  });

  it("keeps every violation of a list, in order", () => {
    const second = { ...MODERN, body: { ...MODERN.body, effectiveDirective: "img-src" } };

    const parsed = cspReportRequestSchema.parse([MODERN, second]);

    expect(parsed.map((violation) => violation.directive)).toEqual(["script-src-elem", "img-src"]);
  });

  it("skips reports of other types, which a browser sends in the same list", () => {
    const deprecation = { type: "deprecation", body: { id: "websql", message: "old" } };

    expect(cspReportRequestSchema.parse([deprecation, MODERN, deprecation])).toEqual([VIOLATION]);
    expect(cspReportRequestSchema.parse([deprecation])).toEqual([]);
  });

  it("accepts an empty list", () => {
    expect(cspReportRequestSchema.parse([])).toEqual([]);
  });

  it("skips a violation report without a body, or with a body that is not a report", () => {
    expect(cspReportRequestSchema.parse([{ type: "csp-violation" }])).toEqual([]);
    expect(cspReportRequestSchema.parse([{ type: "csp-violation", body: "text" }])).toEqual([]);
    expect(
      cspReportRequestSchema.parse([{ type: "csp-violation", body: { lineNumber: "x" } }]),
    ).toEqual([]);
  });

  it("accepts a report whose fields are absent or null, as browsers send them", () => {
    const bare = { type: "csp-violation", body: { sourceFile: null, lineNumber: null } };

    expect(cspReportRequestSchema.parse([bare])).toEqual([{}]);
    expect(cspReportRequestSchema.parse({ "csp-report": {} })).toEqual([{}]);
  });

  it("uses the violated directive of an older report when the effective one is absent", () => {
    const report = { "csp-report": { "violated-directive": "img-src 'self'" } };

    expect(cspReportRequestSchema.parse(report)).toEqual([{ directive: "img-src 'self'" }]);
  });

  it("accepts very long values; they are cut where they are stored", () => {
    const long = "a".repeat(5000);
    const report = { ...MODERN, body: { effectiveDirective: long } };

    expect(cspReportRequestSchema.parse([report])).toEqual([{ directive: long }]);
  });

  it.each([
    ["a string", "report"],
    ["a number", 7],
    ["null", null],
    ["nothing", undefined],
    ["an empty object", {}],
    ["an object of another shape", { report: MODERN }],
    ["a list of strings", ["csp-violation"]],
    ["a list holding null", [null]],
    ["a report without a type", [{ body: MODERN.body }]],
    ["an older report that is not an object", { "csp-report": "x" }],
    ["an older report with a field of the wrong kind", { "csp-report": { "line-number": "14" } }],
  ])("refuses %s", (_name, body) => {
    expect(cspReportRequestSchema.safeParse(body).success).toBe(false);
  });
});
