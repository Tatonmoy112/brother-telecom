import { AsyncLocalStorage } from "node:async_hooks";

// What is known about the request being served (docs/05-architecture.md B.6, docs/08-lld.md §1.2).
// It is set once, when the request arrives, and follows the work through every `await`, so a
// service, the audit writer or the logger can read it without it being passed from hand to hand.

export type RequestContext = {
  /** The ID returned in `X-Request-Id`, written to every log line and audit entry of the request. */
  readonly requestId: string;
  /** The client's address, as the reverse proxy reported it. */
  readonly ip: string;
};

/** The context, and the one thing learnt later in the request: who is signed in. */
type RequestState = { readonly context: RequestContext; actorId: string | undefined };

const storage = new AsyncLocalStorage<RequestState>();

/** Runs the work as part of this request. Used once per request, by the first middleware. */
export const runInRequest = <T>(context: RequestContext, work: () => T): T =>
  storage.run({ context: Object.freeze({ ...context }), actorId: undefined }, work);

/** The request being served, or `undefined` in code that runs outside one (start-up, a job). */
export const findRequest = (): RequestContext | undefined => storage.getStore()?.context;

/** The request being served. For code that can only run inside a request. */
export const currentRequest = (): RequestContext => {
  const context = findRequest();
  if (context === undefined) {
    throw new Error("currentRequest() was called outside a request.");
  }
  return context;
};

/**
 * Names the signed-in user of this request. Called once, by the session guard, when it has
 * checked the session. One request serves one user, so the name cannot be changed afterwards.
 */
export const setRequestActor = (userId: string): void => {
  const state = storage.getStore();
  if (state === undefined) {
    throw new Error("setRequestActor() was called outside a request.");
  }
  if (state.actorId !== undefined) {
    throw new Error("The user of this request is already set.");
  }
  state.actorId = userId;
};

/** The signed-in user of this request, when the session guard has named one. */
export const findRequestActor = (): string | undefined => storage.getStore()?.actorId;
