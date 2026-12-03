import { describe, expect, it } from "vitest";

import {
  IMAGE_PURPOSES,
  uploadFileFieldsSchema,
  uploadFileResponseSchema,
} from "./files.schema.js";

const UPLOADED = {
  fileId: "0190a1b2-0000-7000-8000-000000000001",
  mime: "image/png",
  bytes: 1234,
  width: 64,
  height: 32,
};

describe("uploadFileFieldsSchema (API-SET-06)", () => {
  it("accepts the two purposes an image can have", () => {
    expect(IMAGE_PURPOSES).toEqual(["logo", "product_image"]);
    for (const purpose of IMAGE_PURPOSES) {
      expect(uploadFileFieldsSchema.parse({ purpose })).toEqual({ purpose });
    }
  });

  it.each([
    ["no purpose", {}],
    ["a purpose that is none", { purpose: "avatar" }],
    ["the purpose of an import file", { purpose: "import_source" }],
    ["a file name", { purpose: "logo", name: "logo.png" }],
  ])("refuses %s", (_name, fields) => {
    expect(uploadFileFieldsSchema.safeParse(fields).success).toBe(false);
  });
});

describe("uploadFileResponseSchema", () => {
  it("accepts the stored file's ID, type and size", () => {
    expect(uploadFileResponseSchema.parse(UPLOADED)).toEqual(UPLOADED);
  });

  it.each([
    ["a type that is no image", { mime: "image/svg+xml" }],
    ["no bytes", { bytes: 0 }],
    ["a width of zero", { width: 0 }],
    ["the name it is stored under", { storageKey: "images/logo/x.png" }],
  ])("refuses %s", (_name, change) => {
    expect(uploadFileResponseSchema.safeParse({ ...UPLOADED, ...change }).success).toBe(false);
  });
});
