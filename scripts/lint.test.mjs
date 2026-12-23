// `npm run lint`, CI's lint step, fails on a violation and repairs none, whatever a package's own lint script says.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(import.meta.dirname, "..");
const read = (path) => fs.readFileSync(join(REPO, path), "utf8");
const lintOf = (path) => JSON.parse(read(path)).scripts?.lint;

test("a planted violation fails every package's lint under `npm run lint`, and stays in the file", () => {
  const PLANTED = "let planted = 1;\nconsole.log(planted);\n";
  const flags = lintOf("package.json").match(/^turbo run lint -- ([^&]*)/)?.[1];
  const packages = fs
    .globSync("{*,integrations/*}/*/package.json", { cwd: REPO })
    .filter((path) => !path.startsWith("node_modules") && lintOf(path));
  assert.ok(packages.includes("apps/presentation/package.json"));

  const dir = fs.mkdtempSync(join(tmpdir(), "lint-"));
  const files = ["src/x.js", "scripts/x.js"].map((path) => join(dir, path));
  const env = {
    ...process.env,
    PATH: `${join(REPO, "node_modules/.bin")}:${process.env.PATH}`,
    npm_config_if_present: "true", // what a lint script runs besides ESLint is not under test
  };
  try {
    fs.writeFileSync(join(dir, "package.json"), "{}");
    fs.writeFileSync(
      join(dir, "eslint.config.mjs"),
      'export default [{ rules: { "prefer-const": "warn" } }];',
    );
    fs.mkdirSync(join(dir, "src"));
    fs.mkdirSync(join(dir, "scripts"));
    const scripts = Object.entries(Object.groupBy(packages, lintOf));
    const missed = scripts.filter(([script]) => {
      files.forEach((file) => fs.writeFileSync(file, PLANTED));
      // turbo appends the flags to the package's script the same way
      const command = `${script} ${flags ?? ""}`;
      const run = spawnSync(command, { shell: true, cwd: dir, env });
      const kept = files.every((f) => fs.readFileSync(f, "utf8") === PLANTED);
      return !(run.status && `${run.stdout}`.includes("prefer-const") && kept);
    });
    assert.deepEqual(missed, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("CI's lint step is `npm run lint`", () => {
  assert.match(read(".github/workflows/ci.yml"), /^ +run: npm run lint$/m);
});
