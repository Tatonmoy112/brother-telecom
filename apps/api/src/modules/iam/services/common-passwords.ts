import list from "../data/common-passwords.json" with { type: "json" };

// The commonly used passwords of docs/09-security.md §2.2. Where the list comes from, and its
// licence, is written in ../data/README.md.

const COMMON: ReadonlySet<string> = new Set(list.map((entry) => entry.toLowerCase()));

/**
 * Says whether a password is on the list, whatever its letter case. It is an exact match of the
 * whole password, as the documents ask; it is not an estimate of strength.
 */
export const isCommonPassword = (password: string): boolean => COMMON.has(password.toLowerCase());
