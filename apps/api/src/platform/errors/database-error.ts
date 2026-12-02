// What went wrong in the database, in the terms the application acts on (docs/08-lld.md §1.5).
// The transaction helper uses the answer to decide whether to retry and whether a connection can be
// used again; the error mapping uses it to choose the response.

export type DatabaseFaultKind =
  /** Two transactions waited for each other. Retried by the transaction helper. */
  | "deadlock"
  /** A serialisable or repeatable-read transaction met a concurrent change. Retried. */
  | "serialization_failure"
  /** A row stayed locked by someone else for longer than `lock_timeout`. */
  | "lock_timeout"
  /** A statement, an idle transaction or a whole transaction ran past its limit. Never retried. */
  | "timeout"
  /** The connection is gone, the server is stopping, or the node has become read-only. */
  | "connection_lost"
  /** The pool gave no connection within its limit: every connection is busy. */
  | "pool_timeout"
  | "unique_violation"
  /** A check, foreign-key, not-null or exclusion constraint: a rule the service should have applied. */
  | "integrity_violation";

export type DatabaseFault = {
  readonly kind: DatabaseFaultKind;
  /** The constraint that refused the statement, when the server named one. */
  readonly constraint?: string;
};

const KIND_BY_SQLSTATE: Readonly<Record<string, DatabaseFaultKind>> = {
  "40P01": "deadlock",
  "40001": "serialization_failure",
  "55P03": "lock_timeout",
  "57014": "timeout",
  "25P03": "timeout",
  "25P04": "timeout",
  "57P01": "connection_lost",
  "57P02": "connection_lost",
  "57P03": "connection_lost",
  "25006": "connection_lost",
  "23505": "unique_violation",
  "23514": "integrity_violation",
  "23503": "integrity_violation",
  "23502": "integrity_violation",
  "23P01": "integrity_violation",
};

/** Class 08 of SQLSTATE: connection exceptions. */
const CONNECTION_CLASS = /^08[0-9A-Z]{3}$/;

/** Errors of the network layer, reported by Node.js with these codes. */
const NETWORK_CODES: ReadonlySet<string> = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "EPIPE",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EAI_AGAIN",
]);

// The `pg` driver reports these conditions with a message and no code.
const POOL_TIMEOUT_MESSAGE = "timeout exceeded when trying to connect";
const LOST_MESSAGES = [
  "Connection terminated",
  "Client has encountered a connection error",
  "Client was closed",
] as const;

const kindOfCode = (code: string): DatabaseFaultKind | undefined => {
  if (NETWORK_CODES.has(code) || CONNECTION_CLASS.test(code)) {
    return "connection_lost";
  }
  return Object.hasOwn(KIND_BY_SQLSTATE, code) ? KIND_BY_SQLSTATE[code] : undefined;
};

const kindOfMessage = (message: string): DatabaseFaultKind | undefined => {
  if (message === POOL_TIMEOUT_MESSAGE) {
    return "pool_timeout";
  }
  return LOST_MESSAGES.some((start) => message.startsWith(start)) ? "connection_lost" : undefined;
};

const classifyOne = (error: object): DatabaseFault | undefined => {
  const { code, constraint } = error as { code?: unknown; constraint?: unknown };
  const fromCode = typeof code === "string" ? kindOfCode(code) : undefined;
  // Only a real Error is trusted for its message: the driver's own errors always are.
  const kind = fromCode ?? (error instanceof Error ? kindOfMessage(error.message) : undefined);
  if (kind === undefined) {
    return undefined;
  }
  return typeof constraint === "string" ? { kind, constraint } : { kind };
};

/** The query builder wraps the driver's error; a service may wrap it again. */
const MAX_WRAPPERS = 5;

/**
 * Says what kind of database failure an error is, or `undefined` when it is not one this
 * application treats specially. Looks through `cause`, because the query builder wraps errors.
 */
export const classifyDatabaseError = (error: unknown): DatabaseFault | undefined => {
  let current = error;
  for (let depth = 0; depth <= MAX_WRAPPERS; depth += 1) {
    if (typeof current !== "object" || current === null) {
      return undefined;
    }
    const fault = classifyOne(current);
    if (fault !== undefined) {
      return fault;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
};
