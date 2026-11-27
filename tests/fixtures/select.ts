import { expect, type Locator, type Page } from "@playwright/test";

export async function switchAccount(page: Page, accountId: string) {
  await page.getByRole("button", { name: /^Account menu:/ }).click();
  const menu = page.getByRole("menu", { name: "Account menu", exact: true });
  await expect(menu).toBeVisible();
  await menu.locator(`[data-account-id="${accountId}"]`).click();
}
/** Translate legacy record IDs to labels, then interact with the visible menu. */
export async function selectOption(
  control: Locator,
  choice: string | { label: string },
) {
  const label =
    typeof choice === "string"
      ? await control.evaluate((element, value) => {
          const option = [
            ...element
              .closest(".select-wrap")!
              .querySelectorAll<HTMLOptionElement>(
                "select.select-native option",
              ),
          ].find((option) => option.value === value);
          if (!option) throw new Error(`No option for ${value}`);
          return option.textContent!.trim();
        }, choice)
      : choice.label;
  await control.click();
  const page = control.page();
  const list = page.locator(".select-panel").getByRole("listbox");
  await expect(list).toBeVisible();
  const search = page.locator(".select-panel input[type=search]");
  if (await search.count()) await search.fill(label);
  await list.getByRole("option", { name: label, exact: true }).click();
}
