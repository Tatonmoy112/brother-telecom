import { createHmac, randomBytes } from "node:crypto";

import { addMs } from "../../../platform/clock/shop-time.js";

// Session tokens and their lifetimes (docs/09-security.md §2.4). Sessions are held on the server:
// the browser holds an opaque token, the database holds only the token's keyed hash.

type Role = "owner" | "staff";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/**
 * How long a session lasts. Constants in code, not settings: a deployment cannot lengthen them
 * by configuration.
 */
export const SESSION_LIFETIMES = {
  owner: { idleMs: 30 * MINUTE_MS, absoluteMs: 12 * HOUR_MS },
  staff: { idleMs: 2 * HOUR_MS, absoluteMs: 7 * 24 * HOUR_MS },
} as const satisfies Record<Role, { idleMs: number; absoluteMs: number }>;

const TOKEN_BYTES = 32;
/** The pepper is at least 32 bytes, written in hex (docs/11-deployment-operations.md §3). */
const USABLE_PEPPER = /^[0-9a-f]{64,}$/i;

/** The shape of a token, so that nothing else is ever hashed or looked up. */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/** True when a value a client sent can be a token at all. */
export const isTokenShaped = (value: unknown): value is string =>
  typeof value === "string" && TOKEN_SHAPE.test(value);

/** A new session token: 256 bits from the system's random source, in URL-safe text. */
export const newSessionToken = (): string => randomBytes(TOKEN_BYTES).toString("base64url");

/**
 * What is stored for a token: HMAC-SHA-256 under `SESSION_TOKEN_PEPPER`. The pepper lives only in
 * the API's environment, so a copy of the database alone cannot be used to forge or confirm a
 * token. There is no function that turns a hash back into a token.
 */
export const hashToken = (pepper: string, token: string): Buffer => {
  if (!USABLE_PEPPER.test(pepper) || pepper.length % 2 !== 0) {
    throw new RangeError("The session token pepper must be at least 32 bytes written in hex.");
  }
  return createHmac("sha256", Buffer.from(pepper, "hex")).update(token).digest();
};

/** When a session created now for this role ends, whatever its activity. */
export const sessionExpiresAt = (role: Role, createdAt: Date): Date =>
  addMs(createdAt, SESSION_LIFETIMES[role].absoluteMs);

type SessionTimes = { readonly lastSeenAt: Date; readonly expiresAt: Date };

/**
 * True while the session may still be used: before its absolute expiry, and used recently enough
 * for the role the user has now. A user whose role changed is judged by the new role.
 */
export const isSessionLive = (session: SessionTimes, role: Role, now: Date): boolean =>
  now.getTime() < session.expiresAt.getTime() &&
  now.getTime() - session.lastSeenAt.getTime() < SESSION_LIFETIMES[role].idleMs;
