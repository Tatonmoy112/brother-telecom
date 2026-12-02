import type { Logger } from "../logging/logger.js";

// Tells a person that a job failed (docs/11-deployment-operations.md §7). The alert is always
// written to the log; when an address is configured it is also posted there. An alert that cannot
// be delivered must never make things worse, so nothing here throws.

export type Alert = {
  readonly job: string;
  readonly status: "failed";
  readonly runId: string;
  /** Counts and kinds only. Never the contents of a row. */
  readonly detail: unknown;
};

export type Alerter = (alert: Alert) => Promise<void>;

type AlerterSettings = {
  /** `ALERT_WEBHOOK_URL`. Absent on a developer's machine. It is a secret: never logged. */
  readonly url: string | undefined;
  readonly release: string;
  readonly logger: Logger;
  readonly timeoutMs?: number;
};

const TIMEOUT_MS = 5000;

export const createAlerter = ({ url, release, logger, timeoutMs }: AlerterSettings): Alerter => {
  const post = async (alert: Alert): Promise<void> => {
    if (url === undefined) {
      return;
    }
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...alert, release }),
        signal: AbortSignal.timeout(timeoutMs ?? TIMEOUT_MS),
        // A redirect is not a delivery, and must not be followed to another address.
        redirect: "manual",
      });
      if (!response.ok) {
        logger.error({ job: alert.job, status: response.status }, "alert not delivered");
      }
    } catch (error) {
      // Only the kind of failure: the error's own text names the address.
      const reason = error instanceof Error ? error.name : "unknown";
      logger.error({ job: alert.job, reason }, "alert not delivered");
    }
  };

  return async (alert) => {
    logger.error({ ...alert }, "alert");
    await post(alert);
  };
};
