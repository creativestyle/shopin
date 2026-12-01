/**
 * `npm run e2e:demo`: the E2E suite on the demo config (`npm run use demo`), the shop's specs plus the demo's
 * (demo/e2e/specs, the provider switch). Extra arguments go to `playwright test` (e.g.
 * `npm run e2e:demo -- --project=demo`).
 */
import { spawnSync } from "node:child_process";

const run = spawnSync("npx", ["playwright", "test", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, E2E_DEMO: "1" },
  shell: process.platform === "win32",
});
process.exit(run.status ?? 1);
