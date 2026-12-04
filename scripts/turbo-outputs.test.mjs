// A setup task that builds dist/ must declare it as an output: on a cache hit turbo restores only the declared
// outputs, so switching integrations A -> B -> A would keep B's dist (the wiring of the wrong integrations).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");

test("every setup task that builds dist/ declares it as a cached output", () => {
  const dry = JSON.parse(
    execFileSync("npx", ["turbo", "run", "setup", "--dry=json"], {
      cwd: REPO,
      encoding: "utf8",
      env: { ...process.env, TURBO_TELEMETRY_DISABLED: "1" },
    }),
  );
  const setups = dry.tasks.filter(
    (task) => task.task === "setup" && task.command !== "<NONEXISTENT>",
  );
  assert.ok(
    setups.some((task) => task.package === "@config/shop"),
    "the shop wiring has a setup task",
  );
  const missing = setups
    .filter((task) => !task.outputs.includes("dist/**"))
    .map((task) => `${task.package}: ${JSON.stringify(task.outputs)}`);
  assert.deepEqual(missing, []);
});

// A vendor's variables reach its integration through the BFF's environment (.env), never through a turbo
// pass-through, so the build names no vendor.
test("no turbo config outside integrations/ passes a vendor's environment variables", () => {
  const vendors = readdirSync(join(REPO, "integrations"), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name.toUpperCase().replaceAll("-", "_"));
  // the root and every workspace outside integrations/ (their globs are `<folder>/*` or a path)
  const { workspaces } = JSON.parse(
    readFileSync(join(REPO, "package.json"), "utf8"),
  );
  const configs = [
    ".",
    ...workspaces
      .filter((glob) => !glob.startsWith("integrations/"))
      .flatMap((glob) =>
        glob.endsWith("/*")
          ? // a folder may be gone: the demo is removable
            (existsSync(join(REPO, glob.slice(0, -2)))
              ? readdirSync
              : () => [])(join(REPO, glob.slice(0, -2))).map(
              (dir) => `${glob.slice(0, -1)}${dir}`,
            )
          : [glob],
      ),
  ]
    .map((dir) => join(dir, "turbo.json"))
    .filter((path) => existsSync(join(REPO, path)));
  const named = configs.flatMap((path) => {
    const json = JSON.parse(readFileSync(join(REPO, path), "utf8"));
    const lists = [json, ...Object.values(json.tasks ?? {})].flatMap((entry) =>
      ["env", "passThroughEnv", "globalEnv", "globalPassThroughEnv"].flatMap(
        (key) => entry[key] ?? [],
      ),
    );
    return lists
      .filter((name) => vendors.some((vendor) => name.startsWith(`${vendor}_`)))
      .map((name) => `${path}: ${name}`);
  });
  assert.ok(configs.includes("turbo.json"), "the root turbo config is read");
  assert.deepEqual(named, []);
});

// A root script that runs a task turbo.json does not define fails only when it runs (CI's `turbo run e2e`).
test("every turbo run in the root scripts names a task turbo.json defines", () => {
  const { scripts } = JSON.parse(
    readFileSync(join(REPO, "package.json"), "utf8"),
  );
  const { tasks } = JSON.parse(readFileSync(join(REPO, "turbo.json"), "utf8"));
  const named = Object.values(scripts).flatMap((script) =>
    [...script.matchAll(/turbo run((?:\s+[^-\s&|;]\S*)+)/g)].flatMap((run) =>
      run[1].trim().split(/\s+/),
    ),
  );
  assert.ok(named.includes("build"), "the root scripts are read");
  assert.deepEqual(
    [...new Set(named)].filter((task) => !(task in tasks)),
    [],
  );
});
