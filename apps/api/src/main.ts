import "reflect-metadata";

import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";

import { AppModule } from "./app.module.js";
import { configureApp } from "./configure-app.js";
import { ConfigError, parseConfig } from "./platform/config/config.js";
import type { Config } from "./platform/config/config.js";
import { describeError } from "./platform/logging/describe-error.js";
import type { Logger } from "./platform/logging/logger.js";
import { LOGGER } from "./platform/logging/logging.module.js";
import { WorkerModule } from "./worker/worker.module.js";

// The entry of the program: read the environment, start, and stop cleanly when told to.

/** Inside the container network the API listens on every interface; the proxy is the only caller. */
const LISTEN_HOST = "0.0.0.0";
/** A release waits this long for requests in flight before the container is stopped by force. */
const SHUTDOWN_LIMIT_MS = 25_000;

const refuseToStart = (message: string): never => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};

const readConfig = (): Config => {
  try {
    return parseConfig(process.env);
  } catch (error) {
    // The message names the faulty variables and no value; no stack, which would add nothing.
    return refuseToStart(
      error instanceof ConfigError ? error.message : "The configuration could not be read.",
    );
  }
};

const stopOnSignal = (app: INestApplicationContext, logger: Logger): void => {
  const stop = (signal: string): void => {
    logger.info({ signal }, "stopping");
    // If a request or a job never ends, the process must still end.
    setTimeout(() => process.exit(1), SHUTDOWN_LIMIT_MS).unref();
    app
      .close()
      .then(() => {
        logger.info("stopped");
      })
      .catch((error: unknown) => {
        logger.fatal({ err: describeError(error) }, "could not stop cleanly");
        process.exitCode = 1;
      });
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
};

// The application writes its own structured log, so the framework's console output is off; and a
// failure to start is reported here instead of the framework ending the process by itself.
const NEST_OPTIONS = { logger: false, abortOnError: false } as const;

/** The HTTP server. */
const startApi = async (config: Config): Promise<void> => {
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.forRoot(config),
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- NestJS declares its options as a class but documents passing a plain object
    NEST_OPTIONS,
  );
  const logger = app.get<Logger>(LOGGER);
  try {
    configureApp(app);
    stopOnSignal(app, logger);
    await app.listen(config.port, LISTEN_HOST);
    logger.info({ port: config.port, mode: config.appMode }, "listening");
  } catch (error) {
    logger.fatal({ err: describeError(error) }, "could not start");
    process.exitCode = 1;
    await app.close();
  }
};

/** The scheduled jobs, with no HTTP server (docs/08-lld.md §9). */
const startJobs = async (config: Config): Promise<void> => {
  const app = await NestFactory.createApplicationContext(
    WorkerModule.forRoot(config),
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- NestJS declares its options as a class but documents passing a plain object
    NEST_OPTIONS,
  );
  stopOnSignal(app, app.get<Logger>(LOGGER));
};

const config = readConfig();
await (config.appMode === "worker" ? startJobs(config) : startApi(config));
