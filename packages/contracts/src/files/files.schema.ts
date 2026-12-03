import { z } from "zod";

import { idSchema } from "../primitives/id.schema.js";

// File upload (document 07, API-SET-06; docs/09-security.md §5, SEC-26). Only images are
// uploaded through this endpoint; import files have their own.

/** What an uploaded image is for. It decides who may upload it and who may read it. */
export const IMAGE_PURPOSES = ["logo", "product_image"] as const;

export type ImagePurpose = (typeof IMAGE_PURPOSES)[number];

/** The types an image is stored and served as. Found from its content, never from its name. */
export const IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export type ImageMimeType = (typeof IMAGE_MIME_TYPES)[number];

/** The text fields that come with the file in `POST /files`. */
export const uploadFileFieldsSchema = z.strictObject({
  purpose: z.enum(IMAGE_PURPOSES),
});

/** The answer of `POST /files`: the stored, re-encoded image. */
export const uploadFileResponseSchema = z.strictObject({
  fileId: idSchema,
  mime: z.enum(IMAGE_MIME_TYPES),
  bytes: z.int().min(1),
  width: z.int().min(1),
  height: z.int().min(1),
});

export type UploadFileResponse = z.infer<typeof uploadFileResponseSchema>;
