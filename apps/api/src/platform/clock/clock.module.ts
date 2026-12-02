import { Global, Module } from "@nestjs/common";

import { systemClock } from "./clock.js";

export const CLOCK = Symbol("CLOCK");

/** Provides the clock under `CLOCK`, so a test can put a fixed one in its place. */
@Global()
@Module({
  providers: [{ provide: CLOCK, useValue: systemClock }],
  exports: [CLOCK],
})
export class ClockModule {}
