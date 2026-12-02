import { describe, expect, it } from "vitest";

import { requestIdFrom } from "./request-id.js";

const GENERATED = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("requestIdFrom", () => {
  it.each(["01JE4Z8QW3ABCDEFGH", "proxy-12345678", "abcdefgh", "A".repeat(64)])(
    "keeps a well-formed ID from the proxy: %s",
    (id) => {
      expect(requestIdFrom(id)).toBe(id);
    },
  );

  it.each([
    ["nothing", undefined],
    ["an empty value", ""],
    ["seven characters", "abcdefg"],
    ["sixty-five characters", "a".repeat(65)],
    ["a space", "abc 12345678"],
    ["a line break", "abcdefgh\r\nSet-Cookie: x=1"],
    ["markup", "<script>alert(1)</script>"],
    ["an underscore", "abc_12345678"],
    ["a dot", "abc.12345678"],
    ["letters outside ASCII", "অনুরোধ-12345678"],
    ["full-width digits", "１２３４５６７８９"],
    ["a null byte", "abcdefgh\u0000"],
    ["a trailing line end", "abcdefgh\n"],
    ["two values", ["proxy-12345678", "other-12345678"]],
    ["a number", 1234567890],
    ["an object", { id: "proxy-12345678" }],
  ])("creates a new ID when the header holds %s", (_name, value) => {
    const id = requestIdFrom(value);

    expect(id).toMatch(GENERATED);
    expect(id).not.toBe(value);
  });

  it("creates a different ID each time", () => {
    const ids = new Set(Array.from({ length: 1000 }, () => requestIdFrom(undefined)));

    expect(ids.size).toBe(1000);
  });
});
