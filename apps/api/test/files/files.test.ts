import { randomBytes } from "node:crypto";

import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { STORAGE } from "../../src/modules/files/files.tokens.js";
import { createMemoryStorage } from "../../src/modules/files/services/memory-storage.js";
import type { StoragePort } from "../../src/modules/files/services/storage.port.js";
import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { startApp } from "../support/app.js";
import { app as database, insertRow, newId } from "../support/database.js";
import {
  cookieOf,
  createEnrolledOwner,
  createUser,
  fakeHasher,
  signIn,
  signInOwner,
} from "../support/iam.js";
import { codeOf, fieldsOf, PASSWORD } from "../support/users.js";

// Image upload and serving (document 07 API-SET-06, 07; document 09 §4, §5, SEC-26; ADR-0014;
// TC-SET-08). The stored objects are kept in memory here; the S3 adapter has its own test.

const storage = createMemoryStorage();
const server = await startApp({
  overrides: [
    [PASSWORD_HASHER, fakeHasher()],
    [STORAGE, storage],
  ],
});
const FILES = "/api/v1/files";
const passwordHash = `fake$${PASSWORD}`;
const MAX_BYTES = 2 * 1024 * 1024;

/** A picture nobody else has uploaded: its pixels are random. */
const picture = (width = 24, height = 16, format: "png" | "jpeg" | "webp" = "png") =>
  sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } })
    .toFormat(format)
    .toBuffer();

const ownerCookie = async (): Promise<string> => {
  const owner = await createEnrolledOwner({ passwordHash });
  return signInOwner(server, owner, { password: PASSWORD, now: new Date() });
};

const staffCookie = async (permissions: readonly string[]): Promise<string> => {
  const staff = await createUser({ passwordHash, permissions });
  return cookieOf(await signIn(server, { login: staff.login, password: PASSWORD }));
};

type Sent = { readonly purpose?: string; readonly name?: string; readonly type?: string };

const upload = (cookie: string, bytes: Buffer, sent: Sent = {}) => {
  const request = server.http().post(FILES).set("Cookie", cookie);
  const withPurpose =
    sent.purpose === "" ? request : request.field("purpose", sent.purpose ?? "logo");
  return withPurpose.attach("file", bytes, {
    filename: sent.name ?? "picture.png",
    contentType: sent.type ?? "image/png",
  });
};

type Uploaded = { fileId: string; mime: string; bytes: number; width: number; height: number };

/** Fetches a file as the application's own pages do; `site: null` sends no `Sec-Fetch-Site`. */
const fetchFile = (cookie: string, id: string, site: string | null = "same-origin") => {
  const request = server.http().get(`${FILES}/${id}`).set("Cookie", cookie).buffer(true);
  return site === null ? request : request.set("Sec-Fetch-Site", site);
};

type Row = Record<string, unknown>;

const fileRow = async (id: string): Promise<Row | undefined> => {
  const result = await database.query<Row>("select * from files where id = $1", [id]);
  return result.rows[0];
};

