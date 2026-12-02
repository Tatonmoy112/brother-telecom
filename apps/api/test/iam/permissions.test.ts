import { PERMISSIONS } from "@bt/contracts";
import type { Permission } from "@bt/contracts";
import { Controller, Get, Post } from "@nestjs/common";
import type { Type } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import {
  OwnerOnly,
  Public,
  Requires,
  SignedIn,
} from "../../src/platform/access/route-access.decorators.js";
import { startApp } from "../support/app.js";
import { app as database } from "../support/database.js";
import {
  cookieOf,
  createEnrolledOwner,
  createUser,
  fakeHasher,
  newAddress,
  signIn,
  signInOwner,
} from "../support/iam.js";
import type { TestUser } from "../support/iam.js";

// Document 09 §3.1 and §3.5 layer 2, document 08 §6.3 (TC-AUTH-07): every route declares who may
// use it, and the permission guard holds everyone else out. The routes here stand in for the
// routes of the modules to come: one that reads and one that writes for each permission.

const controllerFor = (permission: Permission): Type => {
  @Controller(`needs/${permission}`)
  class NeedsController {
    @Get()
    @Requires(permission)
    read(): { reached: string } {
      return { reached: permission };
    }

    @Post()
    @Requires(permission)
    write(): { reached: string } {
      return { reached: permission };
    }
  }
  return NeedsController;
};

@Controller("role")
class RoleController {
  @Get("owner")
  @OwnerOnly()
  ownerRead(): { reached: string } {
    return { reached: "owner" };
  }

  @Post("owner")
  @OwnerOnly()
  ownerWrite(): { reached: string } {
    return { reached: "owner" };
  }

  @Get("anyone")
  @SignedIn()
  anyone(): { reached: string } {
    return { reached: "anyone" };
  }
}

const PASSWORD = "the green rickshaw waits";
const options = { overrides: [[PASSWORD_HASHER, fakeHasher()]] as const };
const server = await startApp({
  controllers: [...PERMISSIONS.map(controllerFor), RoleController],
  ...options,
});

type Signed = { readonly user: TestUser; readonly cookie: string };

const staff = async (permissions: readonly string[] = ["sales.create"]): Promise<Signed> => {
  const user = await createUser({ passwordHash: `fake$${PASSWORD}`, permissions });
  return {
    user,
    cookie: cookieOf(await signIn(server, { login: user.login, password: PASSWORD })),
  };
};

const owner = async (): Promise<Signed> => {
  const user = await createEnrolledOwner({ passwordHash: `fake$${PASSWORD}` });
  return { user, cookie: await signInOwner(server, user, { password: PASSWORD, now: new Date() }) };
};

const read = async (path: string, cookie: string): Promise<number> =>
  (await server.http().get(`/api/v1/${path}`).set("Cookie", cookie)).status;

const eventsFor = async (userId: string): Promise<{ kind: string; detail: unknown }[]> => {
  const result = await database.query<{ kind: string; detail: unknown }>(
    "select kind, detail from security_events where user_id = $1 and kind = 'forbidden'",
    [userId],
  );
  return result.rows;
};

