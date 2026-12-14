// npm run integrations:check: type-checks, lints and tests every installed integration and demo package (each
// vendor's own tests, and the port contracts against each installed integration), then names the integrations that
// are not installed, with the command that installs them. Only configured integrations are installed (npm run setup).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CATEGORIES } from "@core/integration-kit";
import { unmetRequirement } from "@core/integration-kit/core";
import { CONFIG_FILE, findIntegrations, loadConfig } from "./setup.mjs";

/** The command that makes `id` the default of `category`, with every partner the switch needs, or the by-hand step first. */
function installLine(config, available, category, id) {
  const switched = { [category]: id };
  // categories no integration can stay in after the switch: a person removes their line
  const leftOut = [];
  for (const _ of CATEGORIES) {
    const choice = {
      ...Object.fromEntries(CATEGORIES.map((c) => [c, [config[c]].flat()[0]])),
      ...switched,
    };
    const unmet = unmetRequirement(choice, available);
    if (!unmet) {
      break;
    }
    if (unmet.category in switched) {
      // what the switched integration requires goes along
      switched[unmet.needed] = unmet.neededId;
    } else {
      // a default the switch breaks moves to one that works with its new partner
      const fit = available.find(
        (a) =>
          a.descriptor.category === unmet.category &&
          [undefined, choice[unmet.needed]].includes(
            a.descriptor.requires?.[unmet.needed],
          ),
      );
      if (fit) {
        switched[unmet.category] = fit.id;
      } else {
        leftOut.push(
          `${unmet.category} "${unmet.id}" (it requires ${unmet.needed} "${unmet.neededId}")`,
        );
        switched[unmet.category] = undefined;
      }
    }
  }
  const use = `npm run use ${Object.entries(switched)
    .filter(([, value]) => value !== undefined)
    .flat()
    .join(" ")}`;
  return leftOut.length
    ? `leave out ${leftOut.join(", ")} in ${CONFIG_FILE}, then ${use}`
    : use;
}

/** The integrations under integrations/ that are not workspaces, each with the `npm run use` line that adds it. */
export async function notInstalled(root) {
  const { workspaces } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const config = await loadConfig(root);
  const { available } = await findIntegrations(root);
  return available
    .filter((a) => !workspaces.includes(a.path))
    .map(({ id, path, descriptor: { category } }) => ({
      path,
      install: installLine(config, available, category, id),
    }));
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