describe("POST /files (API-SET-06, TC-SET-08)", () => {
  it("stores a picture and answers 201 with its ID, type and size", async () => {
    const cookie = await ownerCookie();

    const response = await upload(cookie, await picture(24, 16));

    expect(response.status).toBe(201);
    const body = response.body as Uploaded;
    expect(body).toMatchObject({ mime: "image/png", width: 24, height: 16 });
    const row = await fileRow(body.fileId);
    expect(row).toMatchObject({ purpose: "logo", mime: "image/png", bytes: body.bytes });
    expect(String(row?.["storage_key"])).toMatch(/^images\/logo\/[0-9a-f]{64}\.png$/);
    expect(String(row?.["storage_key"])).toContain((row?.["sha256"] as Buffer).toString("hex"));
    expect(await storage.get(String(row?.["storage_key"]))).toHaveLength(body.bytes);
  });

  it.each([
    ["jpeg", "image/jpeg"],
    ["webp", "image/webp"],
  ] as const)("accepts a %s", async (format, mime) => {
    const response = await upload(await ownerCookie(), await picture(20, 20, format));

    expect(response.status).toBe(201);
    expect((response.body as Uploaded).mime).toBe(mime);
  });

  it("goes by the content: a JPEG sent as picture.png with type image/png is stored as JPEG", async () => {
    const response = await upload(await ownerCookie(), await picture(20, 20, "jpeg"), {
      name: "picture.png",
      type: "image/png",
    });

    expect((response.body as Uploaded).mime).toBe("image/jpeg");
  });

  it.each([
    ["an SVG", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), "image/svg+xml"],
    ["text renamed to a picture", Buffer.from("not a picture at all"), "image/png"],
    ["a page", Buffer.from("<html><script>alert(1)</script></html>"), "image/png"],
  ])("refuses %s on the field `file`, and stores nothing", async (_name, bytes, type) => {
    const before = storage.size();

    const response = await upload(await ownerCookie(), bytes, { type });

    expect(response.status).toBe(422);
    expect(codeOf(response)).toBe("VALIDATION_FAILED");
    expect(fieldsOf(response)).toEqual(["file"]);
    expect(storage.size()).toBe(before);
  });

  it("refuses a picture of more than 4,096 pixels on a side", async () => {
    const wide = await sharp({
      create: { width: 4097, height: 4, channels: 3, background: "#123456" },
    })
      .png()
      .toBuffer();

    const response = await upload(await ownerCookie(), wide);

    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual(["file"]);
  });

  it("accepts 2 MB and refuses one byte more with 413", async () => {
    const cookie = await ownerCookie();
    const small = await picture(8, 8);
    // Bytes after the end of a picture do not stop it being read: they fill the file to its size.
    const padded = (size: number): Buffer =>
      Buffer.concat([small, randomBytes(size - small.length)]);

    const atLimit = await upload(cookie, padded(MAX_BYTES));
    const over = await upload(cookie, padded(MAX_BYTES + 1));

    expect(atLimit.status).toBe(201);
    expect(over.status).toBe(413);
    expect(codeOf(over)).toBe("PAYLOAD_TOO_LARGE");
  });

  it.each([
    ["no purpose", { purpose: "" }],
    ["a purpose that is none", { purpose: "avatar" }],
    ["the purpose of an import file", { purpose: "import_source" }],
  ])("refuses %s", async (_name, sent) => {
    const response = await upload(await ownerCookie(), await picture(), sent);

    expect(response.status).toBe(422);
  });

  it("refuses a request with no file, and one with two", async () => {
    const cookie = await ownerCookie();

    const none = await server.http().post(FILES).set("Cookie", cookie).field("purpose", "logo");
    const two = await server
      .http()
      .post(FILES)
      .set("Cookie", cookie)
      .field("purpose", "logo")
      .attach("file", await picture(), "a.png")
      .attach("file", await picture(), "b.png");

    expect(none.status).toBe(422);
    expect(fieldsOf(none)).toEqual(["file"]);
    expect(two.status).toBe(422);
  });

  it("stores the same picture once: the second upload answers with the same file", async () => {
    const cookie = await ownerCookie();
    const bytes = await picture();
    const before = storage.size();

    const first = (await upload(cookie, bytes)).body as Uploaded;
    const second = await upload(cookie, bytes, { name: "another-name.png" });

    expect(second.status).toBe(201);
    expect((second.body as Uploaded).fileId).toBe(first.fileId);
    expect(storage.size()).toBe(before + 1);
    const rows = await database.query("select 1 from files where sha256 = $1", [
      (await fileRow(first.fileId))?.["sha256"],
    ]);
    expect(rows.rowCount).toBe(1);
  });

  it("keeps a logo and a product image apart, even of the same picture", async () => {
    const cookie = await ownerCookie();
    const bytes = await picture();

    const logo = (await upload(cookie, bytes, { purpose: "logo" })).body as Uploaded;
    const product = (await upload(cookie, bytes, { purpose: "product_image" })).body as Uploaded;

    expect(product.fileId).not.toBe(logo.fileId);
    expect((await fileRow(product.fileId))?.["purpose"]).toBe("product_image");
  });

  it("uses the name of the uploaded file nowhere", async () => {
    const cookie = await ownerCookie();

    const response = await upload(cookie, await picture(), { name: "../../secret-name.png" });

    const row = await fileRow((response.body as Uploaded).fileId);
    expect(JSON.stringify([row, response.body])).not.toContain("secret-name");
    expect(server.logText()).not.toContain("secret-name");
  });

  it("is audited with the purpose, the type and the size, once for one file", async () => {
    const owner = await createEnrolledOwner({ passwordHash });
    const cookie = await signInOwner(server, owner, { password: PASSWORD, now: new Date() });
    const bytes = await picture();

    const uploaded = (await upload(cookie, bytes)).body as Uploaded;
    await upload(cookie, bytes);

    const audit = await database.query<Row>(
      "select actor_id, action, entity_type, after from audit_log where entity_id = $1",
      [uploaded.fileId],
    );
    expect(audit.rows).toEqual([
      {
        actor_id: owner.id,
        action: "file.upload",
        entity_type: "file",
        after: { purpose: "logo", mime: "image/png", bytes: uploaded.bytes },
      },
    ]);
  });
});

