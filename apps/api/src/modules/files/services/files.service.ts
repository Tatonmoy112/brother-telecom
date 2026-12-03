import { createHash } from "node:crypto";

import { IMAGE_MIME_TYPES, IMAGE_PURPOSES } from "@bt/contracts";
import type { ImageMimeType, ImagePurpose, Permission, UploadFileResponse } from "@bt/contracts";
import { Inject, Injectable } from "@nestjs/common";

import type { Database, Tx } from "../../../platform/db/database.js";
import { DATABASE, NEW_ID } from "../../../platform/db/db.module.js";
import type { IdGenerator } from "../../../platform/db/id-generator.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { AuditService } from "../../audit/services/audit.service.js";
import { STORAGE } from "../files.tokens.js";
import { findFile, findImage, insertImage } from "../repositories/file.repository.js";

import { ImageRefused, processImage } from "./image.js";
import type { StoragePort } from "./storage.port.js";

/** Who is uploading: the role and permissions decide what they may upload. */
type Uploader = {
  readonly id: string;
  readonly role: "owner" | "staff";
  readonly permissions: readonly Permission[];
};

/** The permission each kind of image needs (docs/09-security.md §3.2). */
const PERMISSION_FOR: Readonly<Record<ImagePurpose, Permission>> = {
  logo: "settings.manage",
  product_image: "catalog.manage",
};

/** A stored image as it is served. */
type ServedFile = { readonly bytes: Buffer; readonly mime: ImageMimeType };

const isImagePurpose = (purpose: string): purpose is ImagePurpose =>
  IMAGE_PURPOSES.some((known) => known === purpose);

const imageMime = (mime: string): ImageMimeType | undefined =>
  IMAGE_MIME_TYPES.find((known) => known === mime);

const notAnImage = (): AppError =>
  new AppError("VALIDATION_FAILED", [{ path: "file", code: "VALIDATION_FAILED" }]);

/**
 * Stored files (ADR-0014; docs/09-security.md §5, SEC-26). This part stores and serves images:
 * the shop's logo and product images. An image is checked, re-encoded, and kept under the hash
 * of its own content, so the same picture is one file however often it is uploaded.
 */
@Injectable()
export class FilesService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
    @Inject(STORAGE) private readonly storage: StoragePort,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** Checks, re-encodes and stores an uploaded image. */
  async uploadImage(
    uploader: Uploader,
    upload: { readonly purpose: ImagePurpose; readonly bytes: Buffer },
  ): Promise<UploadFileResponse> {
    const { purpose } = upload;
    if (uploader.role !== "owner" && !uploader.permissions.includes(PERMISSION_FOR[purpose])) {
      throw new AppError("FORBIDDEN");
    }
    const image = await processImage(upload.bytes, purpose).catch((error: unknown) => {
      throw error instanceof ImageRefused ? notAnImage() : error;
    });
    // The hash is of what is stored, and the stored name is the hash: the name of an uploaded
    // file is used nowhere.
    const sha256 = createHash("sha256").update(image.bytes).digest();
    const storageKey = `images/${purpose}/${sha256.toString("hex")}.${image.extension}`;

    // Stored before the transaction begins: nothing slow or external runs inside one.
    await this.storage.put(storageKey, image.bytes, image.mime).catch((error: unknown) => {
      throw new AppError("SERVICE_UNAVAILABLE", [], { cause: error });
    });

    const fileId = await this.database.transaction(async (tx) => {
      const row = { id: this.newId(), purpose, sha256, storageKey, createdBy: uploader.id };
      const stored = await insertImage(tx, { ...row, mime: image.mime, bytes: image.bytes.length });
      if (stored.isNew) {
        await this.audit.record(tx, {
          action: "file.upload",
          entityType: "file",
          entityId: stored.id,
          reference: "",
          after: { purpose, mime: image.mime, bytes: image.bytes.length },
        });
      }
      return stored.id;
    });
    return {
      fileId,
      mime: image.mime,
      bytes: image.bytes.length,
      width: image.width,
      height: image.height,
    };
  }

  /**
   * The bytes of an image, for any signed-in user. Import files are not served here: they are
   * for Owners only and get their own rule with the imports module, so until then they answer
   * like a file that does not exist (SEC-03).
   */
  async openImage(id: string): Promise<ServedFile> {
    const file = await this.database.transaction((tx) => findFile(tx, id));
    const mime = file === undefined ? undefined : imageMime(file.mime);
    if (file === undefined || mime === undefined || !isImagePurpose(file.purpose)) {
      throw new AppError("NOT_FOUND");
    }
    const bytes = await this.storage.get(file.storageKey).catch((error: unknown) => {
      throw new AppError("SERVICE_UNAVAILABLE", [], { cause: error });
    });
    if (bytes === undefined) {
      throw new AppError("NOT_FOUND");
    }
    return { bytes, mime };
  }

  /** True when the ID is that of a stored image with this purpose. For modules that refer to one. */
  async isImage(tx: Tx, id: string, purpose: ImagePurpose): Promise<boolean> {
    return (await findImage(tx, id, purpose)) !== undefined;
  }
}
