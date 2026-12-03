import type { ImageMimeType, ImagePurpose } from "@bt/contracts";
import sharp from "sharp";
import type { Sharp } from "sharp";

// The rules of an uploaded image (docs/09-security.md §5, SEC-26; ADR-0014). What comes in is
// whatever a browser sent; what goes out is a picture this server made itself: decoded, and
// encoded again without anything that is not picture data.

/** The most pixels a picture may have on one side. */
const MAX_SIDE = 4096;
/** A logo is printed on an invoice and shown in a header: it needs no more than this on a side. */
const LOGO_MAX_SIDE = 1024;

type Refusal = "not_an_image" | "too_many_pixels" | "animated";

/** The upload is not a picture this application stores. */
export class ImageRefused extends Error {
  override readonly name = "ImageRefused";

  constructor(readonly reason: Refusal) {
    super(reason);
  }
}

const FORMATS = {
  png: { mime: "image/png", extension: "png" },
  jpeg: { mime: "image/jpeg", extension: "jpg" },
  webp: { mime: "image/webp", extension: "webp" },
} as const satisfies Record<string, { mime: ImageMimeType; extension: string }>;

type Format = keyof typeof FORMATS;

const isFormat = (format: string | undefined): format is Format =>
  format !== undefined && format in FORMATS;

export type ProcessedImage = {
  /** The re-encoded picture: this, and never the upload, is stored and served. */
  readonly bytes: Buffer;
  readonly mime: ImageMimeType;
  readonly extension: string;
  readonly width: number;
  readonly height: number;
};

/** The decoder, told to stop at the pixel limit and to count every frame of an animation. */
const open = (input: Buffer): Sharp =>
  sharp(input, { limitInputPixels: MAX_SIDE * MAX_SIDE, animated: true, failOn: "error" });

/** What the header says the upload is. Reading it decodes no pixels. */
const formatOf = async (input: Buffer): Promise<Format> => {
  // An empty upload makes the decoder throw at once, anything else it cannot read when asked.
  const metadata = await Promise.resolve()
    .then(() => open(input).metadata())
    .catch(() => undefined);
  // The type is found from the content: an SVG, a GIF or a renamed file is not among the three.
  if (metadata === undefined || !isFormat(metadata.format)) {
    throw new ImageRefused("not_an_image");
  }
  if ((metadata.pages ?? 1) > 1) {
    throw new ImageRefused("animated");
  }
  // For an animation `height` counts every frame; a single picture has only its own.
  if (metadata.width > MAX_SIDE || metadata.height > MAX_SIDE) {
    throw new ImageRefused("too_many_pixels");
  }
  return metadata.format;
};

/**
 * Checks an upload and makes the picture that is stored: the same format, upright, without
 * metadata, and for a logo no larger than it needs to be. Throws `ImageRefused` otherwise.
 */
export const processImage = async (
  input: Buffer,
  purpose: ImagePurpose,
): Promise<ProcessedImage> => {
  const format = await formatOf(input);
  // Turned as the camera's note says, which is then dropped with the rest of the metadata.
  const upright = open(input).rotate();
  const sized =
    purpose === "logo"
      ? upright.resize({
          width: LOGO_MAX_SIDE,
          height: LOGO_MAX_SIDE,
          fit: "inside",
          withoutEnlargement: true,
        })
      : upright;
  const { data, info } = await sized
    .toFormat(format)
    .toBuffer({ resolveWithObject: true })
    .catch(() => {
      // The header was that of a picture; the rest was not, or was cut off.
      throw new ImageRefused("not_an_image");
    });
  return { bytes: data, ...FORMATS[format], width: info.width, height: info.height };
};