describe("POST /files: who may upload what (document 09 §3.2)", () => {
  it.each([
    ["settings.manage", "logo", 201],
    ["settings.manage", "product_image", 403],
    ["catalog.manage", "product_image", 201],
    ["catalog.manage", "logo", 403],
    ["sales.create", "logo", 403],
    ["sales.create", "product_image", 403],
  ])("staff with %s uploading a %s: %i", async (permission, purpose, status) => {
    const cookie = await staffCookie([permission]);

    const response = await upload(cookie, await picture(), { purpose });

    expect(response.status).toBe(status);
    if (status === 403) {
      expect(codeOf(response)).toBe("FORBIDDEN");
    }
  });

  it("needs a session and the application's own origin", async () => {
    const cookie = await ownerCookie();
    const bytes = await picture();

    const anonymous = await server
      .http()
      .post(FILES)
      .field("purpose", "logo")
      .attach("file", bytes, "a.png");
    const foreign = await server
      .rawHttp()
      .post(FILES)
      .set("Cookie", cookie)
      .set("Origin", "https://elsewhere.invalid")
      .field("purpose", "logo")
      .attach("file", bytes, "a.png");

    expect(anonymous.status).toBe(401);
    expect(foreign.status).toBe(403);
  });

  it("answers 503 and keeps no row when the storage cannot be reached", async () => {
    const down: StoragePort = {
      put: () => Promise.reject(new Error("the storage is away")),
      get: () => Promise.reject(new Error("the storage is away")),
      delete: () => Promise.reject(new Error("the storage is away")),
    };
    const broken = await startApp({
      overrides: [
        [PASSWORD_HASHER, fakeHasher()],
        [STORAGE, down],
      ],
    });
    const owner = await createEnrolledOwner({ passwordHash });
    const cookie = await signInOwner(broken, owner, { password: PASSWORD, now: new Date() });
    const before = await database.query("select 1 from files where created_by = $1", [owner.id]);

    const response = await broken
      .http()
      .post(FILES)
      .set("Cookie", cookie)
      .field("purpose", "logo")
      .attach("file", await picture(), "a.png");

    expect(response.status).toBe(503);
    expect(codeOf(response)).toBe("SERVICE_UNAVAILABLE");
    const after = await database.query("select 1 from files where created_by = $1", [owner.id]);
    expect(after.rowCount).toBe(before.rowCount);
  });
});

describe("GET /files/{id} (API-SET-07)", () => {
  it("serves the stored picture with its type, nosniff and the long private cache header", async () => {
    const cookie = await ownerCookie();
    const uploaded = (await upload(cookie, await picture(30, 20, "webp"))).body as Uploaded;

    const response = await fetchFile(cookie, uploaded.fileId);

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe("image/webp");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["cache-control"]).toBe("private, max-age=31536000, immutable");
    expect(response.headers["content-length"]).toBe(String(uploaded.bytes));
    const served = await sharp(response.body as Buffer).metadata();
    expect(served).toMatchObject({ format: "webp", width: 30, height: 20 });
  });

  it("serves the re-encoded picture, not the bytes that were sent", async () => {
    const cookie = await ownerCookie();
    const hidden = "<script>hidden-in-upload</script>";
    const sent = Buffer.concat([await picture(20, 20, "jpeg"), Buffer.from(hidden)]);
    const uploaded = (await upload(cookie, sent)).body as Uploaded;

    const response = await fetchFile(cookie, uploaded.fileId);

    expect((response.body as Buffer).includes("hidden-in-upload")).toBe(false);
    expect((response.body as Buffer).equals(sent)).toBe(false);
  });

  it("lets any signed-in user read a logo", async () => {
    const uploaded = (await upload(await ownerCookie(), await picture())).body as Uploaded;

    const response = await fetchFile(await staffCookie(["sales.create"]), uploaded.fileId);

    expect(response.status).toBe(200);
  });

  it.each([null, "cross-site", "same-site", "none"])(
    "refuses a request whose Sec-Fetch-Site is %s",
    async (site) => {
      const cookie = await ownerCookie();
      const uploaded = (await upload(cookie, await picture())).body as Uploaded;

      const response = await fetchFile(cookie, uploaded.fileId, site);

      expect(response.status).toBe(403);
      expect(response.headers["content-type"]).toMatch(/problem\+json/);
    },
  );

  it("needs a session", async () => {
    const uploaded = (await upload(await ownerCookie(), await picture())).body as Uploaded;

    const response = await server
      .http()
      .get(`${FILES}/${uploaded.fileId}`)
      .set("Sec-Fetch-Site", "same-origin");

    expect(response.status).toBe(401);
  });

  it("answers 404 for an unknown ID and 422 for what is no ID", async () => {
    const cookie = await ownerCookie();

    expect((await fetchFile(cookie, newId())).status).toBe(404);
    expect((await fetchFile(cookie, "not-an-id")).status).toBe(422);
  });

  it("answers 404 for an import file, to an Owner too: those are not served here yet", async () => {
    const cookie = await ownerCookie();
    const id = newId();
    const key = `imports/${id}.csv`;
    await storage.put(key, Buffer.from("imei,model\n"), "text/csv");
    await insertRow("files", {
      id,
      sha256: randomBytes(32),
      purpose: "import_source",
      mime: "text/csv",
      bytes: 11,
      storage_key: key,
    });

    const response = await fetchFile(cookie, id);

    expect(response.status).toBe(404);
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("answers 404 when the row is there and the stored object is not", async () => {
    const cookie = await ownerCookie();
    const uploaded = (await upload(cookie, await picture())).body as Uploaded;
    await storage.delete(String((await fileRow(uploaded.fileId))?.["storage_key"]));

    const response = await fetchFile(cookie, uploaded.fileId);

    expect(response.status).toBe(404);
  });
});
