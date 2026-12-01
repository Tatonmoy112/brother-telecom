import { describe, expect, it } from "vitest";

import { app, expectRefused, insertUser, migrator, newId } from "../support/database.js";

const UNIQUE = "23505";
const CHECK = "23514";
const DENIED = "42501";
const RAISED = "P0001";

const insertFile = (
  purpose: string,
  mime: string,
  sha: Buffer,
  id = newId(),
): Promise<{ rows: { id: string }[] }> =>
  app.query<{ id: string }>(
    `insert into files (id, sha256, purpose, mime, bytes, storage_key)
     values ($1, $2, $3, $4, 1024, $5)
     on conflict (purpose, sha256) where purpose in ('logo', 'product_image') do nothing
     returning id`,
    [id, sha, purpose, mime, `files/${id}`],
  );

describe("files (document 06 §4.9)", () => {
  it("stores an image once: uploading the same image again finds the first", async () => {
    const sha = Buffer.from(newId());
    const first = await insertFile("logo", "image/png", sha);
    const second = await insertFile("logo", "image/png", sha);

    expect(first.rows).toHaveLength(1);
    expect(second.rows).toHaveLength(0);
  });

  it("allows the same bytes as a logo and as a product image", async () => {
    const sha = Buffer.from(newId());
    expect((await insertFile("logo", "image/webp", sha)).rows).toHaveLength(1);
    expect((await insertFile("product_image", "image/webp", sha)).rows).toHaveLength(1);
  });

  // A dry run and the real import of one file each keep their own copy (edge-case review DB-09).
  it("never de-duplicates import files", async () => {
    const sha = Buffer.from(newId());
    expect((await insertFile("import_source", "text/csv", sha)).rows).toHaveLength(1);
    expect((await insertFile("import_source", "text/csv", sha)).rows).toHaveLength(1);
  });

  it.each([
    ["a PDF as a logo", "logo", "application/pdf", "files_mime_ck"],
    ["a CSV as a product image", "product_image", "text/csv", "files_mime_ck"],
    ["an image as an import file", "import_source", "image/png", "files_mime_ck"],
  ])("refuses %s", async (_name, purpose, mime, constraint) => {
    await expectRefused(insertFile(purpose, mime, Buffer.from(newId())), {
      code: CHECK,
      constraint,
    });
  });

  // An unknown purpose fails the mime rule as well, and PostgreSQL reports whichever check comes
  // first by name, so only the refusal itself is asserted.
  it("refuses a purpose that does not exist", async () => {
    await expectRefused(insertFile("avatar", "image/png", Buffer.from(newId())), { code: CHECK });
  });

  it("lets only an import file be marked as removed from storage", async () => {
    const image = newId();
    const source = newId();
    await insertFile("logo", "image/png", Buffer.from(image), image);
    await insertFile("import_source", "text/csv", Buffer.from(source), source);

    await app.query(`update files set deleted_at = now() where id = $1`, [source]);
    await expectRefused(app.query(`update files set deleted_at = now() where id = $1`, [image]), {
      code: CHECK,
      constraint: "files_deleted_ck",
    });
  });

  it("is otherwise immutable for the application", async () => {
    const id = newId();
    await insertFile("logo", "image/png", Buffer.from(id), id);
    await expectRefused(
      app.query(`update files set storage_key = 'elsewhere' where id = $1`, [id]),
      {
        code: DENIED,
      },
    );
    await expectRefused(app.query(`delete from files where id = $1`, [id]), { code: DENIED });
  });
});

describe("idempotency_keys (document 06 §4.9, 08 §1.2)", () => {
  const reserve = (user: string, key: string): Promise<{ rowCount: number | null }> =>
    app.query(
      `insert into idempotency_keys (user_id, key, route, request_hash)
       values ($1, $2, 'POST /sales', '\\x01')
       on conflict (user_id, key) do nothing
       returning key`,
      [user, key],
    );

  it("reserves a key once: the second request gets no row and replays", async () => {
    const user = await insertUser();
    const key = newId();
    expect((await reserve(user, key)).rowCount).toBe(1);
    expect((await reserve(user, key)).rowCount).toBe(0);
  });

  it("treats the same key from another user as a different key", async () => {
    const key = newId();
    expect((await reserve(await insertUser(), key)).rowCount).toBe(1);
    expect((await reserve(await insertUser(), key)).rowCount).toBe(1);
  });

  it("makes a second request with the same key wait for the first, then see its row", async () => {
    const user = await insertUser();
    const key = newId();
    const first = await app.connect();
    try {
      await first.query("begin");
      await first.query(
        `insert into idempotency_keys (user_id, key, route, request_hash) values ($1, $2, 'POST /sales', '\\x01')`,
        [user, key],
      );
      const second = reserve(user, key);
      await first.query(
        `update idempotency_keys set status_code = 201, response = '{"id":"x"}' where user_id = $1 and key = $2`,
        [user, key],
      );
      await first.query("commit");

      expect((await second).rowCount).toBe(0);
    } finally {
      first.release();
    }
    const { rows } = await app.query(
      `select status_code from idempotency_keys where user_id = $1`,
      [user],
    );
    expect(rows).toEqual([{ status_code: 201 }]);
  });
});