describe("the permission guard (TC-AUTH-07)", () => {
  it("lets an Owner through every permission and every Owner-only route", async () => {
    const { cookie } = await owner();

    for (const permission of PERMISSIONS) {
      expect(await read(`needs/${permission}`, cookie), permission).toBe(200);
    }
    expect(await read("role/owner", cookie)).toBe(200);
    expect(await read("role/anyone", cookie)).toBe(200);
  });

  it("lets staff use what their permissions allow, and nothing else", async () => {
    const { cookie } = await staff(["sales.create"]);

    for (const permission of PERMISSIONS) {
      expect(await read(`needs/${permission}`, cookie), permission).toBe(
        permission === "sales.create" ? 200 : 403,
      );
    }
    expect(await read("role/anyone", cookie)).toBe(200);
  });

  it.each(PERMISSIONS)(
    "refuses %s to staff who hold every permission but that one",
    async (missing) => {
      const { cookie } = await staff(PERMISSIONS.filter((permission) => permission !== missing));

      expect(await read(`needs/${missing}`, cookie)).toBe(403);
      for (const held of PERMISSIONS.filter((permission) => permission !== missing)) {
        expect(await read(`needs/${held}`, cookie), held).toBe(200);
      }
    },
  );

  it("reads the permissions on every request: a grant and a withdrawal count at once", async () => {
    const { user, cookie } = await staff(["sales.create"]);
    expect(await read("needs/purchase.create", cookie)).toBe(403);

    await database.query(
      "insert into user_permissions (user_id, permission) values ($1, 'purchase.create')",
      [user.id],
    );
    expect(await read("needs/purchase.create", cookie)).toBe(200);

    await database.query("delete from user_permissions where user_id = $1", [user.id]);
    expect(await read("needs/purchase.create", cookie)).toBe(403);
    expect(await read("needs/sales.create", cookie)).toBe(403);
  });

  it("keeps Owner-only routes from staff who hold every permission there is (SEC-12)", async () => {
    const { cookie } = await staff(PERMISSIONS);

    expect(await read("role/owner", cookie)).toBe(403);
  });

  it("answers FORBIDDEN without saying what was missing", async () => {
    const { cookie } = await staff();

    const response = await server.http().get("/api/v1/needs/cost.view").set("Cookie", cookie);

    expect(response.status).toBe(403);
    expect((response.body as { code: string }).code).toBe("FORBIDDEN");
    expect(JSON.stringify(response.body)).not.toContain("cost.view");
  });

  it("asks for a session before it says anything about permissions", async () => {
    const response = await server.http().get("/api/v1/needs/users.manage");

    expect(response.status).toBe(401);
    expect((response.body as { code: string }).code).toBe("AUTH_REQUIRED");
    expect((await server.http().get("/api/v1/role/owner")).status).toBe(401);
  });

  it("records a refused change as a security event, with the route and nothing of the body", async () => {
    const { user, cookie } = await staff();

    const response = await server
      .http()
      .post("/api/v1/needs/users.manage?token=secret-query-value")
      .set("Cookie", cookie)
      .set("X-Forwarded-For", newAddress())
      .send({ password: "secret-body-value" });

    expect(response.status).toBe(403);
    const events = await eventsFor(user.id);
    expect(events).toEqual([
      {
        kind: "forbidden",
        detail: { reason: "permission", method: "POST", route: "/api/v1/needs/users.manage" },
      },
    ]);
  });

  it("records nothing for a refused read", async () => {
    const { user, cookie } = await staff();

    expect(await read("needs/users.manage", cookie)).toBe(403);
    expect(await read("role/owner", cookie)).toBe(403);

    expect(await eventsFor(user.id)).toEqual([]);
  });

  it("does not run the route it refuses", async () => {
    const { cookie } = await staff();

    const response = await server.http().post("/api/v1/role/owner").set("Cookie", cookie).send({});

    expect(response.status).toBe(403);
    expect(JSON.stringify(response.body)).not.toContain("reached");
  });
});

describe("every route must declare who may use it (document 09 §3.5)", () => {
  it("does not start an application that has a route without a declaration", async () => {
    @Controller("forgotten")
    class ForgottenController {
      @Get("declared")
      @SignedIn()
      declared(): string {
        return "";
      }

      @Post("left-open")
      leftOpen(): string {
        return "";
      }
    }

    await expect(startApp({ controllers: [ForgottenController], ...options })).rejects.toThrow(
      /ForgottenController\.leftOpen/,
    );
  });

  it("does not start an application that has a route declared twice", async () => {
    @Controller("confused")
    class ConfusedController {
      @Get("both")
      @Public()
      @OwnerOnly()
      both(): string {
        return "";
      }
    }

    await expect(startApp({ controllers: [ConfusedController], ...options })).rejects.toThrow(
      /ConfusedController\.both/,
    );
  });

  it("names every such route, not only the first", async () => {
    @Controller("careless")
    class CarelessController {
      @Get("one")
      one(): string {
        return "";
      }

      @Get("two")
      two(): string {
        return "";
      }
    }

    const failure = await startApp({ controllers: [CarelessController], ...options }).catch(
      (error: unknown) => String(error),
    );

    expect(failure).toContain("CarelessController.one");
    expect(failure).toContain("CarelessController.two");
  });

  it("starts the application itself: none of its own routes is undeclared", async () => {
    await expect(startApp(options)).resolves.toBeDefined();
  });
});
