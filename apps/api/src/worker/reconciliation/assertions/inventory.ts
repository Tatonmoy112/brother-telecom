import { sql } from "drizzle-orm";

import type { Assertion } from "./assertion.js";

/** R-05, R-07, R-15: a phone's status agrees with its sale lines, its history and its IMEIs. */
export const INVENTORY_ASSERTIONS: readonly Assertion[] = [
  {
    id: "R-05",
    clause: "R-05.open-lines",
    rule: "Every phone with status sold has exactly one open sale line; every other phone has none.",
    violations: sql`
      SELECT count(*) AS violations
        FROM devices d
        CROSS JOIN LATERAL (
          SELECT count(*) AS open FROM sale_lines l WHERE l.device_id = d.id AND l.closed_at IS NULL
        ) lines
       WHERE lines.open <> CASE WHEN d.status = 'sold' THEN 1 ELSE 0 END`,
  },
  {
    id: "R-07",
    clause: "R-07.latest-event",
    rule: "For every phone, the event numbered with the phone's version exists and ends in the phone's status.",
    violations: sql`
      SELECT count(*) AS violations
        FROM devices d
       WHERE NOT EXISTS (
               SELECT 1 FROM device_events e
                WHERE e.device_id = d.id
                  AND e.device_version = d.version
                  AND e.to_status = d.status)`,
  },
  {
    id: "R-15",
    clause: "R-15.imei1",
    rule: "Every phone that is not voided has an IMEI 1 in force.",
    violations: sql`
      SELECT count(*) AS violations
        FROM devices d
       WHERE d.status <> 'voided'
         AND NOT EXISTS (
               SELECT 1 FROM device_imeis i
                WHERE i.device_id = d.id AND i.slot = 1 AND i.released_at IS NULL)`,
  },
];
