// npm run setup: checks config/shop/shopin.config.ts against the integrations in integrations/<id>/<category>,
// and only when everything holds writes the files that make exactly those integrations part of the shop
// (root workspaces, app dependencies, the generated wiring, SETUP-NOTES.md), then installs and builds the core
// packages. At a terminal it also creates and completes .env (setup-env.mjs); without one, and from npm run use, it
// leaves .env alone and lists what is missing. npm run setup gets here through setup-start.mjs.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  KEYS_NOTICE,
  NOTES_FILE,
  NO_ACCOUNT,
  canAsk,
  emptyText,
  envGroups,
  notes,
  readEnv,
  reviewEnv,
  terminalAsk,
  writeEnv,
} from "./setup-env.mjs";
import { QUIET_TURBO } from "./setup-start.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
export const CONFIG_FILE = "config/shop/shopin.config.ts";
const INTEGRATIONS = "integrations";
const APPS = "apps";
const INTEGRATION_SCOPE = "@integrations/";
export const GENERATED = "config/shop/src/integrations.generated.ts";
/** The config alone (`@config/shop/config`): for readers that must not load the integrations, such as the e2e suite */
export const CONFIG_GENERATED = "config/shop/src/config.generated.ts";
/** The package that holds the wiring: it depends on the configured integrations, the BFF on it */
const WIRING_PACKAGE = "config/shop/package.json";
export const DEMO_GENERATED = "apps/presentation/lib/demo.generated.ts";
/** The storefront's server wiring: the configured CMS's preview and the psp's payment page */
export const STOREFRONT_GENERATED =
  "apps/presentation/lib/integrations.generated.ts";
/** The storefront's image hosts with their loaders: client components read it */
export const IMAGES_GENERATED = "apps/presentation/lib/images.generated.ts";
/** The first line of every file setup writes */
const HEADER =
  "// Written by npm run setup from config/shop/shopin.config.ts. Change the config and run setup instead.";
const DEMO_SCOPE = "@demo/";
/** The demo packages each app gets with the demo on, and only then */
export const DEMO_DEPENDENCIES = {
  presentation: [
    "@demo/data-source-selector",
    "@demo/demo-disclaimer",
    "@demo/mock-tracking-tags",
  ],
};

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const dirs = (dir) =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort()
    : [];

/** The kit is a built package: the npm scripts build it before running this file. */
const kit = () => import("@core/integration-kit");
const kitCore = () => import("@core/integration-kit/core");

/**
 * Every package under integrations/<id>/<folder>: those with src/descriptor.ts are integrations, the rest
 * (a vendor's core, migration tools) are support folders that come with any integration of that vendor.
 */
export async function findIntegrations(root, config) {
  const categories = (await kitCore()).knownCategories(config);
  const available = [];
  const support = [];
  const errors = [];
  for (const id of dirs(join(root, INTEGRATIONS))) {
    for (const folder of dirs(join(root, INTEGRATIONS, id))) {
      const path = `${INTEGRATIONS}/${id}/${folder}`;
      if (!existsSync(join(root, path, "package.json"))) {
        continue;
      }
      const packageName = readJson(join(root, path, "package.json")).name;
      const file = join(root, path, "src/descriptor.ts");
      if (!existsSync(file)) {
        support.push({ id, path, packageName });
        continue;
      }
      const { descriptor } = await import(pathToFileURL(file).href);
      if (!categories.includes(descriptor?.category)) {
        errors.push(
          `${path}/src/descriptor.ts declares the unknown category "${descriptor?.category}". Known categories: ${categories.join(", ")}. Fix: use one of them, or declare it in the shop config: categories: ['${descriptor?.category}'].`,
        );
        continue;
      }
      if (descriptor.category !== folder) {
        errors.push(
          `${path}/src/descriptor.ts declares category "${descriptor?.category}"; the folder must be named after its category.`,
        );
        continue;
      }
      available.push({ id, path, packageName, descriptor });
    }
  }
  return { available, support, errors };
}

let configLoads = 0;

export async function loadConfig(root) {
  const file = join(root, CONFIG_FILE);
  // A new query string per load (a timestamp repeats within a millisecond): `npm run use` reads the config again after changing it
  const url = `${pathToFileURL(file).href}?load=${++configLoads}`;
  return (await import(url)).default;
}

