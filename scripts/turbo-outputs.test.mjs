// A setup task that builds dist/ must declare it as an output: on a cache hit turbo restores only the declared
// outputs, so switching integrations A -> B -> A would keep B's dist (the wiring of the wrong integrations).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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
