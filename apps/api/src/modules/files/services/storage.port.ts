/**
 * Where the bytes of a file are kept (ADR-0014). The rest of the application knows files only
 * through this: an S3-compatible service in production, the local mock in development, memory in
 * the tests. Nothing here runs inside a database transaction (document 06 §7.1).
 */
export type StoragePort = {
  /** Stores the bytes under the name. A name that exists is overwritten with the same content. */
  readonly put: (key: string, bytes: Buffer, mime: string) => Promise<void>;
  /** The bytes stored under the name; `undefined` when there are none. */
  readonly get: (key: string) => Promise<Buffer | undefined>;
  /** Removes the object. Removing one that is not there is no error. */
  readonly delete: (key: string) => Promise<void>;
};