/** The configured integrations, and with them their vendors' support folders: the shop's packages. */
function shopPackages({ shop, available, support }) {
  const selected = available.filter((a) =>
    inUse(shop, a.descriptor.category).includes(a.id),
  );
  const vendors = new Set(selected.map((a) => a.id));
  return {
    selected,
    packages: [...selected, ...support.filter((s) => vendors.has(s.id))],
  };
}

/** Config + integrations → the resolved shop, or the errors that stop setup before it writes anything. */
export async function checkShop(root, config, env = process.env) {
  const { resolveShop } = await kitCore();
  const found = await findIntegrations(root, config);
  const result = resolveShop(config, found.available, setEnv(root, env));
  const errors = [...found.errors, ...(result.ok ? [] : result.errors)];
  if (!errors.length) {
    // A shop package that depends on an integration package the shop will not install (npm would look for it on
    // the registry): deleted from integrations/, or not configured
    const present = new Set(
      [...found.available, ...found.support].map((p) => p.packageName),
    );
    const { packages } = shopPackages({ shop: result.shop, ...found });
    const installed = new Set(packages.map((p) => p.packageName));
    for (const { path, packageName } of packages) {
      const pkg = readJson(join(root, path, "package.json"));
      for (const dep of Object.keys({
        ...pkg.dependencies,
        ...pkg.devDependencies,
        ...pkg.peerDependencies,
      })) {
        if (dep.startsWith(INTEGRATION_SCOPE) && !installed.has(dep)) {
          errors.push(
            present.has(dep)
              ? `${packageName} depends on ${dep}, which the config does not use. Fix: configure it, or switch away from ${packageName}.`
              : `${packageName} depends on ${dep}, which is not in ${INTEGRATIONS}/. Fix: restore it, or switch away from ${packageName}.`,
          );
        }
      }
    }
  }
  if (result.ok) {
    errors.push(...returnsCostErrors(root, result.shop.returns));
  }
  return errors.length
    ? { ok: false, errors }
    : { ok: true, shop: result.shop, ...found };
}

/** Returns on: a cost for the currency of every language in config/locales.json, as the storefront shows one. */
function returnsCostErrors(root, returns) {
  if (!returns?.enabled) {
    return [];
  }
  const locales = readJson(join(root, "config/locales.json"));
  const currencies = [
    ...new Set(Object.values(locales).map((l) => l.currency)),
  ];
  return currencies
    .filter((currency) => !Object.hasOwn(returns.cost, currency))
    .map(
      (currency) =>
        `returns.cost has no ${currency}, the currency of a language in config/locales.json. Fix: add it, e.g. cost: { ${currency}: 0 } (minor units, 0 = free).`,
    );
}

/**
 * What .env lacks and what it holds for nothing: the variables the configured integrations read that neither .env nor
 * the environment names and `unset` does not already list, and the names .env gives a value other than
 * .env.example's that an integration in integrations/ declares under its vendor's prefix but no configured one reads
 * (a deleted package's names are not known).
 */
function envNames(root, { shop, available }, env, unset) {
  const inFile = readEnv(root);
  const template = readEnv(root, ".env.example");
  const present = { ...inFile, ...env };
  const names = (a) => [
    ...a.descriptor.env,
    ...(a.descriptor.optionalEnv ?? []),
  ];
  const configured = (a) => inUse(shop, a.descriptor.category).includes(a.id);
  const read = new Set(available.filter(configured).flatMap(names));
  // an integration's own names carry its vendor's prefix; others (FRONTEND_URL) the apps read too
  const declared = new Set(
    available.flatMap((a) =>
      names(a).filter((name) =>
        name.startsWith(`${a.id.toUpperCase().replaceAll("-", "_")}_`),
      ),
    ),
  );
  return {
    missingEnv: [...read].filter(
      (name) => !(name in present) && !unset.includes(name),
    ),
    unusedEnv: Object.keys(inFile).filter(
      (name) =>
        declared.has(name) &&
        !read.has(name) &&
        inFile[name] &&
        inFile[name] !== template[name],
    ),
  };
}

/**
 * .env.example in blocks: each starts at a `# ---` / title / `# ---` header (the text before the first is a block
 * too). `vendor` is the folder a title names as integrations/<vendor>, else undefined.
 */
