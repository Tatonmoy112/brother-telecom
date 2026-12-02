import { describe, expect, it } from "vitest";

import { AppError } from "../errors/app-error.js";

import { readIfMatch } from "./if-match.js";

describe("readIfMatch", () => {
  it("reads the quoted version", () => {
    expect(readIfMatch('"7"')).toBe(7);
    expect(readIfMatch('"120"')).toBe(120);
  });

  it.each([undefined, "", "7", '"0"', '"-1"', 'W/"7"', "*", '"7", "8"', ['"7"'], 7])(
    "refuses %j with IF_MATCH_REQUIRED",
    (header) => {
      const refusal = (): number => readIfMatch(header);

      expect(refusal).toThrow(AppError);
      expect(refusal).toThrow("IF_MATCH_REQUIRED");
    },
  );
});
