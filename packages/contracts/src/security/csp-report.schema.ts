import { z } from "zod";

// What a browser posts when the content security policy blocked something (document 07,
// API-SET-08; docs/09-security.md §4). Browsers send one of two shapes: a list of reports, from
// the `report-to` directive, or a single report, from the older `report-uri`. Both are read into
// the same list of violations.
//
// The sender is not signed in and may be anyone, so the schema takes only the fields that are
// used. The values are not cut or cleaned here: the API does that where it stores them.

const text = z.string().nullish();
const lineNumber = z.number().nullish();

/** A violation as the Reporting API describes it. Fields a browser adds are ignored. */
const reportBodySchema = z.looseObject({
  effectiveDirective: text,
  blockedURL: text,
  documentURL: text,
  sourceFile: text,
  lineNumber,
  disposition: text,
});

/** The same violation under the names of the older format. */
const legacyBodySchema = z.looseObject({
  "effective-directive": text,
  "violated-directive": text,
  "blocked-uri": text,
  "document-uri": text,
  "source-file": text,
  "line-number": lineNumber,
  disposition: text,
});

/** A violation report of a list, read as its body. */
const violationReportSchema = z
  .looseObject({ type: z.literal("csp-violation"), body: reportBodySchema })
  .transform((report) => report.body);

/**
 * A report of any other type, or a violation report whose body cannot be read. A browser batches
 * reports of several types into one list; these are passed over, not refused.
 */
const otherReportSchema = z.looseObject({ type: z.string() }).transform(() => undefined);

const reportListSchema = z.array(z.union([violationReportSchema, otherReportSchema]));

const legacyReportSchema = z.looseObject({ "csp-report": legacyBodySchema });

/** One violation, with the fields under one set of names. A field the report lacks is absent. */
export type CspViolation = {
  readonly directive?: string;
  readonly blocked?: string;
  readonly document?: string;
  readonly source?: string;
  readonly line?: number;
  readonly disposition?: string;
};

type Fields = { readonly [Key in keyof CspViolation]: CspViolation[Key] | null | undefined };

/** Leaves out what is absent or null, so that a violation holds only what the browser said. */
const present = (fields: Fields): CspViolation =>
  Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined && value !== null),
  );

/** The body of `POST /csp-reports`, read into the violations it reports; none is a valid answer. */
export const cspReportRequestSchema = z
  .union([reportListSchema, legacyReportSchema])
  .transform((body): CspViolation[] => {
    if (!Array.isArray(body)) {
      const report = body["csp-report"];
      return [
        present({
          directive: report["effective-directive"] ?? report["violated-directive"],
          blocked: report["blocked-uri"],
          document: report["document-uri"],
          source: report["source-file"],
          line: report["line-number"],
          disposition: report.disposition,
        }),
      ];
    }
    return body
      .filter((report) => report !== undefined)
      .map((report) =>
        present({
          directive: report.effectiveDirective,
          blocked: report.blockedURL,
          document: report.documentURL,
          source: report.sourceFile,
          line: report.lineNumber,
          disposition: report.disposition,
        }),
      );
  });
