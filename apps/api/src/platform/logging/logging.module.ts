import { Global, Module } from "@nestjs/common";
import type { DestinationStream } from "pino";

import type { Config } from "../config/config.js";
import { CONFIG } from "../config/config.module.js";

import { createLogger } from "./logger.js";
import type { Logger } from "./logger.js";

export const LOGGER = Symbol("LOGGER");
/** Where log lines go. Standard output unless a test replaces it. */
export const LOG_DESTINATION = Symbol("LOG_DESTINATION");

@Global()
@Module({
  providers: [
    { provide: LOG_DESTINATION, useValue: undefined },
    {
      provide: LOGGER,
      inject: [CONFIG, LOG_DESTINATION],
      useFactory: (config: Config, destination: DestinationStream | undefined): Logger =>
        createLogger({ level: config.logLevel, release: config.releaseVersion }, destination),
    },
  ],
  exports: [LOGGER],
})
export class LoggingModule {}
