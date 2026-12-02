import { randomUUID } from "node:crypto";

/**
 * An ID the reverse proxy may hand over: 8 to 64 letters, digits or hyphens. Anything else is not
 * trusted, because the ID is written to logs, to audit entries and back to the browser.
 */
const WELL_FORMED = /^[A-Za-z0-9-]{8,64}$/;

/**
 * The ID of a request (docs/07-api-specification.md §1): the proxy's `X-Request-Id` when it is
 * well-formed, otherwise a new random one.
 */
export const requestIdFrom = (header: unknown): string =>
  typeof header === "string" && WELL_FORMED.test(header) ? header : randomUUID();
