import type { CspViolation } from "@bt/contracts";

// What is kept of a browser's policy-violation report (docs/08-lld.md §6.2e). The report comes
// from anyone, signed in or not, and a security event holds no customer data and never a request
// body (docs/06-database-design.md, TBL-security_events). So only what is needed to find the fault
// is kept, as short text: which directive, what was blocked, on which page, from which file.
//
// Not kept: the query and fragment of any address (a search can hold a customer's mobile number),
// the script sample (it can hold what the page showed), the referrer, and the policy itself (it
// holds the nonce of the request).

const DIRECTIVE_LENGTH = 100;
const ADDRESS_LENGTH = 200;
/** A line number beyond this is not one of ours. */
const MAX_LINE = 10_000_000;

const DISPOSITIONS: ReadonlySet<string> = new Set(["enforce", "report"]);
/** Addresses of these schemes keep their origin and path; of any other, only the scheme. */
const WEB_SCHEMES: ReadonlySet<string> = new Set(["http:", "https:", "ws:", "wss:"]);

/** Without control characters and line breaks, so a value cannot pretend to be a second line. */
const clean = (value: string): string => value.replaceAll(/\p{Cc}/gu, "").trim();

const cut = (value: string, length: number): string => value.slice(0, length);

/** The text before the query and the fragment. */
const withoutQuery = (value: string): string => value.split(/[?#]/u, 1)[0] ?? "";

const parsed = (value: string): URL | undefined =>
  URL.canParse(value) ? new URL(value) : undefined;

/**
 * What was blocked, or the file that caused it: an address as its origin and path; an address of
 * another scheme (`data:`, `blob:`, an extension) as the scheme alone; a keyword a browser sends
 * in place of an address (`inline`, `eval`) as it is.
 */
const place = (value: string): string => {
  const url = parsed(value);
  if (url === undefined) {
    return cut(withoutQuery(value), ADDRESS_LENGTH);
  }
  return WEB_SCHEMES.has(url.protocol)
    ? cut(`${url.origin}${url.pathname}`, ADDRESS_LENGTH)
    : url.protocol.slice(0, -1);
};

/** The page: its path only. The origin is the application's own. */
const pagePath = (value: string): string =>
  cut(parsed(value)?.pathname ?? withoutQuery(value), ADDRESS_LENGTH);

/** The name alone: an older browser sends the whole directive, with its sources and the nonce. */
const directiveName = (value: string): string =>
  cut(value.split(/\s/u, 1)[0] ?? "", DIRECTIVE_LENGTH);

const isLine = (value: number | undefined): value is number =>
  value !== undefined && Number.isInteger(value) && value >= 1 && value <= MAX_LINE;

/** The `detail` of the `csp_report` security event for one violation. */
export const detailOfViolation = (violation: CspViolation): Record<string, string> => {
  const reduce = (value: string | undefined, by: (text: string) => string): string =>
    by(clean(value ?? ""));
  const disposition = clean(violation.disposition ?? "");
  const fields = {
    directive: reduce(violation.directive, directiveName) || "unknown",
    blocked: reduce(violation.blocked, place),
    document: reduce(violation.document, pagePath),
    source: reduce(violation.source, place),
    line: isLine(violation.line) ? String(violation.line) : "",
    disposition: DISPOSITIONS.has(disposition) ? disposition : "",
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== ""));
};
