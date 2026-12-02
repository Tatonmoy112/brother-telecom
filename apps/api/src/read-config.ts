import { ConfigError, parseConfig } from "./platform/config/config.js";
import type { Config } from "./platform/config/config.js";

/**
 * Reads the environment at the start of a program, or ends the process with a message that names
 * the faulty variables and no value.
 */
export const readConfigOrExit = (): Config => {
  try {
    return parseConfig(process.env);
  } catch (error) {
    const message =
      error instanceof ConfigError ? error.message : "The configuration could not be read.";
    process.stderr.write(`${message}\n`);
    process.exit(1);
  }
};
