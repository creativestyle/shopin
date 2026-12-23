// `npm run lint`, CI's lint step, fails on a violation and repairs none, whatever a package's own lint script says.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const REPO = join(import.meta.dirname, "..");
const read = (path) => fs.readFileSync(join(REPO, path), "utf8");
const lintOf = (path) => JSON.parse(read(path)).scripts?.lint;

test("a planted violation fails every package's lint under `npm run lint`, and stays in the file", () => {
  const PLANTED = "let planted = 1;\nconsole.log(planted);\n";
  // after turbo's own options, if any
  const flags = lintOf("package.json").match(
    /^turbo run lint [^&]*?-- ([^&]*)/,
  )?.[1];
  assert.ok(flags, "package.json's lint passes no flags to ESLint after `--`");
  const packages = fs
    .globSync("{*,integrations/*}/*/package.json", { cwd: REPO })
    .filter((path) => !path.startsWith("node_modules") && lintOf(path));
  assert.ok(packages.includes("apps/presentation/package.json"));

  const dir = fs.mkdtempSync(join(tmpdir(), "lint-"));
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
    const scripts = Object.entries(Object.groupBy(packages, lintOf));
    const missed = scripts.flatMap(([script, paths]) => {
      // a file in every folder the script's ESLint command names
      const args = script.match(/\beslint ([^&]*)/)?.[1].split(" ") ?? [];
      const files = args
        .filter((arg) => arg && !arg.startsWith("-"))
        .map((folder) => join(dir, folder, "x.js"));
      for (const file of files) {
        fs.mkdirSync(dirname(file), { recursive: true });
        fs.writeFileSync(file, PLANTED);
      }
      // turbo appends the flags to the package's script the same way
      const command = `${script} ${flags}`;
      const run = spawnSync(command, { shell: true, cwd: dir, env });
      const kept = files.every((f) => fs.readFileSync(f, "utf8") === PLANTED);
      const output = `${run.stdout}${run.stderr}`;
      const caught = run.status && output.includes("prefer-const") && kept;
      return caught ? [] : [{ script, paths, kept, output }];
    });
    assert.deepEqual(missed, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("CI's lint step is `npm run lint`, for the committed config and for every integration", () => {
  for (const name of ["ci", "integrations"]) {
    const workflow = read(`.github/workflows/${name}.yml`);
    assert.match(workflow, /^ +run: npm run lint$/m, `${name}.yml`);
  }
});
