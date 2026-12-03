# ADR-0014: File storage

**Status:** Accepted (2026-11-29)

## Context

The demo handles two kinds of image:

- **Shop logo.** Uploaded in Settings as PNG or JPEG up to 350 KB and stored as a base64 data URL inside the settings object (`src/features/settings.tsx`). The whole data URL is then copied into **every sale's** invoice snapshot (`src/domain/engine.ts`, sale branch), so each invoice carries its own copy.
- **Product model image.** A free-text URL field (`Model.image` in `src/domain/types.ts`), pointing at whatever external site the Owner pasted.

Neither survives production: base64 in rows bloats `sales` and every query that touches it, and external image URLs break, change, or leak which pages staff are viewing to a third party. The old spec also lists purchase attachments as a possible later feature, so the mechanism should not be image-only.

## Decision

- Binary files are stored in **S3-compatible object storage**, accessed only through a `StoragePort` interface in the `files` module (`put`, `get`, `delete`, `signedUrl`). The production adapter targets any S3-compatible service; development and tests use a local S3 mock container or a filesystem adapter.
- Table `files (id, sha256, mime, bytes, storage_key, created_at, created_by)` with `UNIQUE(sha256)`. Uploading identical content returns the existing row.
- Files are **immutable**. Replacing a logo creates a new `files` row; nothing is overwritten.
- References:
  - `business_settings.logo_file_id`
  - `models.image_file_id`
  - the sale's business snapshot stores `logo_file_id`, so an old invoice keeps showing the logo that was current when it was issued, without a copy of the bytes.
- **Upload rules.** `POST /files` (multipart), requires `settings.manage` for logos and `catalog.manage` for product images. Accepted types: PNG, JPEG, WebP. Maximum 2 MB. The type is detected from content, not from the extension. Images are decoded and re-encoded on upload (strips metadata and anything that is not image data) and logos are downscaled to a sensible maximum dimension.
- **Serving.** `GET /files/:id` streams the file through the API for authenticated users, with long-lived immutable cache headers (the ID never points to different content). The bucket is private; nothing is publicly listable.
- Files are not deleted while any row references them. Unreferenced files older than 30 days are removed by a scheduled job.
- The bucket is included in the backup plan (ADR-0015).

## Consequences

**Good**
- `sales` rows stay small; the demo's per-invoice logo copy (up to 350 KB each) is gone.
- Old invoices render with their original logo indefinitely.
- Product images no longer depend on other people's websites.
- Adding purchase attachments later needs one new foreign key, not a new mechanism.
- Stateless API containers: no files on the VM's disk to lose on redeploy.

**Bad**
- One more service to provision, secure and back up. `[ASSUMED Q-21]`
- Serving through the API adds a hop compared with public URLs; acceptable for a handful of small images, and caching makes repeat loads free.
- Invoice PDF generation in the browser must fetch the logo before rendering (ADR-0013).
- Re-encoding on upload needs an image library (sharp) in the API image.

## Alternatives considered

- **Keep base64 in the database, as the demo.** Rejected: row bloat and duplication on every sale.
- **`BYTEA` column in PostgreSQL.** Workable at this size and simplest to back up. Rejected because it inflates database backups and point-in-time-recovery storage with unchanging bytes, and the port makes object storage no harder to use.
- **Files on the VM's disk.** Rejected: lost on rebuild unless separately backed up, and ties the API to one machine.
- **Keep external image URLs for products.** Rejected: unreliable and a privacy leak.
- **Public bucket with direct URLs.** Rejected: nothing here needs to be public, and private-by-default avoids mistakes when attachments arrive.

## Related

- ADR-0002, ADR-0013, ADR-0015
- Documents 06 (`files`), 07 (upload endpoint), 09 (upload validation), 11
- FR-SET and FR-CAT requirements; Q-21

## Amendment, 2026-11-30: file purposes

The `files` table carries a `purpose`. Logo and product images are readable by any signed-in user and may be cached privately as immutable. Import source files and error reports are readable only by an Owner after step-up, are never cached, are downloaded as attachments with generated names, and are deleted 30 days after the import. This closes SEC-03, where any signed-in user could have fetched an import file by its ID. Images are limited to 4,096 pixels on a side and a single frame.

## Amendment, 2026-12-03: as built

- The storage port has `put`, `get` and `delete`. `signedUrl` is not built: every file is served through the API, so nothing needs a signed address.
- An image is unique for each purpose and content hash (`files_image_sha_uq`), not by hash alone: the same picture may be a logo and a product image.
- "A sensible maximum dimension" for a logo is 1,024 pixels on its longer side. An image keeps its format.
- The local development double is the S3 mock container; the tests use storage in memory and test the S3 adapter against the mock. There is no filesystem adapter.
- The job that removes unreferenced files is not built yet.
