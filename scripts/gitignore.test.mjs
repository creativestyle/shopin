import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
// read-only: whether the ignore rules match a path (exit 0) or not (exit 1), whatever the index holds
const ignored = (path) =>
  spawnSync("git", ["check-ignore", "--no-index", "-q", path], { cwd: REPO })
    .status === 0;

test("TypeScript build info is never part of a change, whatever its tsconfig is called", () => {
  for (const path of [
    "config/shop/tsconfig.build.tsbuildinfo",
    "integrations/mock/commerce/tsconfig.tsbuildinfo",
    "apps/bff/tsconfig.app.tsbuildinfo",
  ]) {
    assert.equal(ignored(path), true, path);
  }
});

test("the .env setup writes its keys into is never part of a change; the notes and the template are", () => {
  assert.equal(ignored(".env"), true);
  assert.equal(ignored("SETUP-NOTES.md"), false);
  assert.equal(ignored(".env.example"), false);
});

test("a contract recording of a real commercetools project is never part of a change", () => {
  assert.equal(
    ignored("integrations/commercetools/commerce/.recordings/contract.json"),
    true,
  );
});
