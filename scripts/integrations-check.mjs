// npm run integrations:check: type-checks, lints and tests every installed integration and demo package (each
// vendor's own tests, and the port contracts against each installed integration), then names the integrations that
// are not installed, with the command that installs them. Only configured integrations are installed (npm run setup).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findIntegrations, loadConfig } from "./setup.mjs";

/** The integrations under integrations/ that are not workspaces, each with the `npm run use` line that adds it. */
export async function notInstalled(root) {
  const { workspaces } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const config = await loadConfig(root);
  const { available } = await findIntegrations(root);
  return available
    .filter((a) => !workspaces.includes(a.path))
    .map(({ id, path, descriptor: { category, requires = {} } }) => {
      // A partner it requires goes along when the config's default is another one
      const partners = Object.entries(requires).filter(
        ([needed, neededId]) => [config[needed]].flat()[0] !== neededId,
      );
      const pairs = [[category, id], ...partners].flat().join(" ");
      return { path, install: `npm run use ${pairs}` };
    });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const { status } = spawnSync(
    "npx",
    [
      "turbo",
      "run",
      "check-types",
      "lint",
      "test",
      "--filter=./integrations/*/*",
      "--filter=./demo/*",
    ],
    { cwd: root, stdio: "inherit" },
  );
  const missing = await notInstalled(root);
  if (missing.length) {
    console.log(
      `\nNot checked, not installed:\n${missing.map((m) => `  ${m.path}: ${m.install}`).join("\n")}`,
    );
  }
  process.exitCode = status ?? 1;
}
