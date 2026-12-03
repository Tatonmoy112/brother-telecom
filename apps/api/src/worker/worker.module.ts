import { Inject, Injectable, Module } from "@nestjs/common";
import type {
  BeforeApplicationShutdown,
  DynamicModule,
  OnApplicationBootstrap,
} from "@nestjs/common";

import type { Clock } from "../platform/clock/clock.js";
import { CLOCK, ClockModule } from "../platform/clock/clock.module.js";
import type { Config } from "../platform/config/config.js";
import { CONFIG, ConfigModule } from "../platform/config/config.module.js";
import { DbModule, NEW_ID } from "../platform/db/db.module.js";
import type { IdGenerator } from "../platform/db/id-generator.js";
import type { JobRunner } from "../platform/jobs/job-runner.js";
import { JOB_RUNNER, JobsModule } from "../platform/jobs/jobs.module.js";
import type { Logger } from "../platform/logging/logger.js";
import { LOGGER, LoggingModule } from "../platform/logging/logging.module.js";

import { buildJobs } from "./jobs.js";
import { startWorker } from "./worker.js";
import type { Worker } from "./worker.js";

/** Starts the job loop when the application has started, and stops it before the pool closes. */
@Injectable()
class WorkerLifecycle implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private worker: Worker | undefined;

  // eslint-disable-next-line max-params -- NestJS injects by constructor parameter, one for each thing the job loop needs
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(JOB_RUNNER) private readonly runner: JobRunner,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
  ) {}

  onApplicationBootstrap(): void {
    this.worker = startWorker({
      jobs: buildJobs(this.config, this.newId),
      runner: this.runner,
      clock: this.clock,
      logger: this.logger,
    });
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.worker?.stop();
  }
}

/** The program in worker mode (`APP_MODE=worker`): the platform and the job loop, no HTTP. */
@Module({})
export class WorkerModule {
  static forRoot(config: Config): DynamicModule {
    return {
      module: WorkerModule,
      imports: [ConfigModule.forRoot(config), LoggingModule, ClockModule, DbModule, JobsModule],
      providers: [WorkerLifecycle],
    };
  }
}
