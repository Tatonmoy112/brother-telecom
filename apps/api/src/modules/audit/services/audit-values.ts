// Prepares the "before" and "after" of an audit entry for storage as JSON (docs/09-security.md §7).
//
// Two things can go wrong with such a value, and both are refused here instead of being stored:
// it can hold something that has no faithful JSON form, and it can hold something that must never
// be kept: a password, a hash of one, a secret, a token or a one-time code. A service is expected
// to leave those fields out; this check by key name is the net behind that rule.

/** Keys that name a credential, however they are written (`passwordHash`, `totp_secret`, …). */
const FORBIDDEN_KEY = /pass(?:word|wd)|secret|token|pepper|otp|backup_?codes?|recovery_?codes?/i;

/** Deeper than any real record; a value that contains itself is caught here too. */
const MAX_DEPTH = 20;

const childPath = (path: string, key: string | number): string => {
  if (typeof key === "number") {
    return `${path}[${String(key)}]`;
  }
  return path === "" ? key : `${path}.${key}`;
};

const refuse = (path: string, why: string): never => {
  // The value itself is never part of the message.
  throw new TypeError(`Audit value at "${path}" ${why}.`);
};

const convertObject = (value: object, path: string, depth: number): Record<string, unknown> => {
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
    return refuse(path, "is not a plain object");
  }
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    const at = childPath(path, key);
    if (FORBIDDEN_KEY.test(key)) {
      return refuse(at, "names a credential, which must never be audited");
    }
    if (child !== undefined) {
      result[key] = convert(child, at, depth + 1);
    }
  }
  return result;
};

/** A number, a `bigint` or a date, each in the one form it is stored in. */
const convertScalar = (value: number | bigint | Date, path: string): unknown => {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : refuse(path, "is not a finite number");
  }
  if (typeof value === "bigint") {
    // Money is whole poisha: written as a JSON number, as the API writes it, never rounded.
    const asNumber = Number(value);
    return Number.isSafeInteger(asNumber)
      ? asNumber
      : refuse(path, "is too large to store exactly");
  }
  return Number.isNaN(value.getTime()) ? refuse(path, "is not a valid date") : value.toISOString();
};

const convert = (value: unknown, path: string, depth: number): unknown => {
  if (depth > MAX_DEPTH) {
    return refuse(path, "is nested too deep");
  }
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number" || typeof value === "bigint" || value instanceof Date) {
    return convertScalar(value, path);
  }
  if (Array.isArray(value)) {
    // A hole in a list becomes null, so the other items keep their positions.
    return value.map((item: unknown, index) =>
      item === undefined ? null : convert(item, childPath(path, index), depth + 1),
    );
  }
  if (typeof value === "object") {
    return convertObject(value, path, depth);
  }
  return refuse(path, `is a ${typeof value}, which cannot be stored`);
};

/**
 * The value as it will be stored in `audit_log.before` or `.after`: plain JSON, with `bigint`
 * money as numbers and instants as ISO text. Throws when the value cannot be stored faithfully or
 * names a credential. `label` starts the path in the error, for example `after`.
 */
export const toAuditJson = (value: unknown, label = ""): unknown =>
  value === undefined ? undefined : convert(value, label, 0);
