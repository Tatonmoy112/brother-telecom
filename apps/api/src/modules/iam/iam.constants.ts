// The numbers of sign-in (docs/09-security.md §2.4 and §2.5). They are constants in code, not
// settings: no environment variable can weaken them.

/** The name carries the `__Host-` prefix: the browser then insists on Secure, Path=/ and no Domain. */
export const SESSION_COOKIE = "__Host-bt_session";

export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: "strict",
  path: "/",
} as const;

const MINUTE_MS = 60_000;

export const THROTTLE = {
  /** Failures are counted over this long. */
  windowMs: 15 * MINUTE_MS,
  /** Failed attempts from one address, for any account, before that address gets 429. */
  perAddress: 20,
  /** Failures for one account from one address before that pair is refused. */
  perAccountAndAddress: 5,
  /** Failures for one account from anywhere before staff are paused and an Owner is slowed. */
  perAccount: 30,
  /** How long a staff account is paused. An Owner is never paused. */
  pauseMs: 15 * MINUTE_MS,
  /** How long each attempt on an Owner account under attack is delayed. */
  ownerDelayMs: 3000,
} as const;

/** The pending token of an Owner's second step is valid this long. */
export const CHALLENGE_LIFETIME_MS = 5 * MINUTE_MS;

/** A password someone else has seen is temporary: it must be changed within this time (09 §2.2). */
export const TEMPORARY_PASSWORD_MS = 72 * 3_600_000;

/** A password entered again is good for this long, in that session (docs/09-security.md §2.6). */
export const STEP_UP_WINDOW_MS = 10 * MINUTE_MS;

/** This many wrong passwords at re-entry end the session (SRS FR-AUTH-025). */
export const STEP_UP_MAX_FAILURES = 5;

/** The name an authenticator app shows above the Owner's login name. */
export const TOTP_ISSUER = "Brother Telecom";

/** A failed sign-in attempt is kept this long; throttling looks back fifteen minutes (09 §2.5). */
export const FAILED_ATTEMPT_RETENTION_MS = 24 * 3_600_000;

/**
 * A successful sign-in is kept this many days: it is how an address is known to have been seen
 * before (docs/06-database-design.md §4.1, TBL-login_attempts).
 */
export const SIGN_IN_MEMORY_DAYS = 90;

/** Security events are kept this many days (docs/09-security.md §7). */
export const SECURITY_EVENT_RETENTION_DAYS = 90;

/** `sessions.last_seen_at` is written at most this often. */
export const LAST_SEEN_INTERVAL_MS = MINUTE_MS;

/**
 * Policy-violation reports, which anyone can send without signing in (docs/09-security.md §4):
 * this many requests a minute from one address, each of at most this many bytes, and at most this
 * many violations stored from one request.
 */
export const POLICY_REPORTS = {
  perMinute: 60,
  windowMs: MINUTE_MS,
  maxBytes: 8192,
  maxPerRequest: 10,
} as const;
