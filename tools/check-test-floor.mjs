// Fails when the number of test files drops below the floor in tools/test-floor.json.
// The floor only ever goes up: each milestone raises it (docs/10-test-strategy.md, section 8).
// This is what stops a test level from "passing" because it contains no tests.
//
//   node tools/check-test-floor.mjs            check every level, exit 1 if any is below its floor
//   node tools/check-test-floor.mjs --floor e2e   print the floor of one level (used by CI to decide whether to run it)
import fs from "node:fs";
import path from "node:path";

const LEVELS = {
  unit: {
    roots: ["packages/domain/src", "packages/contracts/src", "apps/api/src", "apps/web/src"],
    pattern: /\.test\.tsx?$/,
  },
  integration: { roots: ["apps/api/test"], pattern: /\.test\.ts$/ },
  e2e: { roots: ["apps/web/e2e"], pattern: /\.spec\.ts$/ },
};

const floors = JSON.parse(fs.readFileSync(new URL("./test-floor.json", import.meta.url), "utf8"));

const countFiles = (root, pattern) => {
  if (!fs.existsSync(root)) {
    return 0;
  }
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        pattern.test(entry.name) &&
        !entry.parentPath.split(path.sep).includes("node_modules"),
    ).length;
};

const floorOf = (level) => {
  const value = floors[level];
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`tools/test-floor.json: "${level}" must be a non-negative integer`);
  }
  return value;
};

const flagIndex = process.argv.indexOf("--floor");
if (flagIndex !== -1) {
  const level = process.argv[flagIndex + 1];
  if (!(level in LEVELS)) {
    throw new Error(`Unknown level "${level}". Use one of: ${Object.keys(LEVELS).join(", ")}`);
  }
  console.log(floorOf(level));
  process.exit(0);
}

let failed = false;
for (const [level, { roots, pattern }] of Object.entries(LEVELS)) {
  const found = roots.reduce((sum, root) => sum + countFiles(root, pattern), 0);
  const floor = floorOf(level);
  const ok = found >= floor;
  failed ||= !ok;
  console.log(`${ok ? "ok  " : "FAIL"} ${level.padEnd(12)} ${found} test files (floor ${floor})`);
}
if (failed) {
  console.log(
    "Test files were removed or the floor was raised without adding tests. Restore the tests; never lower the floor.",
  );
}
process.exit(failed ? 1 : 0);