export const envBlocks = (text) =>
  text.split(/^(?=# -+\r?\n# .*\r?\n# -+\r?\n)/m).map((block) => {
    const title = /^# -+\r?\n(# [^\r\n]*)/.exec(block)?.[1] ?? "";
    return {
      text: block,
      title,
      vendor: /\bintegrations\/([\w-]+)/.exec(title)?.[1],
    };
  });

/** The ids a resolved shop uses for a category, SHOPin's or its own. */
const inUse = (shop, category) =>
  Object.hasOwn(shop.categories, category)
    ? shop.categories[category]
    : shop.own[category];

/** The variables with a non-empty value as the BFF reads them: .env, where the environment does not set them already. */
function setEnv(root, env) {
  const merged = { ...readEnv(root), ...env };
  return new Set(Object.keys(merged).filter((name) => merged[name]));
}

/** The files setup writes for a resolved shop: { relative path: new content }, only those that change. */
export async function planFiles(root, { shop, available, support }) {
  const { selected, packages } = shopPackages({ shop, available, support });
  // The configured (default) psp, when its package brings a storefront page (`exports["./page"]`)
  const psp = selected.find(
    (a) => a.descriptor.category === "psp" && a.id === shop.categories.psp[0],
  );
  const pspPage =
    psp && readJson(join(root, psp.path, "package.json")).exports?.["./page"]
      ? psp
      : undefined;
  const exported = (a, entry) =>
    readJson(join(root, a.path, "package.json")).exports?.[entry];
  // The configured integrations that serve images (`exports["./images"]`), and the configured (default) CMS's
  // preview (`exports["./preview"]`)
  const imageSources = selected.filter((a) => exported(a, "./images"));
  const cmsPreview = selected.find(
    (a) =>
      a.descriptor.category === "cms" &&
      a.id === shop.categories.cms[0] &&
      exported(a, "./preview"),
  );
  const names = new Set(packages.map((p) => p.packageName));
  const files = {};
  const update = (path, content) => {
    const file = join(root, path);
    if (!existsSync(file) || readFileSync(file, "utf8") !== content) {
      files[path] = content;
    }
  };

  // Root workspaces: only the configured integrations are part of the shop
  const rootJson = readJson(join(root, "package.json"));
  rootJson.workspaces = [
    ...rootJson.workspaces.filter((w) => !w.startsWith(`${INTEGRATIONS}/`)),
    ...packages.map((p) => p.path).sort(),
  ];
  update("package.json", json(rootJson));

  // No .env.example block of a vendor deleted from integrations/ (its title names the folder; one only switched
  // away from stays, for a switch back)
  if (existsSync(join(root, ".env.example"))) {
    const blocks = envBlocks(readFileSync(join(root, ".env.example"), "utf8"));
    const kept = blocks.filter(
      ({ vendor }) => !vendor || existsSync(join(root, INTEGRATIONS, vendor)),
    );
    update(
      NOTES_FILE,
      await formatted(root, NOTES_FILE, notes(envGroups(selected, kept, shop))),
    );
    if (kept.length < blocks.length) {
      update(
        ".env.example",
        kept
          .map(({ text }) => text)
          .join("")
          .replace(/(\r?\n)*$/, "\n"),
      );
    }
  }

  // Apps: no dependency on an integration that is not configured (npm would look for it on the registry)
  for (const app of dirs(join(root, APPS))) {
    const path = `${APPS}/${app}/package.json`;
    if (!existsSync(join(root, path))) {
      continue;
    }
    const pkg = readJson(join(root, path));
    for (const field of ["dependencies", "devDependencies"]) {
      for (const dep of Object.keys(pkg[field] ?? {})) {
        if (
          (dep.startsWith(INTEGRATION_SCOPE) && !names.has(dep)) ||
          dep.startsWith(DEMO_SCOPE)
        ) {
          delete pkg[field][dep];
        }
      }
    }
    pkg.dependencies ??= {};
    if (app === "presentation") {
      for (const { packageName } of [
        ...imageSources,
        cmsPreview ?? [],
        pspPage ?? [],
      ].flat()) {
        pkg.dependencies[packageName] = "*";
      }
    }
    // The demo's packages only in the demo: a shop build contains none of it
    for (const dep of shop.demo ? (DEMO_DEPENDENCIES[app] ?? []) : []) {
      pkg.dependencies[dep] = "*";
    }
    // Sorted like npm writes them, so switching back gives the same file
    pkg.dependencies = Object.fromEntries(
      Object.entries(pkg.dependencies).sort(([a], [b]) => a.localeCompare(b)),
    );
    update(path, json(pkg));
  }

  // The wiring package depends on exactly the configured integrations (and the demo's selection reader)
  const wiringPath = join(root, WIRING_PACKAGE);
  if (existsSync(wiringPath)) {
    const wiring = readJson(wiringPath);
    const dependencies = Object.fromEntries(
      Object.entries(wiring.dependencies ?? {}).filter(
        ([dep]) =>
          !dep.startsWith(INTEGRATION_SCOPE) && !dep.startsWith(DEMO_SCOPE),
      ),
    );
    for (const { packageName } of selected) {
      dependencies[packageName] = "*";
    }
    if (shop.demo) {
      dependencies["@demo/data-source-header-reader"] = "*";
    }
    wiring.dependencies = Object.fromEntries(
      Object.entries(dependencies).sort(([a], [b]) => a.localeCompare(b)),
    );
    update(WIRING_PACKAGE, json(wiring));
  }

  // The config alone, and the BFF's wiring: the config and one import per installed integration
  update(
    CONFIG_GENERATED,
    await formatted(root, CONFIG_GENERATED, generatedConfig(shop)),
  );
  update(
    GENERATED,
    await formatted(root, GENERATED, generatedWiring(shop, selected)),
  );
  if (existsSync(join(root, "apps/presentation"))) {
    update(
      STOREFRONT_GENERATED,
      await formatted(
        root,
        STOREFRONT_GENERATED,
        generatedStorefront(pspPage, cmsPreview),
      ),
    );
    update(
      IMAGES_GENERATED,
      await formatted(root, IMAGES_GENERATED, generatedImages(imageSources)),
    );
    update(
      DEMO_GENERATED,
      await formatted(
        root,
        DEMO_GENERATED,
        await generatedDemo(shop, selected),
      ),
    );
  }

  return files;
}

