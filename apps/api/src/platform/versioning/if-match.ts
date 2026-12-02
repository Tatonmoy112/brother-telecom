import { ifMatchSchema } from "@bt/contracts";

import { AppError } from "../errors/app-error.js";

/**
 * The version an edit was made against, from its `If-Match` header (document 07 §1.3). An edit
 * that does not name its version exactly is refused with `428 IF_MATCH_REQUIRED`.
 */
export const readIfMatch = (header: unknown): number => {
  const version = ifMatchSchema.safeParse(header);
  if (!version.success) {
    throw new AppError("IF_MATCH_REQUIRED");
  }
  return version.data;
};
