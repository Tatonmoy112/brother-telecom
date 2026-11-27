import { describe, expect, it } from "vitest";
import {
  emptyUiPreferences,
  hiddenSections,
  readUiPreferences,
  updateHiddenSections,
  visibleSections,
  sectionItems,
  applySectionDefaults,
  inventoryDefaults,
} from "../src/lib/ui-preferences";
describe("personal section preferences", () => {
  it("applies inventory defaults once per account and retains later choices and unrelated groups", () => {
    const existing = updateHiddenSections(
      updateHiddenSections(emptyUiPreferences(), "owner", "inventory", []),
      "owner",
      "products",
      ["brands"],
    );
    const initial = applySectionDefaults(
      existing,
      "owner",
      "inventory",
      inventoryDefaults,
    );
    expect(hiddenSections(initial, "owner", "inventory")).toEqual(
      inventoryDefaults.hiddenIds,
    );
    expect(hiddenSections(initial, "owner", "products")).toEqual(["brands"]);
    const customized = updateHiddenSections(initial, "owner", "inventory", []);
    const reloaded = readUiPreferences(JSON.stringify(customized));
    expect(
      applySectionDefaults(reloaded, "owner", "inventory", inventoryDefaults),
    ).toBe(reloaded);
    const staff = applySectionDefaults(
      reloaded,
      "staff",
      "inventory",
      inventoryDefaults,
    );
    expect(hiddenSections(staff, "staff", "inventory")).toEqual(
      inventoryDefaults.hiddenIds,
    );
    expect(hiddenSections(staff, "owner", "inventory")).toEqual([]);
  });
  it("ignores malformed snapshots and invalid groups without inventing business records", () => {
    for (const raw of [
      null,
      "broken",
      '{"version":2,"accounts":{}}',
      '{"version":1,"accounts":[]}',
    ])
      expect(readUiPreferences(raw)).toEqual(emptyUiPreferences());
    expect(
      readUiPreferences(
        '{"version":1,"accounts":{"owner":{"inventory":["x",null],"reports":["sales","sales"]}}}',
      ),
    ).toEqual({ version: 1, accounts: { owner: { reports: ["sales"] } } });
  });
  it("updates one account and group without overwriting other preferences", () => {
    let value = updateHiddenSections(
      emptyUiPreferences(),
      "owner",
      "inventory",
      ["adjustments"],
    );
    value = updateHiddenSections(value, "staff", "inventory", ["all-devices"]);
    value = updateHiddenSections(value, "owner", "reports", ["gross-profit"]);
    value = updateHiddenSections(value, "owner", "inventory", []);
    expect(hiddenSections(value, "owner", "inventory")).toEqual([]);
    expect(hiddenSections(value, "staff", "inventory")).toEqual([
      "all-devices",
    ]);
    expect(hiddenSections(value, "owner", "reports")).toEqual(["gross-profit"]);
    expect(hiddenSections(value, "unknown", "reports")).toEqual([]);
  });
  it("keeps active and new sections visible while permission filtering limits choices", () => {
    const items = sectionItems(["Overview", "Sales", "Ledger", "Payments"]);
    expect(
      visibleSections(items, ["overview", "ledger"], "overview").map(
        (i) => i.label,
      ),
    ).toEqual(["Overview", "Sales", "Payments"]);
    expect(
      visibleSections(items.slice(0, 2), ["ledger"], "sales").map(
        (i) => i.label,
      ),
    ).toEqual(["Overview", "Sales"]);
    expect(
      visibleSections(
        [...items, { id: "new", label: "New section" }],
        ["ledger"],
        "sales",
      ).at(-1)?.id,
    ).toBe("new");
  });
});