/** Formatted like the rest of the folder it lands in (its Prettier config). */
async function formatted(root, path, text) {
  const prettier = await import("prettier");
  const filepath = join(root, path);
  const options = await prettier.resolveConfig(filepath);
  return prettier.format(text, { ...options, filepath });
}

const camel = (text) => text.replace(/[-_/]+(\w)/g, (_, c) => c.toUpperCase());
/** A category's ids as the config wrote them: an id, or `{ use, options }` when the config gives it options. */
const choices = (shop, category, ids) => {
  const literals = ids.map((id) => {
    const options = shop.options[category]?.[id];
    return JSON.stringify(options ? { use: id, options } : id);
  });
  return literals.length === 1 ? literals[0] : `[${literals.join(", ")}]`;
};

/** config/shop/src/config.generated.ts: the resolved config, importing nothing. */
function generatedConfig(shop) {
  return [
    HEADER,
    "export const config = {",
    `  demo: ${shop.demo},`,
    ...(shop.allowDemoInProduction ? ["  allowDemoInProduction: true,"] : []),
    ...(Object.keys(shop.own).length
      ? [`  categories: ${JSON.stringify(Object.keys(shop.own))} as const,`]
      : []),
    ...Object.entries({ ...shop.categories, ...shop.own })
      .filter(([, ids]) => ids.length)
      .map(
        ([category, ids]) => `  ${category}: ${choices(shop, category, ids)},`,
      ),
    ...(shop.returns ? [`  returns: ${JSON.stringify(shop.returns)},`] : []),
    "};",
    "",
  ].join("\n");
}

/** config/shop/src/integrations.generated.ts: the config (re-exported), and the `integration` export of each package. */
function generatedWiring(shop, selected) {
  const lines = [
    HEADER,
    'import type { IntegrationPackage } from "@core/integration-kit";',
    ...selected.map(
      (a) =>
        `import { integration as ${camel(`${a.id}-${a.descriptor.category}`)} } from "${a.packageName}";`,
    ),
    "",
    'export { config } from "./config.generated";',
    "",
    ...(shop.demo
      ? [
          "// The demo: a visitor's choice of integrations, from the x-integrations header",
          'export { readSelection } from "@demo/data-source-header-reader";',
        ]
      : [
          "// No demo: no request can choose its integrations",
          "export const readSelection: ((request: { headers: Record<string, unknown> }) => string | undefined) | undefined = undefined;",
        ]),
    "",
    "export const installed: { id: string; integration: IntegrationPackage<string> }[] = [",
    ...selected.map(
      (a) =>
        `  { id: "${a.id}", integration: ${camel(`${a.id}-${a.descriptor.category}`)} },`,
    ),
    "];",
    "",
  ];
  return lines.join("\n");
}

