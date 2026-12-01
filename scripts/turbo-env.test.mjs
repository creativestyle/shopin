/**
 * Isolation: the build's environment pass-through names no vendor variable. Every turbo.json in the repository
 * (`env`, `passThroughEnv`, `globalEnv`, `globalPassThroughEnv`, per task and at the top) is read; an entry that
 * names a vendor fails. The vendors are read from the folders under integrations/ the way the boundary lint reads
 * them (eslint.boundaries.config.mjs): a folder holding an integration package, the mock excluded.
 *
 *   node --test scripts/*.test.mjs   (part of npm test)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = new Set([
  "node_modules",
  "dist",
  ".git",
  ".next",
  ".turbo",
  ".claude",
]);
const KEYS = ["env", "passThroughEnv", "globalEnv", "globalPassThroughEnv"];

/** The vendors: every folder under integrations/ holding an integration package (`<vendor>/<part>/package.json`), mock excluded. */
const vendorsIn = (root) => {
  const dir = join(root, "integrations");
  return readdirSync(dir, { withFileTypes: true })
    .filter((v) => v.isDirectory() && v.name !== "mock")
    .filter((v) =>
      readdirSync(join(dir, v.name), { withFileTypes: true }).some(
        (p) =>
          p.isDirectory() &&
          existsSync(join(dir, v.name, p.name, "package.json")),
      ),
    )
    .map((v) => v.name);
};

/** Every turbo.json under root (build output and dependencies left out). */
const turboFiles = (root, dir = root) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    SKIP.has(e.name)
      ? []
      : e.isDirectory()
        ? turboFiles(root, join(dir, e.name))
        : e.name === "turbo.json"
          ? [join(dir, e.name)]
          : [],
  );

/** One line per environment entry of a turbo.json under root that names a vendor. */
function vendorVariables(root) {
  const vendors = vendorsIn(root).map((v) => [
    v,
    v.toUpperCase().replace(/[^A-Z0-9]/g, "_"),
  ]);
  const problems = [];
  for (const file of turboFiles(root)) {
    const turbo = JSON.parse(readFileSync(file, "utf8"));
    const scopes = [
      ["(top level)", turbo],
      ...Object.entries(turbo.tasks ?? {}),
    ];
    for (const [scope, entry] of scopes)
      for (const key of KEYS)
        for (const name of entry?.[key] ?? [])
          for (const [vendor, word] of vendors)
            if (name.toUpperCase().includes(word))
              problems.push(
                `${relative(root, file)} ${scope}.${key}: "${name}" names the vendor ${vendor}`,
              );
  }
  return problems;
}

test("the build's environment pass-through names no vendor variable (every turbo.json)", () => {
  assert.ok(turboFiles(ROOT).length > 0, "the root turbo.json is read");
  assert.deepEqual(vendorVariables(ROOT), []);
});

test("a vendor variable in a turbo.json env list fails the check (fixture)", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "shopin-turbo-env-")));
  try {
    const put = (f, value) => {
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      writeFileSync(join(dir, f), JSON.stringify(value));
    };
    put("integrations/fx-vendor/search/package.json", { name: "fx" });
    put("integrations/mock/commerce/package.json", { name: "mock" });
    put("turbo.json", {
      globalPassThroughEnv: ["FX_VENDOR_TOKEN"],
      tasks: { build: { env: ["NEXT_*", "MOCK_SEED"] } },
    });
    put("apps/x/turbo.json", {
      extends: ["//"],
      tasks: { dev: { passThroughEnv: ["fx_vendor_*"] } },
    });
    assert.deepEqual(vendorVariables(dir).sort(), [
      'apps/x/turbo.json dev.passThroughEnv: "fx_vendor_*" names the vendor fx-vendor',
      'turbo.json (top level).globalPassThroughEnv: "FX_VENDOR_TOKEN" names the vendor fx-vendor',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
