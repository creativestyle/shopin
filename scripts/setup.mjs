// npm run setup: checks config/shop/shopin.config.ts against the integrations in integrations/<id>/<category>,
// and only when everything holds writes the files that make exactly those integrations part of the shop
// (root workspaces, app dependencies, missing env names in .env), then installs and builds the core packages.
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
const DEMO_DEPENDENCIES = {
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
export async function findIntegrations(root) {
  const { CATEGORIES } = await kit();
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
      if (!CATEGORIES.includes(descriptor?.category)) {
        errors.push(
          `${path}/src/descriptor.ts declares the unknown category "${descriptor?.category}". Known categories: ${CATEGORIES.join(", ")}.`,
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
    shop.categories[a.descriptor.category].includes(a.id),
  );
  const vendors = new Set(selected.map((a) => a.id));
  return {
    selected,
    packages: [...selected, ...support.filter((s) => vendors.has(s.id))],
  };
}

/** Config + integrations → the resolved shop, or the errors that stop setup before it writes anything. */
export async function checkShop(root, config) {
  const { resolveShop } = await kitCore();
  const found = await findIntegrations(root);
  const result = resolveShop(config, found.available);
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
  return errors.length
    ? { ok: false, errors }
    : { ok: true, shop: result.shop, ...found };
}

const envName = (line) => /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1];
/** Open and close each block of names setup adds to .env: setup may take back only what lies between the two */
const ENV_HEADER =
  "# Added by npm run setup: read by the configured integrations, set their values";
const ENV_END = "# End of what npm run setup added";

/** .env without the names in setup's closed blocks that none of `read` is, and without the blocks that empties. */
function withoutUnread(env, read) {
  const lines = env.split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const end = lines[i] === ENV_HEADER ? lines.indexOf(ENV_END, i) : -1;
    const next = lines.indexOf(ENV_HEADER, i + 1);
    // A block without its end (written before the end existed) is left as it is
    if (end < 0 || (next >= 0 && next < end)) {
      out.push(lines[i]);
      continue;
    }
    const kept = lines
      .slice(i + 1, end)
      .filter((line) => !envName(line) || read.has(envName(line)));
    if (kept.length) {
      out.push(lines[i], ...kept, ENV_END);
    } else {
      // with the blank line setup put before it
      while (out.at(-1) === "") out.pop();
    }
    i = end;
  }
  return out.join("\n");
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
  // No root script that runs an integration package deleted from integrations/ (one only switched away from stays,
  // for a switch back)
  const onDisk = new Set([...available, ...support].map((p) => p.packageName));
  const runsDeleted = (command) =>
    (command.match(/@integrations\/[\w.-]+/g) ?? []).some(
      (name) => !onDisk.has(name),
    ) ||
    [
      ...command.matchAll(
        /(?:^|[\s"'=]|\.\/)(integrations\/[\w.-]+\/[\w.-]+)/g,
      ),
    ].some(([, path]) => !existsSync(join(root, path)));
  rootJson.scripts = Object.fromEntries(
    Object.entries(rootJson.scripts ?? {}).filter(
      ([, command]) => !runsDeleted(command),
    ),
  );
  update("package.json", json(rootJson));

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

  // .env (when there is one): every variable the configured integrations read is named. Of the names setup added,
  // one goes only with the last integration in integrations/ that reads it: a switch keeps the values typed for it
  const envFile = join(root, ".env");
  if (existsSync(envFile)) {
    const read = (integrations) =>
      new Set(integrations.flatMap(({ descriptor }) => descriptor.env));
    const env = withoutUnread(readFileSync(envFile, "utf8"), read(available));
    const present = new Set(env.split("\n").map(envName));
    const missing = [...read(selected)].filter((name) => !present.has(name));
    update(
      ".env",
      missing.length
        ? `${env.replace(/\n*$/, "\n")}\n${ENV_HEADER}\n${missing.map((n) => `${n}=`).join("\n")}\n${ENV_END}\n`
        : env,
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
const quoted = (ids) =>
  ids.length === 1
    ? `"${ids[0]}"`
    : `[${ids.map((id) => `"${id}"`).join(", ")}]`;

/** config/shop/src/config.generated.ts: the resolved config, importing nothing. */
function generatedConfig(shop) {
  return [
    HEADER,
    "export const config = {",
    `  demo: ${shop.demo},`,
    ...Object.entries(shop.categories)
      .filter(([, ids]) => ids.length)
      .map(([category, ids]) => `  ${category}: ${quoted(ids)},`),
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
    "export const installed: { id: string; integration: IntegrationPackage }[] = [",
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
          "// Only the variables the CMS declares (its descriptor's env)",
          "export const cmsPreview: CmsPreview = preview({",
          ...cms.descriptor.env.map(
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
          "",
          "// No psp with a storefront page: the payment page route answers 404",
          "export const PaymentPage: ComponentType | null = null;",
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
  execFileSync(command, args, { cwd, stdio: "inherit" });

export async function setup(root = REPO, { install = true, exec = run } = {}) {
  const config = await loadConfig(root);
  const checked = await checkShop(root, config);
  if (!checked.ok) {
    return checked;
  }
  const files = await planFiles(root, checked);
  writeFiles(root, files);
  const written = Object.keys(files);
  if (install) {
    for (const [command, ...args] of [
      ["npm", "install"],
      ["npx", "turbo", "run", "setup"],
    ]) {
      try {
        exec(command, args, root);
      } catch {
        // The step printed its own error above; the files are written, so say how to finish or undo
        return { ok: false, written, failed: [command, ...args].join(" ") };
      }
    }
  }
  return { ok: true, shop: checked.shop, written };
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
  // .env is the developer's own and never committed: setup completes it, the check leaves it out
  const errors = Object.keys(await planFiles(root, checked))
    .filter((path) => path !== ".env")
    .map(
      (path) =>
        `setup would change ${path}. Fix: npm run setup, and commit what it writes.`,
    );
  const lockFile = join(root, "package-lock.json");
  if (existsSync(lockFile)) {
    const configured = new Set(
      shopPackages(checked).packages.map((p) => p.path),
    );
    // a package's own entry, not the dependencies npm nests below it
    const locked = Object.keys(readJson(lockFile).packages ?? {}).map((path) =>
      path.split("/").slice(0, 3).join("/"),
    );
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
  if (!result.ok) {
    console.error(
      result.failed
        ? [
            `Setup wrote ${result.written.length ? result.written.join(", ") : "no files"}, then \`${result.failed}\` failed (its output is above).`,
            "To finish: fix the cause and run npm run setup again.",
            "To undo: restore those files and package-lock.json from version control.",
          ].join("\n")
        : `Setup stopped, nothing was changed:\n${result.errors.map((e) => `  - ${e}`).join("\n")}`,
    );
    process.exitCode = 1;
    return;
  }
  const lines = Object.entries(result.shop.categories).map(
    ([category, ids]) => `  ${category}: ${ids.length ? ids.join(", ") : "-"}`,
  );
  console.log(
    `Shop${result.shop.demo ? " (demo on)" : ""}:\n${lines.join("\n")}`,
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
    // SHOPIN_SETUP_NO_INSTALL: check and write only (used by the setup tests)
    report(
      await setup(root, { install: !process.env.SHOPIN_SETUP_NO_INSTALL }),
    );
  }
}
