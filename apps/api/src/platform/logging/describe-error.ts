import { classifyDatabaseError } from "../errors/database-error.js";

// What the log records about a failure. The rule: enough to find the defect, nothing that repeats
// what a user sent. A database error's own message and detail can quote values ("Key (phone)=(…)"),
// and the query builder's wrapper lists every parameter, so for a database failure only the fields
// that identify it are kept: the SQLSTATE, the constraint, the table, and the statement text with
// its placeholders.

export type ErrorDescription = {
  readonly type: string;
  readonly message?: string;
  /** Call sites only: the first line of a stack repeats the message, so it is left out. */
  readonly stack?: readonly string[];
  readonly kind?: string;
  readonly sqlState?: string;
  readonly constraint?: string;
  readonly table?: string;
  readonly column?: string;
  readonly routine?: string;
  /** The statement that failed, as sent: values travel separately and are not in it. */
  readonly query?: string;
  readonly cause?: ErrorDescription;
};

const MAX_MESSAGE_LENGTH = 500;
const MAX_STACK_LINES = 12;
const MAX_CAUSES = 4;

const textField = (source: object, name: string): string | undefined => {
  const value = (source as Record<string, unknown>)[name];
  return typeof value === "string" && value !== "" ? value : undefined;
};

const callSites = (stack: string | undefined): readonly string[] | undefined =>
  stack
    ?.split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("at "))
    .slice(0, MAX_STACK_LINES);

/** Only the keys that have a value, so a log line carries no empty fields. */
const compact = (fields: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

/** A five-character SQLSTATE: the error came from PostgreSQL, whatever kind it is. */
const SQLSTATE = /^[0-9A-Z]{5}$/;

const sqlStateOf = (error: object): string | undefined => {
  const code = textField(error, "code");
  return code !== undefined && SQLSTATE.test(code) ? code : undefined;
};

/**
 * True when the error, or anything it wraps, came from the database or the query builder. Such an
 * error's message can quote the values that were sent, and so can the message of whatever wraps it.
 */
const comesFromDatabase = (error: unknown, depth = 0): boolean => {
  if (typeof error !== "object" || error === null || depth > MAX_CAUSES) {
    return false;
  }
  return (
    sqlStateOf(error) !== undefined ||
    textField(error, "query") !== undefined ||
    classifyDatabaseError(error) !== undefined ||
    comesFromDatabase((error as { cause?: unknown }).cause, depth + 1)
  );
};

const describeAt = (error: unknown, depth: number): ErrorDescription => {
  if (!(error instanceof Error)) {
    // The value itself is not logged: a thrown string or object can hold anything.
    return { type: error === null ? "null" : typeof error };
  }

  const fault = classifyDatabaseError(error);
  const isDatabaseError = comesFromDatabase(error);
  const cause = error.cause !== undefined && depth < MAX_CAUSES ? error.cause : undefined;

  return compact({
    type: error.name,
    message: isDatabaseError ? undefined : error.message.slice(0, MAX_MESSAGE_LENGTH),
    kind: fault?.kind,
    sqlState: sqlStateOf(error),
    constraint: textField(error, "constraint"),
    table: textField(error, "table"),
    column: textField(error, "column"),
    routine: textField(error, "routine"),
    query: textField(error, "query"),
    stack: callSites(error.stack),
    cause: cause === undefined ? undefined : describeAt(cause, depth + 1),
  }) as ErrorDescription;
};

/** A safe description of anything that was thrown, for a log line. */
export const describeError = (error: unknown): ErrorDescription => describeAt(error, 0);
