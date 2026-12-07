// The kit's core (`@core/integration-kit/core`) is for setup, the BFF, the storefront and the demo. In an integration
// importing it fails the type check: every integration's tsconfig takes @core/typescript-config/integration.json,
// which maps that import to a file that is a type error. (The boundary lint refuses it too.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const INTEGRATION = "@core/typescript-config/integration.json";
const folders = (path) =>
  readdirSync(join(REPO, path), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${path}/${entry.name}`);

test("every integration's tsconfigs take integration.json last, and set no paths or baseUrl of their own", () => {
  // integrations and vendor cores (tooling packages, without a descriptor, are not built into the shop)
  const packages = folders("integrations")
    .flatMap(folders)
    .filter(
      (dir) =>
        existsSync(join(REPO, dir, "src/descriptor.ts")) ||
        dir.endsWith("/core"),
    );
  assert.ok(packages.length > 0);
  const missing = packages.flatMap((dir) =>
    readdirSync(join(REPO, dir))
      .filter((file) => /^tsconfig(\.[a-z]+)?\.json$/.test(file))
      .map((file) => join(dir, file))
      .filter((path) => {
        const { extends: base, compilerOptions } = JSON.parse(
          readFileSync(join(REPO, path), "utf8"),
        );
        // `paths` is replaced, not merged: a later base or the file's own would drop the mapping; a `baseUrl` moves
        // where it resolves from
        if (compilerOptions?.paths || compilerOptions?.baseUrl) return true;
        // a tsconfig extending the package's own tsconfig.json inherits it
        return (
          base !== "./tsconfig.json" && [base].flat().at(-1) !== INTEGRATION
        );
      }),
  );
  assert.deepEqual(missing, []);
});

/** tsc on a file importing the kit's core, in a project that extends `bases`. */
function typeCheck(bases) {
  // below node_modules: ignored by git and lint, and the kit still resolves from there
  const cache = join(REPO, "node_modules/.cache");
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(cache, "core-export-"));
  try {
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        extends: bases,
        compilerOptions: { noEmit: true },
        files: ["planted.ts"],
      }),
    );
    writeFileSync(
      join(dir, "planted.ts"),
      "import * as kit from '@core/integration-kit/core'\nexport const planted = kit\n",
    );
    return spawnSync("npx", ["tsc", "-p", dir], {
      cwd: REPO,
      encoding: "utf8",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("importing @core/integration-kit/core fails the type check with integration.json, and resolves without", () => {
  const base = join(REPO, "core/typescript-config/nestjs.json");
  const integration = typeCheck([
    base,
    join(REPO, "core/typescript-config/integration.json"),
  ]);
  assert.notEqual(integration.status, 0);
  assert.match(
    integration.stdout,
    /An integration imports @core\/integration-kit, never its \/core/,
  );
  const host = typeCheck([base]);
  assert.equal(host.status, 0, host.stdout);
});
