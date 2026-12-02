import { createHash } from "node:crypto";

// The fingerprint of a request (docs/08-lld.md §1.2). When a key arrives a second time, the hash
// decides whether it is the same request again (answer as before) or a different request under a
// used key (`IDEMPOTENCY_CONFLICT`).

export type RequestToHash = {
  readonly method: string;
  /** The path as requested, with its real IDs: two records never share a hash. */
  readonly path: string;
  /** The query string, with or without its leading `?`. */
  readonly query: string;
  /** The parsed JSON body. */
  readonly body?: unknown;
  /** For an upload, the hash of the file, used in place of a body. */
  readonly fileHash?: Buffer;
};

const refuse = (what: string): never => {
  throw new TypeError(`A request body holding ${what} cannot be hashed: JSON cannot carry it.`);
};

/**
 * JSON with the keys of every object in sorted order, so the same content always gives the same
 * text however it was written. Lists keep their order: the lines of a sale are ordered.
 */
const canonicalJson = (value: unknown): string => {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? JSON.stringify(value) : refuse("a number that is not finite");
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (Array.isArray(value)) {
    // A hole in a list is null in JSON.
    return `[${value.map((item: unknown) => canonicalJson(item ?? null)).join(",")}]`;
  }
  if (typeof value === "object") {
    const members = Object.entries(value)
      .filter(([, member]) => member !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : 1))
      .map(([key, member]) => `${JSON.stringify(key)}:${canonicalJson(member)}`);
    return `{${members.join(",")}}`;
  }
  return refuse(`a ${typeof value}`);
};

/** The parameters in sorted order, so `b=2&a=1` and `a=1&b=2` are one request. */
const canonicalQuery = (query: string): string => {
  const parameters = new URLSearchParams(query);
  parameters.sort();
  return parameters.toString();
};

/** What stands for the body: nothing, a file, or JSON. The tag keeps the three apart. */
const bodyPart = ({ body, fileHash }: RequestToHash): readonly string[] => {
  if (fileHash !== undefined) {
    return ["file", fileHash.toString("hex")];
  }
  return body === undefined ? ["none"] : ["json", canonicalJson(body)];
};

/**
 * SHA-256 over the method, the path, the query and the body. The four are written as one JSON
 * list before hashing, so no character can move from one part to another and leave the hash as it
 * was.
 */
export const hashRequest = (request: RequestToHash): Buffer =>
  createHash("sha256")
    .update(
      JSON.stringify([
        request.method.toUpperCase(),
        request.path,
        canonicalQuery(request.query),
        ...bodyPart(request),
      ]),
    )
    .digest();
