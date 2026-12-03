import "reflect-metadata";

import { describe, expect, it } from "vitest";

import {
  accessOf,
  needsStepUp,
  OwnerOnly,
  Public,
  Requires,
  RequiresAny,
  SignedIn,
  StepUp,
} from "./route-access.decorators.js";

// Document 09 §3.5, layer 2: every route declares who may use it. These are the declarations.

class Sample {
  @Public()
  open(): string {
    return "open";
  }

  @SignedIn()
  anyone(): string {
    return "anyone";
  }

  @Requires("users.manage")
  managers(): string {
    return "managers";
  }

  @OwnerOnly()
  owners(): string {
    return "owners";
  }

  @SignedIn()
  @Requires("cost.view")
  twice(): string {
    return "twice";
  }

  @Requires("sales.refund")
  @StepUp()
  sensitive(): string {
    return "sensitive";
  }

  forgotten(): string {
    return "forgotten";
  }
}

@SignedIn()
class Inherited {
  plain(): string {
    return "plain";
  }

  @OwnerOnly()
  stricter(): string {
    return "stricter";
  }
}

@Public()
@SignedIn()
class TwiceOnClass {
  plain(): string {
    return "plain";
  }
}

const of = (controller: { prototype: object }, method: string) =>
  accessOf((controller.prototype as Record<string, object>)[method] ?? {}, controller);

describe("route declarations", () => {
  it("store what each one says", () => {
    expect(of(Sample, "open")).toEqual([{ kind: "public" }]);
    expect(of(Sample, "anyone")).toEqual([{ kind: "signed_in" }]);
    expect(of(Sample, "managers")).toEqual([{ kind: "permission", permission: "users.manage" }]);
    expect(of(Sample, "owners")).toEqual([{ kind: "owner" }]);
  });

  it("say nothing for a route nobody declared", () => {
    expect(of(Sample, "forgotten")).toEqual([]);
  });

  it("keep both when a route was declared twice, so the mistake can be found", () => {
    expect(of(Sample, "twice")).toHaveLength(2);
    expect(of(TwiceOnClass, "plain")).toHaveLength(2);
  });

  it("are inherited from the controller, and a declaration on the method wins", () => {
    expect(of(Inherited, "plain")).toEqual([{ kind: "signed_in" }]);
    expect(of(Inherited, "stricter")).toEqual([{ kind: "owner" }]);
  });

  it("do not leak from one method to another", () => {
    expect(of(Sample, "managers")).not.toEqual(of(Sample, "owners"));
    expect(of(Sample, "forgotten")).toEqual([]);
  });
});

describe("the step-up marking", () => {
  it("is on the routes that carry it and on no other", () => {
    const method = (name: string): object =>
      (Sample.prototype as unknown as Record<string, object>)[name] ?? {};

    expect(needsStepUp(method("sensitive"), Sample)).toBe(true);
    expect(needsStepUp(method("managers"), Sample)).toBe(false);
    expect(of(Sample, "sensitive")).toEqual([{ kind: "permission", permission: "sales.refund" }]);
  });
});

describe("@RequiresAny", () => {
  class Uploads {
    @RequiresAny("settings.manage", "catalog.manage")
    upload(): string {
      return "upload";
    }

    @RequiresAny("settings.manage", "catalog.manage")
    @SignedIn()
    twice(): string {
      return "twice";
    }
  }

  it("declares a route for a user who holds any one of the permissions", () => {
    expect(of(Uploads, "upload")).toEqual([
      { kind: "any_permission", permissions: ["settings.manage", "catalog.manage"] },
    ]);
  });

  it("counts as one declaration: a second one beside it is still found", () => {
    expect(of(Uploads, "twice")).toHaveLength(2);
  });
});
