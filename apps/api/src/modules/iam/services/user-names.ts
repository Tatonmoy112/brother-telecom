import type { Tx } from "../../../platform/db/database.js";
import { findNames } from "../repositories/notice.repository.js";
import type { NamedUser } from "../repositories/notice.repository.js";

/**
 * The names of the users with these IDs, by ID. For another module that has to say who did
 * something: it asks here and does not read `users` itself (docs/05-architecture.md B.3).
 * An ID nobody has is simply not in the answer.
 */
export const namesOfUsers = (tx: Tx, ids: readonly string[]): Promise<Map<string, NamedUser>> =>
  findNames(tx, ids);

export type { NamedUser };
