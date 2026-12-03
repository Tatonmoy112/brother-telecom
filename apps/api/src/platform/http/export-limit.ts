import { applyDecorators, UseGuards } from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";

import { findRequestActor } from "../context/request-context.js";

/** Ten exports in ten minutes for each user (docs/09-security.md §4). */
const EXPORTS = 10;
const WINDOW_MS = 600_000;

/**
 * Marks an export route with the export limit. The count is one for each signed-in user across
 * every export of the application, so ten files in ten minutes is the most anyone can take,
 * whichever lists they come from. A user over the limit is answered `429 RATE_LIMITED`.
 *
 * The guard runs after the guards of every request, so the user is known and a request refused
 * for a missing permission or password re-entry is not counted.
 */
export const ExportLimit = (): MethodDecorator =>
  applyDecorators(
    UseGuards(ThrottlerGuard),
    Throttle({
      default: {
        limit: EXPORTS,
        ttl: WINDOW_MS,
        getTracker: () => findRequestActor() ?? "",
        generateKey: (_context, user) => `export:${user}`,
      },
    }),
  );
