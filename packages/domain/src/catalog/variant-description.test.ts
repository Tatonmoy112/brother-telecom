import { describe, expect, it } from "vitest";

import { variantDescription } from "./variant-description.js";

describe("variantDescription (FR-SAL-014)", () => {
  it("writes Model · ROM / Colour / Region / RAM", () => {
    expect(
      variantDescription({
        model: "iPhone 17 Pro",
        storage: "256 GB",
        color: "Silver",
        region: "Global",
        ram: "8 GB",
      }),
    ).toBe("iPhone 17 Pro · 256 GB / Silver / Global / 8 GB");
  });

  it("skips an empty region", () => {
    expect(
      variantDescription({
        model: "Galaxy S26",
        storage: "128 GB",
        color: "Black",
        region: "",
        ram: "12 GB",
      }),
    ).toBe("Galaxy S26 · 128 GB / Black / 12 GB");
  });

  it("is only the model when every other part is empty", () => {
    expect(
      variantDescription({ model: "Nokia 105", storage: "", color: " ", region: "", ram: "" }),
    ).toBe("Nokia 105");
  });

  it("trims each part", () => {
    expect(
      variantDescription({
        model: " Pixel 10 ",
        storage: " 256 GB",
        color: "Blue ",
        region: "",
        ram: "8 GB",
      }),
    ).toBe("Pixel 10 · 256 GB / Blue / 8 GB");
  });
});
