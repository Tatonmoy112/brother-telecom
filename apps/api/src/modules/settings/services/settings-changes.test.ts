import { describe, expect, it } from "vitest";

import { changeOf, isUnchanged } from "./settings-changes.js";

const CURRENT = {
  name: "Brother Telecom",
  phone: "",
  limit: 0,
  agingDays: [30, 60, 90],
  lists: { color: ["Black", "Blue"] },
};

describe("changeOf", () => {
  it("finds nothing when a request names nothing, or only what is already stored", () => {
    expect(changeOf(CURRENT, {})).toEqual({ before: {}, after: {} });
    expect(isUnchanged(changeOf(CURRENT, {}))).toBe(true);
    expect(
      isUnchanged(
        changeOf(CURRENT, { name: "Brother Telecom", limit: 0, agingDays: [30, 60, 90] }),
      ),
    ).toBe(true);
  });

  it("gives the fields that differ, as they were and as they are to be", () => {
    const change = changeOf(CURRENT, { name: "New Name", phone: "", limit: 5 });

    expect(change).toEqual({
      before: { name: "Brother Telecom", limit: 0 },
      after: { name: "New Name", limit: 5 },
    });
    expect(isUnchanged(change)).toBe(false);
  });

  it("leaves a field alone that the request does not name, or names as undefined", () => {
    expect(changeOf(CURRENT, { phone: "017", name: undefined })).toEqual({
      before: { phone: "" },
      after: { phone: "017" },
    });
  });

  it("sees a change from a value to an empty one, and to zero", () => {
    const filled = { ...CURRENT, phone: "017", limit: 9 };

    expect(changeOf(filled, { phone: "", limit: 0 })).toEqual({
      before: { phone: "017", limit: 9 },
      after: { phone: "", limit: 0 },
    });
  });

  it("compares lists by what is in them and in which order", () => {
    expect(isUnchanged(changeOf(CURRENT, { agingDays: [30, 60, 90] }))).toBe(true);
    expect(changeOf(CURRENT, { agingDays: [30, 60, 91] }).after).toEqual({
      agingDays: [30, 60, 91],
    });
    expect(isUnchanged(changeOf(CURRENT, { lists: { color: ["Blue", "Black"] } }))).toBe(false);
    expect(isUnchanged(changeOf(CURRENT, { lists: { color: ["Black", "Blue"] } }))).toBe(true);
  });

  it("does not change what it was given", () => {
    const wanted = { name: "Another" };

    changeOf(CURRENT, wanted);

    expect(CURRENT.name).toBe("Brother Telecom");
    expect(wanted).toEqual({ name: "Another" });
  });
});