/** apps/presentation/lib/integrations.generated.ts (server only): the configured CMS's preview and the psp's payment page (null without them). */
function generatedStorefront(pspPage, cms) {
  return [
    HEADER,
    'import "server-only";',
    ...(cms
      ? [
          'import type { CmsPreview } from "@core/integration-kit";',
          `import { preview } from "${cms.packageName}/preview";`,
          "",
          "// Only the variables the CMS declares (its descriptor's env and optionalEnv)",
          "export const cmsPreview: CmsPreview = preview({",
          ...[...cms.descriptor.env, ...(cms.descriptor.optionalEnv ?? [])].map(
            (name) => `  ${name}: process.env.${name},`,
          ),
          "});",
        ]
      : [
          'import type { CmsPreview } from "@core/integration-kit";',
          "",
          "// No CMS preview: the draft route answers 404",
          "export const cmsPreview: CmsPreview | null = null;",
        ]),
    ...(pspPage
      ? [`export { PaymentPage } from "${pspPage.packageName}/page";`]
      : [
          'import type { ComponentType } from "react";',
          'import type { PaymentPageProps } from "@core/contracts/cart/payment-method";',
          "",
          "// No psp with a storefront page: the payment page route answers 404",
          "export const PaymentPage: ComponentType<PaymentPageProps> | null = null;",
        ]),
    "",
  ].join("\n");
}

/** apps/presentation/lib/images.generated.ts: the `images` list of each configured integration that serves images. */
function generatedImages(sources) {
  const name = (a) => camel(`${a.id}-${a.descriptor.category}`);
  return [
    HEADER,
    'import type { ImageSource } from "@core/integration-kit";',
    ...sources.map(
      (a) => `import { images as ${name(a)} } from "${a.packageName}/images";`,
    ),
    "",
    `export const imageSources: readonly ImageSource[] = [${sources.map((a) => `...${name(a)}`).join(", ")}];`,
    "",
  ].join("\n");
}

/**
 * apps/presentation/lib/demo.generated.ts: with the demo on, its components and what the switcher offers (the
 * installed integrations by their declared name and description, and every selection that can work); else null.
 */
async function generatedDemo(shop, selected) {
  const header = [HEADER];
  if (!shop.demo) {
    return [
      ...header,
      'import type { DemoBuild } from "./demo";',
      "",
      "export const demo: DemoBuild | null = null;",
      "",
    ].join("\n");
  }
  const { CATEGORIES } = await kit();
  const { encodeSelection, defaultSelection, isValidSelection } =
    await kitCore();
  const available = selected.map(({ id, descriptor }) => ({ id, descriptor }));
  let selections = [{}];
  for (const category of CATEGORIES) {
    const ids = shop.categories[category];
    selections = ids.length
      ? selections.flatMap((s) => ids.map((id) => ({ ...s, [category]: id })))
      : selections;
  }
  const integrations = Object.fromEntries(
    CATEGORIES.map((category) => [
      category,
      shop.categories[category].map((id) => {
        const { name, description, requires } = available.find(
          (a) => a.id === id && a.descriptor.category === category,
        ).descriptor;
        return { id, name, description, ...(requires ? { requires } : {}) };
      }),
    ]),
  );
  const build = {
    integrations,
    defaultSelection: encodeSelection(defaultSelection(shop)),
    selections: selections
      .filter((s) => isValidSelection(s, shop, available))
      .map(encodeSelection),
  };
  return [
    ...header,
    'import { DemoDisclaimerModal } from "@demo/demo-disclaimer";',
    'import { MockTrackingTags } from "@demo/mock-tracking-tags";',
    'import { IntegrationSelector } from "@demo/data-source-selector";',
    'import type { DemoBuild } from "./demo";',
    "",
    "export const demo: DemoBuild | null = {",
    "  components: { DisclaimerModal: DemoDisclaimerModal, TrackingTags: MockTrackingTags, Selector: IntegrationSelector },",
    `  ...${JSON.stringify(build)},`,
    "};",
    "",
  ].join("\n");
}

