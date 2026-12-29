// A setup task that builds dist/ must declare it as an output: on a cache hit turbo restores only the declared
// outputs, so switching integrations A -> B -> A would keep B's dist (the wiring of the wrong integrations).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The tasks `turbo run setup` would run, without the ones a package has no script for. */
function setupTasks() {
  const dry = JSON.parse(
    execFileSync("npx", ["turbo", "run", "setup", "--dry=json"], {
      cwd: REPO,
      encoding: "utf8",
      env: { ...process.env, TURBO_TELEMETRY_DISABLED: "1" },
    }),
  );
  return dry.tasks.filter((task) => task.command !== "<NONEXISTENT>");
}

test("every setup task that builds dist/ declares it as a cached output", () => {
  const setups = setupTasks().filter((task) => task.task === "setup");
  assert.ok(
    setups.some((task) => task.package === "@config/shop"),
    "the shop wiring has a setup task",
  );
  const missing = setups
    .filter((task) => !task.outputs.includes("dist/**"))
    .map((task) => `${task.package}: ${JSON.stringify(task.outputs)}`);
  assert.deepEqual(missing, []);
});

// Two tasks writing one dist/ at once let turbo cache a half-written file, which a later replay restores.
test("a package's build that shares dist/ with its setup runs after it", () => {
  const tasks = setupTasks();
  const shared = tasks.filter(
    (build) =>
      build.task === "build" &&
      build.outputs.includes("dist/**") &&
      tasks.some(
        (setup) =>
          setup.taskId === `${build.package}#setup` &&
          setup.outputs.includes("dist/**"),
      ),
  );
  assert.ok(shared.length > 0, "a package builds dist/ in setup and build");
  assert.deepEqual(
    shared
      .filter((build) => !build.dependencies.includes(`${build.package}#setup`))
      .map((build) => build.taskId),
    [],
  );
});

/** The vendor variables (`<VENDOR>_…`) the turbo configs pass to their tasks, as `<path>: <name>`. */
function vendorPassThrough(vendors, configs) {
  return configs.flatMap(({ path, json }) =>
    [json, ...Object.values(json.tasks ?? {})]
      .flatMap((entry) =>
        ["env", "passThroughEnv", "globalEnv", "globalPassThroughEnv"].flatMap(
          (key) => entry[key] ?? [],
        ),
      )
      .filter((name) => vendors.some((vendor) => name.startsWith(`${vendor}_`)))
      .map((name) => `${path}: ${name}`),
  );
}

test("the pass-through check names a vendor's variable in any of a config's lists", () => {
  assert.deepEqual(
    vendorPassThrough(
      ["ACME"],
      [
        {
          path: "turbo.json",
          json: {
            globalEnv: ["NODE_ENV", "ACME_A"],
            globalPassThroughEnv: ["ACME_B"],
            tasks: {
              build: { env: ["ACME_C"] },
              dev: { passThroughEnv: ["ACME_D", "ACMEX_ID"] },
            },
          },
        },
      ],
    ),
    [
      "turbo.json: ACME_A",
      "turbo.json: ACME_B",
      "turbo.json: ACME_C",
      "turbo.json: ACME_D",
    ],
  );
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
    .filter((path) => existsSync(join(REPO, path)))
    .map((path) => ({
      path,
      json: JSON.parse(readFileSync(join(REPO, path), "utf8")),
    }));
  assert.ok(
    configs.some(({ path }) => path === "turbo.json"),
    "the root turbo config is read",
  );
  assert.deepEqual(vendorPassThrough(vendors, configs), []);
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
