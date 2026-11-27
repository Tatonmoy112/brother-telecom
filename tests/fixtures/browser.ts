import { test as base, expect } from "@playwright/test";
import { createSeed } from "./seed";
import { WORKSPACE_STORAGE } from "../../src/store/workspace";

/** Populated tests opt in explicitly; the application itself always starts empty. */
export const test = base.extend<{ populatedWorkspace: void }>({
  populatedWorkspace: [
    async ({ page }, use) => {
      const data = createSeed("2026-11-27");
      await page.addInitScript(
        ({ key, data }) => {
          if (!localStorage.getItem(key))
            localStorage.setItem(key, JSON.stringify({ data, userId: null }));
        },
        { key: WORKSPACE_STORAGE, data },
      );
      await use();
    },
    { auto: true },
  ],
});
export { expect };
