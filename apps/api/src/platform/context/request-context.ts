import { AsyncLocalStorage } from "node:async_hooks";

// What is known about the request being served (docs/05-architecture.md B.6, docs/08-lld.md §1.2).
// It is set once, when the request arrives, and follows the work through every `await`, so a
// service, the audit writer or the logger can read it without it being passed from hand to hand.
//
// The signed-in user and their permissions join it with the session guard (milestone M1).

export type RequestContext = {
  /** The ID returned in `X-Request-Id`, written to every log line and audit entry of the request. */
  readonly requestId: string;
  /** The client's address, as the reverse proxy reported it. */
  readonly ip: string;
};

const storage = new AsyncLocalStorage<RequestContext>();

/** Runs the work as part of this request. Used once per request, by the first middleware. */
export const runInRequest = <T>(context: RequestContext, work: () => T): T =>
  storage.run(Object.freeze({ ...context }), work);

/** The request being served, or `undefined` in code that runs outside one (start-up, a job). */
export const findRequest = (): RequestContext | undefined => storage.getStore();

/** The request being served. For code that can only run inside a request. */
export const currentRequest = (): RequestContext => {
  const context = storage.getStore();
  if (context === undefined) {
    throw new Error("currentRequest() was called outside a request.");
  }
  return context;
};
