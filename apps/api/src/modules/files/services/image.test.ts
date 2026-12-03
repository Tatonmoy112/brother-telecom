import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { ImageRefused, processImage } from "./image.js";

// The rules of an uploaded image (docs/09-security.md §5, SEC-26; TC-SET-08). Every picture here
// is made by the test itself; no picture file is kept in the repository.

type Format = "png" | "jpeg" | "webp" | "gif";

type Colour = { readonly r: number; readonly g: number; readonly b: number };
const RED: Colour = { r: 200, g: 30, b: 30 };
const BLUE: Colour = { r: 30, g: 30, b: 200 };

const picture = (
  width: number,
  height: number,
  format: Format = "png",
  background: Colour = RED,
): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background } })
    .toFormat(format)
    .toBuffer();

const animated = async (format: "webp" | "gif"): Promise<Buffer> => {
  // Two frames that differ: an encoder may keep two equal ones as a single picture.
  const frames = [await picture(8, 8, "png", RED), await picture(8, 8, "png", BLUE)];
  return sharp(frames, { join: { animated: true } })
    .toFormat(format)
    .toBuffer();
};

const refusal = async (bytes: Buffer, purpose: "logo" | "product_image" = "logo") =>
  processImage(bytes, purpose).then(
    () => "accepted",
    (error: unknown) => (error instanceof ImageRefused ? error.reason : `other: ${String(error)}`),
  );

describe("processImage: what is accepted", () => {
  it.each([
    ["png", "image/png", "png"],
    ["jpeg", "image/jpeg", "jpg"],
    ["webp", "image/webp", "webp"],
  ] as const)(
    "accepts a %s and gives it back in its own format",
    async (format, mime, extension) => {
      const processed = await processImage(await picture(40, 30, format), "product_image");

      expect(processed).toMatchObject({ mime, extension, width: 40, height: 30 });
      expect((await sharp(processed.bytes).metadata()).format).toBe(format);
    },
  );

  it("goes by what the bytes are, whatever the file was called", async () => {
    // Nothing but the bytes is given to the rule: a name or a declared type cannot mislead it.
    const processed = await processImage(await picture(10, 10, "jpeg"), "logo");

    expect(processed.mime).toBe("image/jpeg");
  });

  it("accepts 4,096 pixels on a side, and one more on either side is refused", async () => {
    expect(await refusal(await picture(4096, 8), "product_image")).toBe("accepted");
    expect(await refusal(await picture(8, 4096), "product_image")).toBe("accepted");
    expect(await refusal(await picture(4097, 8), "product_image")).toBe("too_many_pixels");
    expect(await refusal(await picture(8, 4097), "product_image")).toBe("too_many_pixels");
  });

  it("gives the same bytes for the same picture, so it is stored once", async () => {
    const original = await picture(20, 20);

    const first = await processImage(original, "logo");
    const second = await processImage(original, "logo");

    expect(first.bytes.equals(second.bytes)).toBe(true);
  });
});

describe("processImage: what is refused", () => {
  it.each([
    ["an SVG", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>')],
    ["a PDF", Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n")],
    ["plain text", Buffer.from("this is not a picture")],
    ["a page", Buffer.from("<!doctype html><script>alert(1)</script>")],
    ["nothing", Buffer.alloc(0)],
  ])("refuses %s as not an image", async (_name, bytes) => {
    expect(await refusal(bytes)).toBe("not_an_image");
  });

  it("refuses a GIF, also a still one", async () => {
    expect(await refusal(await picture(8, 8, "gif"))).toBe("not_an_image");
  });

  it("refuses a picture that is cut off", async () => {
    const whole = await picture(200, 200, "jpeg");

    expect(await refusal(whole.subarray(0, Math.floor(whole.length / 2)))).toBe("not_an_image");
  });

  it.each(["webp", "gif"] as const)("refuses an animated %s", async (format) => {
    const outcome = await refusal(await animated(format));

    expect(["animated", "not_an_image"]).toContain(outcome);
    expect(outcome).not.toBe("accepted");
  });

  it("refuses an animated WebP as animated", async () => {
    expect(await refusal(await animated("webp"))).toBe("animated");
  });

  it("refuses a picture whose header claims a huge size, without decoding it", async () => {
    const png = Buffer.from(await picture(1, 1));
    // The width and the height of a PNG are the eight bytes after "IHDR".
    png.writeUInt32BE(60_000, 16);
    png.writeUInt32BE(60_000, 20);
    const started = Date.now();

    const outcome = await refusal(png);

    expect(outcome).not.toBe("accepted");
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe("processImage: re-encoding", () => {
  it("removes what a camera or an editor wrote beside the picture", async () => {
    const withData = await sharp(await picture(30, 30, "jpeg"))
      .withExif({ IFD0: { Copyright: "Invented Owner", Artist: "Invented Artist" } })
      .jpeg()
      .toBuffer();
    expect((await sharp(withData).metadata()).exif).toBeDefined();

    const processed = await processImage(withData, "product_image");

    expect((await sharp(processed.bytes).metadata()).exif).toBeUndefined();
    expect(processed.bytes.includes("Invented Owner")).toBe(false);
  });

  it("removes anything added after the end of the picture", async () => {
    const hidden = "<script>fetch('https://example.invalid')</script>";
    const polyglot = Buffer.concat([await picture(30, 30, "jpeg"), Buffer.from(hidden)]);

    const processed = await processImage(polyglot, "logo");

    expect(processed.bytes.includes("script")).toBe(false);
    expect(processed.bytes.includes("example.invalid")).toBe(false);
  });

  it("turns a sideways photo upright", async () => {
    // Orientation 6: the camera was held on its side; the picture is stored lying down.
    const sideways = await sharp(await picture(40, 20, "jpeg"))
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();

    const processed = await processImage(sideways, "product_image");

    expect(processed).toMatchObject({ width: 20, height: 40 });
    expect((await sharp(processed.bytes).metadata()).orientation).toBeUndefined();
  });

  it("scales a large logo down to 1,024 pixels on its longer side, and no product image", async () => {
    const large = await picture(3000, 1500);

    const logo = await processImage(large, "logo");
    const product = await processImage(large, "product_image");

    expect(logo).toMatchObject({ width: 1024, height: 512 });
    expect(product).toMatchObject({ width: 3000, height: 1500 });
  });

  it("never makes a small logo larger", async () => {
    expect(await processImage(await picture(64, 32), "logo")).toMatchObject({
      width: 64,
      height: 32,
    });
  });
});
