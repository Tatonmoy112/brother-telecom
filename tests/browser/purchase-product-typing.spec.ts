import { test, expect } from "@playwright/test";
import { enter, purchaseDraft, state } from "../fixtures/transactions";
test("typing and changing phone fields preserves the other rows without saving", async ({
  page,
}) => {
  await enter(page);
  await purchaseDraft(page, 2);
  const before = await state(page);
  await page
    .getByRole("combobox", { name: "Brand for phone 1", exact: true })
    .fill("Different Brand");
  await expect(
    page.getByRole("combobox", { name: "Model for phone 1", exact: true }),
  ).toHaveValue("");
  await expect(
    page.getByRole("combobox", { name: "Model for phone 2", exact: true }),
  ).toHaveValue("Client Model");
  expect(await state(page)).toEqual(before);
});
