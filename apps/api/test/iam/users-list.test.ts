import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { startApp } from "../support/app.js";
import { unique } from "../support/database.js";
import {
  cookieOf,
  createEnrolledOwner,
  createUser,
  fakeHasher,
  signIn,
  signInOwner,
} from "../support/iam.js";
import { codeOf, PASSWORD, USERS, userRoutes } from "../support/users.js";

// GET /users (API-AUTH-05; SRS FR-AUTH-006): the list behind Settings → Users. It shows what an
// Owner needs to manage accounts and nothing that could be used to sign in as one of them.

const server = await startApp({ overrides: [[PASSWORD_HASHER, fakeHasher()]] });
const passwordHash = `fake$${PASSWORD}`;

const ownerCookie = async (): Promise<string> => {
  const owner = await createEnrolledOwner({ passwordHash });
  return signInOwner(server, owner, { password: PASSWORD, now: new Date() });
};

type Item = Record<string, unknown>;
type Page = { items: Item[]; page: number; pageSize: number; total: number; summary: unknown };

/** A word no other test uses, to find this test's users among everyone's. */
const marker = (): string => `Zq${unique()}`;

describe("GET /users (API-AUTH-05)", () => {
  it("lists users with what the Users screen shows, and a total", async () => {
    const word = marker();
    const staff = await createUser({ passwordHash, name: `${word} Seller` });
    const routes = userRoutes(server, await ownerCookie());

    const response = await routes.list(`?q=${word}`);
    const page = response.body as Page;

    expect(response.status).toBe(200);
    expect(page).toMatchObject({ page: 1, pageSize: 25, total: 1, summary: {} });
    expect(page.items).toEqual([
      {
        id: staff.id,
        name: `${word} Seller`,
        login: staff.login,
        role: "staff",
        isActive: true,
        allowPurchaseEntry: false,
        mustChangePassword: false,
        isPaused: false,
        hasSecondFactor: false,
        lastLoginAt: null,
        version: 1,
      },
    ]);
  });

  it("shows purchase entry, a pause, an inactive account, an authenticator and the last sign-in", async () => {
    const word = marker();
    await createUser({
      passwordHash,
      name: `${word} A`,
      permissions: ["sales.create", "purchase.create"],
      isActive: false,
      mustChangePassword: true,
      row: { paused_until: new Date(Date.now() + 600_000) },
    });
    await createUser({
      passwordHash,
      name: `${word} B`,
      row: { paused_until: new Date(Date.now() - 1000) },
    });
    const owner = await createEnrolledOwner({ passwordHash, name: `${word} C` });
    const routes = userRoutes(
      server,
      await signInOwner(server, owner, { password: PASSWORD, now: new Date() }),
    );

    const page = (await routes.list(`?q=${word}&sort=name`)).body as Page;

    expect(page.items).toMatchObject([
      { allowPurchaseEntry: true, isPaused: true, isActive: false, mustChangePassword: true },
      { allowPurchaseEntry: false, isPaused: false, isActive: true, hasSecondFactor: false },
      { role: "owner", hasSecondFactor: true, allowPurchaseEntry: false },
    ]);
    expect(Date.parse(String(page.items[2]?.["lastLoginAt"]))).toBeGreaterThan(Date.now() - 60_000);
  });

  it("gives nothing that could sign in as a user", async () => {
    const word = marker();
    await createUser({ passwordHash, name: `${word} Seller` });
    await createEnrolledOwner({ passwordHash, name: `${word} Owner` });
    const routes = userRoutes(server, await ownerCookie());

    const text = JSON.stringify((await routes.list(`?q=${word}`)).body).toLowerCase();

    for (const forbidden of ["fake$", "password_hash", "passwordhash", "secret", "token", "code"]) {
      expect(text, forbidden).not.toContain(forbidden);
    }
  });

  it("is for users.manage: staff are refused, and a session is needed", async () => {
    const staff = await createUser({ passwordHash });
    const cookie = cookieOf(await signIn(server, { login: staff.login, password: PASSWORD }));

    const refused = await userRoutes(server, cookie).list();

    expect(refused.status).toBe(403);
    expect(codeOf(refused)).toBe("FORBIDDEN");
    expect((await server.http().get(USERS)).status).toBe(401);
  });

  it("is given by the permission, not by the role", async () => {
    const manager = await createUser({ passwordHash, permissions: ["users.manage"] });
    const cookie = cookieOf(await signIn(server, { login: manager.login, password: PASSWORD }));

    expect((await userRoutes(server, cookie).list("?pageSize=1")).status).toBe(200);
  });

  it("searches the name and the login, and takes % as a plain character", async () => {
    const word = marker();
    await createUser({ passwordHash, name: `${word} Seller` });
    await createUser({ passwordHash, name: "Another", login: `${word}.login`.toLowerCase() });
    const routes = userRoutes(server, await ownerCookie());

    expect(((await routes.list(`?q=${word.toLowerCase()}`)).body as Page).total).toBe(2);
    expect(((await routes.list(`?q=${word}%25`)).body as Page).total).toBe(0);
    expect(((await routes.list(`?q=${word}_`)).body as Page).total).toBe(0);
  });

  it("sorts by name or login, either way, and pages", async () => {
    const word = marker();
    const logins = [`a.${word}`, `b.${word}`, `c.${word}`].map((login) => login.toLowerCase());
    await createUser({ passwordHash, name: `${word} 2`, login: logins[0] ?? "" });
    await createUser({ passwordHash, name: `${word} 3`, login: logins[1] ?? "" });
    await createUser({ passwordHash, name: `${word} 1`, login: logins[2] ?? "" });
    const routes = userRoutes(server, await ownerCookie());
    const loginsOf = async (query: string): Promise<unknown[]> =>
      ((await routes.list(`?q=${word}${query}`)).body as Page).items.map((item) => item["login"]);

    expect(await loginsOf("&sort=login")).toEqual(logins);
    expect(await loginsOf("&sort=-login")).toEqual([...logins].reverse());
    expect(await loginsOf("&sort=name")).toEqual([logins[2], logins[0], logins[1]]);
    expect(await loginsOf("")).toEqual([logins[2], logins[0], logins[1]]);
    expect(await loginsOf("&sort=login&pageSize=2&page=2")).toEqual([logins[2]]);

    const beyond = (await routes.list(`?q=${word}&page=9`)).body as Page;
    expect(beyond).toMatchObject({ items: [], total: 3, page: 9 });
  });

  it.each(["?sort=passwordHash", "?sort=role", "?role=owner", "?page=0", "?pageSize=101"])(
    "refuses %s",
    async (query) => {
      const response = await userRoutes(server, await ownerCookie()).list(query);

      expect(response.status).toBe(422);
    },
  );
});
