// npm run setup starts here, before anything is installed: only Node's own modules, in syntax an old Node still parses
// (no top-level await), so that a version too low is named instead of failing on the way. Then the install when there
// is none, the kit setup.mjs reads, and setup.mjs itself.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** turbo sends usage data and looks for updates unless told not to: for every command setup starts. */
export const QUIET_TURBO = {
  TURBO_TELEMETRY_DISABLED: "1",
  TURBO_NO_UPDATE_NOTIFIER: "1",
};

const minimum = (range) => range.replace(/^[^\d]*/, "");
/** Whether `version` is at least the one an `engines` range names (">=24", ">=11.11.0"). */
const reaches = (version, range) =>
  version.localeCompare(minimum(range), "en", { numeric: true }) >= 0;

/** What is too old for `engines`, with where to get it; empty when both are new enough. */
export function versionErrors(engines, found) {
  const install = {
    node: "https://nodejs.org/en/download",
    // a new enough Node can still bring an older npm
    npm: `npm install -g npm@${minimum(engines.npm)}`,
  };
  return ["node", "npm"]
    .filter((tool) => !reaches(found[tool], engines[tool]))
    .map(
      (tool) =>
        `${tool} ${engines[tool]} is required, found ${found[tool]}. Install it: ${install[tool]}`,
    );
}

const run = (command, args, cwd) =>
  spawnSync(command, args, {
    cwd,
    stdio: "inherit",
    env: { ...process.env, ...QUIET_TURBO },
  }).status;

/** Runs the steps up to and with setup.mjs; the exit code. */
export function start(root, { found, args = [], exec = run }) {
  const { engines } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const errors = versionErrors(engines, found);
  if (errors.length) {
    console.error(`Versions: failed\n  - ${errors.join("\n  - ")}`);
    return 1;
  }
  const steps = [
    // npm writes this file when an install completes: a half-finished one has none
    ...(existsSync(join(root, "node_modules/.package-lock.json"))
      ? []
      : [["npm", ["install"]]]),
    [
      "npx",
      [
        ...["turbo", "run", "build", "--filter=@core/integration-kit..."],
        "--output-logs=errors-only",
      ],
    ],
    [
      process.execPath,
      [
        "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
        join(dirname(fileURLToPath(import.meta.url)), "setup.mjs"),
        ...args,
      ],
    ],
  ];
  for (const step of steps) {
    const [command, commandArgs] = step;
    const status = exec(command, commandArgs, root);
    if (status !== 0) {
      // setup.mjs, the last step, prints its own report
      if (step !== steps.at(-1)) {
        console.error(`${[command, ...commandArgs].join(" ")}: failed`);
      }
      return status || 1;
    }
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const agent = /\bnpm\/(\S+)/.exec(process.env.npm_config_user_agent || "");
  process.exitCode = start(
    join(dirname(fileURLToPath(import.meta.url)), ".."),
    {
      found: {
        node: process.versions.node,
        npm: agent
          ? agent[1]
          : String(spawnSync("npm", ["--version"]).stdout || "").trim(),
      },
      args: process.argv.slice(2),
    },
  );
}
