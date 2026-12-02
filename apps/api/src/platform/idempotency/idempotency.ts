import { and, eq } from "drizzle-orm";

import type { Database, Tx } from "../db/database.js";
import { idempotencyKeys } from "../db/schema/index.js";
import { AppError } from "../errors/app-error.js";
import { classifyDatabaseError } from "../errors/database-error.js";

// Makes a command safe to send twice (docs/07-api-specification.md §1.2, docs/08-lld.md §1.2).
//
// The key row and the command's own rows are written in one transaction. So there are only two
// states a second arrival can find: the key committed together with everything the command did,
// or no key at all. "Half done" does not exist.

/** Which request this is, and whose. Built by `readIdempotentRequest`. */
export type IdempotentRequest = {
  /** Keys belong to the user who sent them: the same value from another user is another key. */
  readonly userId: string;
  readonly key: string;
  /** The route as a pattern, such as `POST /api/v1/sales/:id/cancel`. */
  readonly route: string;
  readonly requestHash: Buffer;
};

/** What a command answers. A command reports failure by throwing, never by returning. */
export type CommandResult = {
  readonly status: number;
  /** Plain JSON, exactly as it goes to the client: it is stored and sent again on a replay. */
  readonly body: unknown;
};

type IdempotentOutcome = CommandResult & {
  /** True when the command had already run and this is its stored answer. */
  readonly replayed: boolean;
};

export type Idempotency = {
  /**
   * Runs the command once for its key. `work` receives the transaction that also holds the key,
   * so it must do all its writing through `tx`. It may run more than once in one call (after a
   * deadlock or a lost connection), but only one run is ever committed.
   */
  readonly run: (
    request: IdempotentRequest,
    work: (tx: Tx) => Promise<CommandResult>,
  ) => Promise<IdempotentOutcome>;
};

type IdempotencySettings = {
  /** How many requests of one user may wait on one key while its command runs. */
  readonly maxWaiting?: number;
};

const MAX_WAITING = 3;

/** The body as it is stored and replayed. Throws when it is not plain JSON (a `bigint`, say). */
const toStoredJson = (body: unknown): unknown =>
  body === undefined ? null : (JSON.parse(JSON.stringify(body)) as unknown);

const assertStatus = (status: number): void => {
  if (!Number.isInteger(status) || status < 100 || status > 599) {
    throw new RangeError("A command must answer with an HTTP status from 100 to 599.");
  }
};

/** The answer stored under a key that was already there, or a conflict when the request differs. */
const replay = async (tx: Tx, request: IdempotentRequest): Promise<IdempotentOutcome> => {
  const [stored] = await tx
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.userId, request.userId), eq(idempotencyKeys.key, request.key)));
  // The insert found the key, so its transaction has committed, which it does only with an answer.
  if (stored === undefined || stored.statusCode === null) {
    throw new Error("An idempotency key was found without its stored answer.");
  }
  if (stored.route !== request.route || !stored.requestHash.equals(request.requestHash)) {
    throw new AppError("IDEMPOTENCY_CONFLICT");
  }
  return { status: stored.statusCode, body: stored.response, replayed: true };
};

const attempt = (
  database: Database,
  request: IdempotentRequest,
  work: (tx: Tx) => Promise<CommandResult>,
): Promise<IdempotentOutcome> =>
  database.transaction(async (tx) => {
    // The first statement of the transaction (docs/06-database-design.md §7, step 0). When another
    // transaction holds the same key, this waits until that one commits or rolls back.
    const reserved = await tx
      .insert(idempotencyKeys)
      .values({
        userId: request.userId,
        key: request.key,
        route: request.route,
        requestHash: request.requestHash,
      })
      .onConflictDoNothing()
      .returning({ key: idempotencyKeys.key });
    if (reserved.length === 0) {
      return replay(tx, request);
    }

    const result = await work(tx);
    assertStatus(result.status);
    const body = toStoredJson(result.body);
    await tx
      .update(idempotencyKeys)
      .set({ statusCode: result.status, response: body })
      .where(and(eq(idempotencyKeys.userId, request.userId), eq(idempotencyKeys.key, request.key)));
    return { status: result.status, body, replayed: false };
  });

export const createIdempotency = (
  database: Database,
  settings: IdempotencySettings = {},
): Idempotency => {
  const maxInFlight = 1 + (settings.maxWaiting ?? MAX_WAITING);
  // How many requests are being served for each key, in this process. One runs; the rest wait in
  // the database for it. Without a limit, a client repeating one key could hold every connection.
  const inFlight = new Map<string, number>();

  return {
    run: async (request, work) => {
      const slot = `${request.userId}:${request.key}`;
      const count = inFlight.get(slot) ?? 0;
      if (count >= maxInFlight) {
        throw new AppError("RATE_LIMITED");
      }
      inFlight.set(slot, count + 1);
      try {
        return await attempt(database, request, work);
      } catch (error) {
        if (classifyDatabaseError(error)?.kind !== "connection_lost") {
          throw error;
        }
        // The connection was lost: the command may or may not have been committed. Trying once
        // more is safe either way, because a committed command left its key behind and is now
        // replayed (docs/06-database-design.md §7.1, rule 3). A timeout is never tried again.
        return await attempt(database, request, work);
      } finally {
        const remaining = (inFlight.get(slot) ?? 1) - 1;
        if (remaining === 0) {
          inFlight.delete(slot);
        } else {
          inFlight.set(slot, remaining);
        }
      }
    },
  };
};
