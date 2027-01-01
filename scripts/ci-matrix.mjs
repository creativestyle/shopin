// The legs of .github/workflows/integrations.yml: every `npm run use` key the committed config does not use, and
// every integration package removed in turn (each part on its own, each whole vendor with its core), with and
// without the demo. `node scripts/ci-matrix.mjs` prints them for the workflow's matrix; `node scripts/ci-matrix.mjs
// apply <name>` makes this checkout that leg: `npm run use`'s edit, or the removal (then the workflow runs setup).
// A leg reaches no project, and its shop config holds on its own: an integration that declares demo options (the
// demo project's stores) gets them as stand-ins, as its credentials get stand-ins.
import { rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  REQUIRED_CATEGORIES,
  knownCategories,
} from "@core/integration-kit/core";
import { CONFIG_FILE, findIntegrations, loadConfig } from "./setup.mjs";
import { idOf, keyText, use, withDemo } from "./use.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");

const fits = (config, a) =>
  Object.entries(a.descriptor.requires ?? {}).every(
    ([category, id]) => config[category] && idOf(config[category]) === id,
  );

/** `config` with each category whose pairing fails switched to an integration that fits, else left out. */
function paired(config, available, categories) {
  const next = { ...config };
  for (const category of categories) {
    const of = available.filter((a) => a.descriptor.category === category);
    if (next[category] === undefined) continue;
    // an id not on disk does not fit either
    const current = of.find((a) => a.id === idOf(next[category]));
    if (current && fits(next, current)) continue;
    const other = of.find((a) => fits(next, a));
    if (other) next[category] = other.id;
    else delete next[category];
  }
  return next;
}

export async function legs(root = REPO) {
  const shop = await loadConfig(root);
  const { available, support } = await findIntegrations(root, shop);
  // the shop's own categories (`categories`) go into every leg's config as they are
  const { demo, categories: own, ...base } = shop;
  // a choice with options counts as its integration
  const ids = Object.fromEntries(
    Object.entries(base).map(([category, choice]) => [category, idOf(choice)]),
  );
  const categories = knownCategories(shop);
  const uses = available
    .filter((a) => ids[a.descriptor.category] !== a.id)
    .flatMap((a) => {
      const target = paired(
        { ...ids, [a.descriptor.category]: a.id, ...a.descriptor.requires },
        available,
        categories,
      );
      if (Object.keys(ids).some((category) => !(category in target))) {
        throw new Error(`${a.path}: npm run use cannot leave a category out`);
      }
      const switched = Object.entries(target).filter(
        ([category, id]) => ids[category] !== id,
      );
      // npm run use refuses to switch away from a choice with options (they would be lost), even the demo's own
      if (switched.some(([category]) => typeof base[category] === "object")) {
        return [];
      }
      const use = switched.flat();
      return [{ name: `use ${use.join(" ")}`, use }];
    });
  const units = [
    ...available.map((a) => ({ name: a.path, remove: [a.path], gone: [a] })),
    ...[...new Set(available.map((a) => a.id))].map((id) => ({
      name: `integrations/${id}`,
      remove: [`integrations/${id}`],
      vendor: id,
      gone: [...available, ...support].filter((p) => p.id === id),
    })),
  ];
  const removals = units.flatMap(({ name, remove, vendor, gone }) => {
    const left = available.filter((a) => !gone.includes(a));
    const config = {};
    for (const category of categories) {
      const of = left.filter((a) => a.descriptor.category === category);
      // the shop's own choice while its integration is left, options and all
      const choice = of.some((a) => a.id === ids[category])
        ? base[category]
        : (
            of.find((a) => a.id === "mock") ??
            (REQUIRED_CATEGORIES.includes(category) ? of[0] : undefined)
          )?.id;
      if (choice) config[category] = choice;
    }
    // npm ls must list none of it: its packages, and for a whole vendor its SDKs (named after it)
    // (its own packages, an `@<vendor>/` scope, a package named after it; not another package that merely contains
    // its name, such as the demo's mock tags)
    const absent = vendor
      ? `@integrations/${vendor}-|@${vendor}/|\\s${vendor}@`
      : gone.map((p) => `${p.packageName}@`).join("|");
    return [false, true].map((demo) => ({
      name: `remove ${name}${demo ? " (demo)" : ""}`,
      remove,
      // each bare id with its demo options (the demo project's stores)
      config: Object.fromEntries(
        Object.entries(paired(config, left, categories)).map(([c, choice]) => [
          c,
          withDemo(
            left.filter((a) => a.descriptor.category === c),
            choice,
          ),
        ]),
      ),
      own,
      demo,
      absent,
    }));
  });
  // two parts of a vendor that need each other give one leg
  const unique = uses.filter(
    (leg, i) => uses.findIndex((l) => l.name === leg.name) === i,
  );
  return [...unique, ...removals];
}

/** A leg's shop config, written whole: a choice per category, and the shop's own categories as they are. */
function writeConfig(root, config, own) {
  writeFileSync(
    join(root, CONFIG_FILE),
    `import type { ShopConfig } from "@core/integration-kit";\n\nexport default {\n  demo: false,\n${own ? `  categories: ${JSON.stringify(own)},\n` : ""}${Object.entries(
      config,
    )
      .map(
        ([category, choice]) =>
          `  ${keyText(category, '"')}: ${JSON.stringify(choice)},`,
      )
      .join(
        "\n",
      )}\n} satisfies ShopConfig${own?.length ? `<${own.map((c) => `"${c}"`).join(" | ")}>` : ""};\n`,
  );
}

export async function apply(root, name) {
  const leg = (await legs(root)).find((l) => l.name === name);
  if (!leg) throw new Error(`No leg "${name}"`);
  // a use leg runs npm run use itself, through the demo so the switch takes its integration's demo options
  // (npm run use refuses an integration with a required option it is not given); off keeps them
  const steps = leg.use ? [["demo"], leg.use, ["demo", "off"]] : [];
  if (!leg.use) {
    for (const path of leg.remove) {
      rmSync(join(root, path), { recursive: true, force: true });
    }
    writeConfig(root, leg.config, leg.own);
    if (leg.demo) steps.push(["demo"]);
  }
  for (const args of steps) {
    const result = await use(root, args);
    if (!result.ok) throw new Error(result.errors.join("\n"));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.env.SHOPIN_ROOT ?? REPO;
  const [command, name] = process.argv.slice(2);
  if (command === "apply") await apply(root, name);
  else console.log(JSON.stringify(await legs(root)));
}
