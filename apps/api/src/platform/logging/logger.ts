import { pino } from "pino";
import type { DestinationStream, Logger as PinoLogger } from "pino";

// Structured logs: one JSON object per line on standard output, where the container platform
// collects them (docs/11-deployment-operations.md §7). What may be written is decided where a line
// is written (request-middleware.ts, describe-error.ts); nothing here logs a request or a response.

export type Logger = PinoLogger;

type LoggerSettings = {
  readonly level: string;
  /** The commit of the running image, on every line (NFR-OPS-04). */
  readonly release: string;
};

/** Builds the process's logger. A destination is given only by tests, to read what was written. */
export const createLogger = (settings: LoggerSettings, destination?: DestinationStream): Logger =>
  pino(
    {
      level: settings.level,
      // No process ID or host name: the platform that collects the lines already knows them.
      base: { release: settings.release },
      timestamp: pino.stdTimeFunctions.isoTime,
      // An error is logged as the description `describeError` made of it, unchanged. The library's
      // own treatment of the `err` key would add the error's message back.
      serializers: { err: (description: unknown) => description },
    },
    destination,
  );