describe("audit_log: append-only (document 06 §4.9, 09 §7)", () => {
  const insertEntry = async (occurredAt?: string): Promise<string> => {
    const id = newId();
    await app.query(
      `insert into audit_log (id, occurred_at, action, entity_type, reference, request_id, after, ip)
       values ($1, coalesce($2::timestamptz, now()), 'sale.confirm', 'sale', 'BT-01001', 'req-1',
               '{"total": 15450000}', '203.0.113.9')`,
      [id, occurredAt ?? null],
    );
    return id;
  };

  it("accepts an entry from the application", async () => {
    const id = await insertEntry();
    const { rows } = await app.query(`select action, reason from audit_log where id = $1`, [id]);
    expect(rows[0]).toEqual({ action: "sale.confirm", reason: "" });
  });

  it("sets the time itself: the application cannot backdate an entry", async () => {
    const id = await insertEntry("2001-01-01T00:00:00Z");
    const { rows } = await app.query<{ recent: boolean }>(
      `select occurred_at > now() - interval '1 minute' as recent from audit_log where id = $1`,
      [id],
    );
    expect(rows[0]?.recent).toBe(true);
  });

  it("cannot be changed or removed by the application", async () => {
    const id = await insertEntry();
    await expectRefused(app.query(`update audit_log set reason = 'x' where id = $1`, [id]), {
      code: DENIED,
    });
    await expectRefused(app.query(`delete from audit_log where id = $1`, [id]), { code: DENIED });
    await expectRefused(app.query(`truncate audit_log`), { code: DENIED });
  });

  // The schema owner holds every privilege, so for it the grants do nothing; the trigger must refuse.
  it("cannot be changed or removed by the schema owner either", async () => {
    const id = await insertEntry();
    await expectRefused(migrator.query(`update audit_log set reason = 'x' where id = $1`, [id]), {
      code: RAISED,
    });
    await expectRefused(migrator.query(`delete from audit_log where id = $1`, [id]), {
      code: RAISED,
    });
    await expectRefused(migrator.query(`truncate audit_log`), { code: RAISED });
  });

  // Edge-case review DB-06: the digest must not depend on any session setting.
  it("gives the same digest whatever the session's time zone and date style", async () => {
    await insertEntry();
    const digest = async (timeZone: string, dateStyle: string): Promise<string> => {
      const client = await app.connect();
      try {
        await client.query("begin");
        await client.query(`set local timezone = '${timeZone}'`);
        await client.query(`set local datestyle = '${dateStyle}'`);
        const { rows } = await client.query<{ digest: string }>(
          `select count(*) || ':' || encode(sha256(convert_to(coalesce(string_agg(
                    concat_ws('|', id, floor(extract(epoch from occurred_at) * 1000000)::bigint,
                              coalesce(actor_id::text, ''), action, entity_type, coalesce(entity_id::text, ''),
                              reference, reason, coalesce(before::text, ''), coalesce(after::text, ''),
                              request_id, coalesce(host(ip), '')),
                    E'\\n' order by id), ''), 'UTF8')), 'hex') as digest
             from audit_log
            where occurred_at < now() - interval '0 seconds'`,
        );
        return rows[0]?.digest ?? "";
      } finally {
        await client.query("rollback");
        client.release();
      }
    };

    // Other test files add entries while this runs, so both digests are taken from one snapshot each
    // and compared only when the row count agrees.
    const [utc, dhaka] = [
      await digest("UTC", "ISO, MDY"),
      await digest("Asia/Dhaka", "German, DMY"),
    ];
    if (utc.split(":")[0] === dhaka.split(":")[0]) {
      expect(dhaka).toBe(utc);
    }
    expect(utc).toMatch(/^\d+:[0-9a-f]{64}$/);
  });
});

describe("job_runs", () => {
  it("records a run and its outcome", async () => {
    const id = newId();
    await app.query(
      `insert into job_runs (id, job, started_at, status) values ($1, 'reconciliation', now(), 'running')`,
      [id],
    );
    const done = await app.query(
      `update job_runs set status = 'failed', finished_at = now(), detail = '{"failing":["R-04"]}' where id = $1`,
      [id],
    );
    expect(done.rowCount).toBe(1);
  });

  it.each([
    ["a job that does not exist", "'mystery', now(), 'running'", "job_runs_job_ck"],
    ["a status that does not exist", "'reconciliation', now(), 'paused'", "job_runs_status_ck"],
  ])("refuses %s", async (_name, values, constraint) => {
    await expectRefused(
      app.query(`insert into job_runs (id, job, started_at, status) values ($1, ${values})`, [
        newId(),
      ]),
      { code: CHECK, constraint },
    );
  });

  it("refuses the same primary key twice", async () => {
    const id = newId();
    const insert = (): Promise<unknown> =>
      app.query(
        `insert into job_runs (id, job, started_at, status) values ($1, 'clock_check', now(), 'succeeded')`,
        [id],
      );
    await insert();
    await expectRefused(insert(), { code: UNIQUE, constraint: "job_runs_pkey" });
  });
});
