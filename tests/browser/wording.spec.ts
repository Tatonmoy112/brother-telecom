import { switchAccount } from "../fixtures/select";
import { expect, test } from "../fixtures/browser";

const prohibited =
  /\bdemo(?:nstration)?\b|\bfictional\b|\bprototype\b|\bmock\b|backend phase|client walkthrough|work order/i;

test("client-facing pages and account controls use neutral business wording", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: /Continue as Owner/ }),
  ).toBeVisible();
  await expect(page.locator("body")).not.toContainText(prohibited);
  expect(
    await page.locator('meta[name="description"]').getAttribute("content"),
  ).not.toMatch(prohibited);
  await page.getByRole("button", { name: /Continue as Owner/ }).click();
  for (const route of [
    "dashboard",
    "suppliers/supplier-1",
    "products",
    "customers",
    "reports/customer-dues",
    "inventory",
    "inventory/purchases/new",
    "sales",
    "sales/BT-01001/invoice",
    "reports/gross-profit",
    "settings",
  ]) {
    await page.goto(`/${route}`);
    await expect(page.locator(".page-head")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(prohibited);
    expect(
      await page
        .locator("[aria-label], [title], [alt]")
        .evaluateAll((elements) =>
          elements
            .map((element) =>
              [
                element.getAttribute("aria-label"),
                element.getAttribute("title"),
                element.getAttribute("alt"),
              ].join(" "),
            )
            .join(" "),
        ),
    ).not.toMatch(prohibited);
  }
  await page
    .getByRole("tab", { name: "Users & permissions", exact: true })
    .click();
  await page.getByRole("button", { name: "New user", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toContainText(prohibited);
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("tab", { name: "Workspace data", exact: true }).click();
  await page
    .getByRole("button", { name: "Reset workspace", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "This action cannot be undone.",
  );
  await expect(page.getByRole("dialog")).not.toContainText(prohibited);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await switchAccount(page, "staff");
  await page.goto("/suppliers");
  await expect(
    page.getByRole("heading", { name: "Owner access required" }),
  ).toBeVisible();
  await expect(page.locator("body")).not.toContainText(prohibited);
});
