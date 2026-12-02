import { Global, Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";

import type { Config } from "./config.js";

export const CONFIG = Symbol("CONFIG");

/** Hands the checked configuration to whatever asks for `CONFIG`. */
@Global()
@Module({})
export class ConfigModule {
  static forRoot(config: Config): DynamicModule {
    return {
      module: ConfigModule,
      providers: [{ provide: CONFIG, useValue: config }],
      exports: [CONFIG],
    };
  }
}
