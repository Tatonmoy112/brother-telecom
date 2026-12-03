import { Global, Module } from "@nestjs/common";
import { ThrottlerModule } from "@nestjs/throttler";

import { EXPORT_MAX_ROWS } from "./export.tokens.js";

/** An export of more rows is refused, never cut short (SRS FR-RPT-002; document 07 §1.6). */
const MAX_EXPORT_ROWS = 100_000;

/**
 * The limits counted in this process (docs/09-security.md §4, SEC-06). There is one API instance,
 * so nothing is shared, and a restart resets the counts. A limit applies only where a route names
 * the throttler guard, and each such route states its own numbers; the numbers here are only what
 * the library asks for as a default.
 */
@Global()
@Module({
  imports: [
    ThrottlerModule.forRoot({ throttlers: [{ limit: 60, ttl: 60_000 }], setHeaders: false }),
  ],
  providers: [{ provide: EXPORT_MAX_ROWS, useValue: MAX_EXPORT_ROWS }],
  exports: [EXPORT_MAX_ROWS],
})
export class HttpLimitsModule {}
