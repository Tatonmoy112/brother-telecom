import { AppError } from "../errors/app-error.js";

/** What the check reads of a request. */
type Fetched = { readonly headers: Readonly<Record<string, unknown>> };

/**
 * The download check of docs/09-security.md §4: a file, an export or invoice data is given only
 * to a request the application's own pages made. A browser sends `Sec-Fetch-Site` itself and a
 * page cannot set it, so a link or an image tag on another site cannot make a signed-in user's
 * browser fetch a download. Anything but `same-origin`, also no header at all, is refused.
 */
export const assertSameOriginFetch = (request: Fetched): void => {
  if (request.headers["sec-fetch-site"] !== "same-origin") {
    throw new AppError("FORBIDDEN");
  }
};
