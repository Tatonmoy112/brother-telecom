import { describe, expect, it } from "vitest";

import { AppError } from "../errors/app-error.js";

import { assertSameOriginFetch } from "./same-origin-fetch.js";

const requestWith = (site: unknown): { headers: Record<string, unknown> } => ({
  headers: site === undefined ? {} : { "sec-fetch-site": site },
});

describe("assertSameOriginFetch (document 09 §4)", () => {
  it("lets a request from the application's own pages through", () => {
    expect(() => {
      assertSameOriginFetch(requestWith("same-origin"));
    }).not.toThrow();
  });

  it.each([undefined, "", "cross-site", "same-site", "none", "SAME-ORIGIN", ["same-origin"]])(
    "refuses %j with FORBIDDEN",
    (site) => {
      const attempt = (): void => {
        assertSameOriginFetch(requestWith(site));
      };

      expect(attempt).toThrow(AppError);
      expect(attempt).toThrow("FORBIDDEN");
    },
  );
});
