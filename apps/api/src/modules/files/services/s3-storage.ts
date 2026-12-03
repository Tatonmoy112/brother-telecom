import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";

import type { Config } from "../../../platform/config/config.js";

import type { StoragePort } from "./storage.port.js";

// The storage port on an S3-compatible service (ADR-0014). The bucket is private; objects are
// read and written only by the API, with the credentials of the configuration.

type Settings = {
  /**
   * True on a developer's machine and in tests: a missing bucket is created at the first write.
   * In production the bucket is part of the installation and is never created from here.
   */
  readonly canCreateBucket: boolean;
};

/** A request that gets no answer in this time has failed: an upload must not hang on the storage. */
const TIMEOUT_MS = 10_000;
/** The first try and one more. */
const ATTEMPTS = 2;

const isMissing = (error: unknown): boolean =>
  error instanceof S3ServiceException &&
  (error.name === "NoSuchKey" || error.name === "NotFound" || error.name === "NoSuchBucket");

export const createS3Storage = (config: Config["storage"], settings: Settings): StoragePort => {
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    // The address is the endpoint with the bucket as its first path part, as every
    // S3-compatible service and the local mock accept.
    forcePathStyle: true,
    maxAttempts: ATTEMPTS,
  });
  const Bucket = config.bucket;
  /** Each request gets its own time limit. */
  const inTime = (): { abortSignal: AbortSignal } => ({
    abortSignal: AbortSignal.timeout(TIMEOUT_MS),
  });

  /** Looked at once, at the first write; a failure is tried again at the next. */
  let bucketReady: Promise<void> | undefined;
  const ensureBucket = async (): Promise<void> => {
    if (!settings.canCreateBucket) {
      return;
    }
    bucketReady ??= client
      .send(new HeadBucketCommand({ Bucket }), inTime())
      .then(() => undefined)
      .catch(async (error: unknown) => {
        if (!isMissing(error)) {
          throw error;
        }
        await client.send(new CreateBucketCommand({ Bucket }), inTime());
      })
      .catch((error: unknown) => {
        bucketReady = undefined;
        throw error;
      });
    await bucketReady;
  };

  return {
    put: async (key, bytes, mime) => {
      await ensureBucket();
      const put = new PutObjectCommand({ Bucket, Key: key, Body: bytes, ContentType: mime });
      await client.send(put, inTime());
    },
    get: async (key) => {
      try {
        const found = await client.send(new GetObjectCommand({ Bucket, Key: key }), inTime());
        const bytes = await found.Body?.transformToByteArray();
        return bytes === undefined ? undefined : Buffer.from(bytes);
      } catch (error) {
        if (isMissing(error)) {
          return undefined;
        }
        throw error;
      }
    },
    delete: async (key) => {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }), inTime());
    },
  };
};
