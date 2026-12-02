import { assertPasswordAllowed, DomainError } from "@bt/domain";

import type { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { findShopName } from "../repositories/password.repository.js";

import { isCommonPassword } from "./common-passwords.js";

type Candidate = {
  readonly password: string;
  /** Whose password it will be: their login name and display name may not be used as it. */
  readonly login: string;
  readonly name: string;
};

/**
 * The password rule (docs/09-security.md §2.2; SRS FR-AUTH-020) for a password that came in a
 * request. A refusal is tied to the field the password came in, and never carries the password.
 */
export const assertPasswordRule = async (
  database: Database,
  candidate: Candidate,
  field: string,
): Promise<void> => {
  const shopName = await database.transaction(findShopName);
  try {
    assertPasswordAllowed({ ...candidate, shopName, isCommon: isCommonPassword });
  } catch (error) {
    if (error instanceof DomainError) {
      const code =
        error.code === "PASSWORD_TOO_COMMON" ? "PASSWORD_TOO_COMMON" : "VALIDATION_FAILED";
      throw new AppError(code, [{ path: field, code }]);
    }
    throw error;
  }
};
