import type { Response } from "supertest";

import type { TestApp } from "./app.js";
import { newId } from "./database.js";

// Helpers for the tests of user management (API-AUTH-05 to 09 and 17).

export const USERS = "/api/v1/users";

/** The password of every acting user in these tests. */
export const PASSWORD = "the green rickshaw waits";

/** A temporary password the password rule accepts. */
export const TEMPORARY = "a-brand-new-Temp-41";

type Body = Readonly<Record<string, unknown>>;

/** The user-management routes, called with one user's session cookie. */
export const userRoutes = (
  server: TestApp,
  cookie: string,
): {
  list: (query?: string) => Promise<Response>;
  create: (body: Body, key?: string) => Promise<Response>;
  edit: (id: string, version: number | undefined, body: Body) => Promise<Response>;
  resetPassword: (id: string, body: Body) => Promise<Response>;
  release: (id: string, body: Body) => Promise<Response>;
  resetTotp: (id: string, body: Body) => Promise<Response>;
} => {
  const post = (path: string, body: Body): Promise<Response> =>
    server.http().post(`${USERS}${path}`).set("Cookie", cookie).send(body).then();
  return {
    list: (query = "") => server.http().get(`${USERS}${query}`).set("Cookie", cookie).then(),
    create: (body, key = newId()) =>
      server.http().post(USERS).set("Cookie", cookie).set("Idempotency-Key", key).send(body).then(),
    edit: (id, version, body) => {
      const request = server.http().patch(`${USERS}/${id}`).set("Cookie", cookie);
      return (version === undefined ? request : request.set("If-Match", `"${String(version)}"`))
        .send(body)
        .then();
    },
    resetPassword: (id, body) => post(`/${id}/reset-password`, body),
    release: (id, body) => post(`/${id}/release`, body),
    resetTotp: (id, body) => post(`/${id}/reset-totp`, body),
  };
};

/** The body that creates a staff user with a login name no other test uses. */
export const newUserBody = (change: Body = {}): Record<string, unknown> => ({
  name: "Rahim Uddin",
  login: `new.${newId().slice(-12)}`,
  role: "staff",
  temporaryPassword: TEMPORARY,
  currentPassword: PASSWORD,
  ...change,
});

export const codeOf = (response: Response): unknown => (response.body as { code?: unknown }).code;

/** The fields a refusal names. */
export const fieldsOf = (response: Response): string[] =>
  ((response.body as { errors?: { path: string }[] }).errors ?? []).map((error) => error.path);
