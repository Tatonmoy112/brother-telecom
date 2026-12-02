import { Global, Module } from "@nestjs/common";

import { DATABASE } from "../db/db.module.js";

import { createIdempotency } from "./idempotency.js";

export const IDEMPOTENCY = Symbol("IDEMPOTENCY");

/** Provides `Idempotency` under `IDEMPOTENCY`, one for the whole process: it counts waiters. */
@Global()
@Module({
  providers: [{ provide: IDEMPOTENCY, inject: [DATABASE], useFactory: createIdempotency }],
  exports: [IDEMPOTENCY],
})
export class IdempotencyModule {}