export function writeFiles(root, files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

const run = (command, args, cwd) =>
  execFileSync(command, args, {
    cwd,
    stdio: "inherit",
    env: { ...process.env, ...QUIET_TURBO },
  });

/** The required variables of the configured integrations that neither .env nor the environment sets (or sets empty). */
function unsetEnv(root, { shop, available }, env) {
  const values = { ...readEnv(root), ...env };
  return [
    ...new Set(
      available
        .filter((a) => inUse(shop, a.descriptor.category).includes(a.id))
        .flatMap(({ descriptor }) => descriptor.env),
    ),
  ].filter((name) => !values[name]);
}

/** The config checked as if every variable that can give an option were set: ok when nothing else is wrong. */
async function checkWithoutUnset(root, config, env) {
  const { available } = await findIntegrations(root, config);
  const given = available
    .flatMap((a) => Object.values(a.descriptor.options))
    .filter((option) => option.env)
    .map((option) => [option.env, "set"]);
  return checkShop(root, config, { ...env, ...Object.fromEntries(given) });
}

/**
 * `dotenv` runs the .env step: `{ ask }`, with no `ask` when nobody can type. Left out (npm run use), .env is not
 * touched. `steps` in the result: what was done, each with its status in a word.
 */
export async function setup(
  root = REPO,
  { install = true, exec = run, env = process.env, dotenv } = {},
) {
  const config = await loadConfig(root);
  let checked = await checkShop(root, config, env);
  const refused = checked;
  if (!checked.ok && dotenv) {
    // A variable alone is missing: the .env step asks for it, or the report lists it
    checked = await checkWithoutUnset(root, config, env);
  }
  if (!checked.ok) {
    return refused;
  }
  let files = await planFiles(root, checked);
  const steps = [["Shop config", refused.ok ? "done" : "failed"]];
  let groups;
  if (dotenv) {
    const template = join(root, ".env.example");
    const example =
      files[".env.example"] ??
      (existsSync(template) ? readFileSync(template, "utf8") : "");
    groups = envGroups(
      shopPackages(checked).selected,
      envBlocks(example),
      checked.shop,
    );
    const { stopped, status, detail } = await writeEnv(root, {
      ...{ groups, example, env, log: console.log },
      ask: dotenv.ask,
    });
    if (stopped) {
      steps.push([".env", "skipped", "stopped at a prompt"]);
      return {
        ok: false,
        errors: ["stopped at a prompt"],
        exitCode: 130,
        steps,
      };
    }
    steps.push([".env", status, detail]);
    const again = await checkShop(root, config, env);
    if (!again.ok && dotenv.ask) {
      return { ...again, steps };
    }
    steps[0][1] = "done";
    // A file may have been saved while the prompts waited
    files = await planFiles(root, checked);
  }
  writeFiles(root, files);
  const written = Object.keys(files);
  steps.push(["Wiring", "done", written.join(", ") || "nothing to change"]);
  for (const [command, ...args] of install
    ? [
        ["npm", "install"],
        ["npx", "turbo", "run", "setup"],
      ]
    : []) {
    const step = [command, ...args].join(" ");
    try {
      exec(command, args, root);
      steps.push([step, "done"]);
    } catch {
      // The step printed its own error above; the files are written, so say how to finish or undo
      steps.push([step, "failed"]);
      return { ok: false, written, failed: step, steps };
    }
  }
  if (!install) {
    steps.push(["npm install", "skipped", "SHOPIN_SETUP_NO_INSTALL"]);
  }
  const unset = unsetEnv(root, checked, env);
  return {
    ok: true,
    shop: checked.shop,
    written,
    steps,
    unset,
    ...envNames(root, checked, env, unset),
    // at a terminal .env alone counts: npm run dev passes only the shell's NEXT_* variables on
    ...(dotenv && {
      review: { ...reviewEnv(root, groups, dotenv.ask ? {} : env), groups },
    }),
  };
}

/**
 * npm run config:check: setup's dry run. Fails when setup would change a file, or when package-lock.json (what
 * `npm ci` installs) holds an integration package the config does not use.
 */
export async function configCheck(root = REPO) {
  const checked = await checkShop(root, await loadConfig(root));
  if (!checked.ok) {
    return checked;
  }
  const errors = Object.keys(await planFiles(root, checked)).map(
    (path) =>
      `setup would change ${path}. Fix: npm run setup, and commit what it writes.`,
  );
  const lockFile = join(root, "package-lock.json");
  if (existsSync(lockFile)) {
    const configured = new Set(
      shopPackages(checked).packages.map((p) => p.path),
    );
    // a package's own entry, not the dependencies npm nests below it; npm keeps a workspace dropped from the root
    // package.json as `extraneous`
    const locked = Object.entries(readJson(lockFile).packages ?? {})
      .filter(([, entry]) => !entry.extraneous)
      .map(([path]) => path.split("/").slice(0, 3).join("/"));
    for (const path of new Set(locked)) {
      if (path.startsWith(`${INTEGRATIONS}/`) && !configured.has(path)) {
        errors.push(
          `${path} is installed (package-lock.json) but not configured. Fix: npm run setup.`,
        );
      }
    }
  }
  return { ok: !errors.length, errors };
}

export function report(result) {
  const statuses = (result.steps ?? [["Shop config", "failed"]])
    .map(
      ([step, status, detail]) =>
        `${step}: ${status}${detail ? ` (${detail})` : ""}`,
    )
    .join("\n");
  if (!result.ok) {
    console.log(statuses);
    console.error(
      result.failed
        ? [
            `Setup wrote ${result.written.length ? result.written.join(", ") : "no files"}, then \`${result.failed}\` failed (its output is above).`,
            "To finish: fix the cause and run npm run setup again.",
            "To undo: restore those files and package-lock.json from version control.",
          ].join("\n")
        : `Setup stopped, nothing ${result.steps?.some(([step, status]) => step === ".env" && status !== "skipped") ? "outside .env " : ""}was changed:\n${result.errors.map((e) => `  - ${e}`).join("\n")}`,
    );
    process.exitCode = result.exitCode ?? 1;
    return;
  }
  const lines = Object.entries({
    ...result.shop.categories,
    ...result.shop.own,
  }).map(
    ([category, ids]) => `  ${category}: ${ids.length ? ids.join(", ") : "-"}`,
  );
  console.log(
    `Shop${result.shop.demo ? " (demo on)" : ""}:\n${lines.join("\n")}`,
  );
  console.log(statuses);
  if (result.unusedEnv.length) {
    console.log(
      `No configured integration reads (remove from .env): ${result.unusedEnv.join(", ")}`,
    );
  }
  if (result.review) {
    reportReview(result.review);
    if (result.steps.some(([, status]) => status === "failed")) {
      process.exitCode = 1;
    }
    return;
  }
  if (result.unset.length) {
    // Without them the BFF does not start (a demo leaves their integration out)
    console.log("npm run setup, in a terminal, asks for the required ones:");
    console.log(`Set before starting the BFF: ${result.unset.join(", ")}`);
  }
  if (result.missingEnv.length) {
    console.log(
      `Set in .env (described in .env.example): ${result.missingEnv.join(", ")}`,
    );
  }
}

/** The end of npm run setup: the values still to give, where the shop runs, and what the keys are for. */
function reportReview({ empty, invalid, groups }) {
  if (empty.length) {
    console.log(
      `Still empty (set in .env, or in the environment of a deployment; required ones before starting the BFF):\n${emptyText(groups, empty)}`,
    );
  }
  if (invalid.length) {
    console.log(`Invalid:\n${invalid.map((i) => `  ${i}`).join("\n")}`);
  }
  console.log(
    [
      // the first group is every shop's own; a second needs an account
      ...(groups.length > 1 ? [] : [NO_ACCOUNT]),
      "Storefront: http://localhost:3000",
      "BFF: http://localhost:4000/bff",
      "Next: npm run dev",
      KEYS_NOTICE,
    ].join("\n"),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.env.SHOPIN_ROOT ?? REPO;
  if (process.argv.includes("--check")) {
    const result = await configCheck(root);
    if (!result.ok) {
      console.error(
        `The shop is not what its config asks for:\n${result.errors.map((e) => `  - ${e}`).join("\n")}`,
      );
      process.exitCode = 1;
    }
  } else {
    const ask = canAsk(process.stdin, process.stdout, process.env)
      ? terminalAsk()
      : undefined;
    report(
      await setup(root, {
        // SHOPIN_SETUP_NO_INSTALL: check and write only (used by the setup tests)
        install: !process.env.SHOPIN_SETUP_NO_INSTALL,
        // --no-env: npm run use switches integrations and leaves .env alone
        dotenv: process.argv.includes("--no-env") ? undefined : { ask },
      }),
    );
  }
}
