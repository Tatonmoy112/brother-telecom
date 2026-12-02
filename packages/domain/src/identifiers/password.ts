import { DomainError } from "../errors.js";

/** The shortest and the longest password allowed (SRS FR-AUTH-020). */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export type PasswordCheck = {
  readonly password: string;
  /** The account's login name and display name, and the shop's name: none may be the password. */
  readonly login: string;
  readonly name: string;
  readonly shopName: string;
  /** Says whether the password is on the list of commonly used ones. */
  readonly isCommon: (password: string) => boolean;
};

const REQUEST_FIELD = "password";

/**
 * The length of a password as the rule counts it: in Unicode code points. A Bengali letter or an
 * emoji is one; the sign joined to a letter (a vowel sign, a skin tone) is one more.
 */
export const passwordLength = (password: string): number => Array.from(password).length;

/** Two texts are the same when they differ only in letter case or in spaces around them. */
const sameText = (left: string, right: string): boolean =>
  left.trim().toLowerCase() === right.trim().toLowerCase();

/**
 * Checks a new password against the rules (docs/09-security.md §2.2): 10 to 128 characters, no
 * rule about which characters, and not the login name, the display name, the shop name or a
 * commonly used password. Throws `VALIDATION_FAILED` for the length and `PASSWORD_TOO_COMMON` for
 * the rest. The password is never part of the error.
 *
 * Length is counted in characters (Unicode code points), not in bytes: a Bengali letter or an
 * emoji counts once.
 */
export const assertPasswordAllowed = (check: PasswordCheck): void => {
  const { password } = check;
  const length = passwordLength(password);
  if (length < PASSWORD_MIN_LENGTH || length > PASSWORD_MAX_LENGTH || password.trim() === "") {
    throw new DomainError("VALIDATION_FAILED", REQUEST_FIELD);
  }
  const names = [check.login, check.name, check.shopName].filter((name) => name.trim() !== "");
  if (names.some((name) => sameText(name, password)) || check.isCommon(password)) {
    throw new DomainError("PASSWORD_TOO_COMMON", REQUEST_FIELD);
  }
};
