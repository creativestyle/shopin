// Every variable the hosting project needs is in the README's table, and every secret there is a sensitive runtime
// variable that no file of the config sets. Run: node --test infra/upsun/*.test.mjs
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

const root = join(import.meta.dirname, "../..");
const read = (path) => readFileSync(join(root, path), "utf8");
const config = parse(read("infra/upsun/config.yaml"));
// In a project that deploys, also the copy Upsun reads
const deployed = existsSync(join(root, ".upsun/config.yaml"))
  ? parse(read(".upsun/config.yaml"))
  : { applications: {} };

// Read by the apps, but not the hosting project's to set
const notHostVariables = {
  PORT: "Upsun sets it",
  TZ: "the runtime's",
  NEXT_RUNTIME: "Next.js sets it",
  E2E_TEST: "end-to-end stack only",
  SHOP_ENV_SPEC_A: "a test fixture's",
  SHOP_ENV_SPEC_B: "a test fixture's",
};

// The one secret the build reads, and why hiding it there would protect nothing
const buildSecrets = {
  NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: "Next.js writes it into the build output",
};

const rows = new Map(
  [
    ...read("infra/upsun/README.md").matchAll(
      /^\| `([A-Z0-9_]+)` *\|(.*)\|$/gm,
    ),
  ].map(([, name, cells]) => [
    name,
    cells.split("|").map((cell) => cell.trim()),
  ]),
);

function sourceFiles(dir) {
  return readdirSync(join(root, dir), { recursive: true })
    .filter((path) => /\.(ts|tsx|mjs|js)$/.test(path))
    .filter(
      (path) =>
        !/(^|\/)(node_modules|\.next|dist|__tests__|__mocks__)\/|\.(test|spec)\.|\.d\.ts$/.test(
          path,
        ),
    )
    .map((path) => join(dir, path));
}

function namesRead() {
  const names = new Set();
  for (const [, name] of read(".env.example").matchAll(
    /^#?\s*([A-Z][A-Z0-9_]+)=/gm,
  ))
    names.add(name);
  for (const file of [
    ...sourceFiles("apps/bff/src"),
    ...sourceFiles("apps/presentation"),
    ...readdirSync(join(root, "core"))
      .map((name) => `core/${name}/src`)
      .filter((dir) => existsSync(join(root, dir)))
      .flatMap(sourceFiles),
  ]) {
    // process.env.NAME (also as a parameter: env.NAME), or ConfigService: .get('NAME'), .getOrThrow<string>('NAME')
    for (const [, fromEnv, fromConfig] of read(file).matchAll(
      /\benv\.([A-Z][A-Z0-9_]*)|\.get(?:OrThrow)?(?:<[^(]*>)?\(\s*['"]([A-Z][A-Z0-9_]*)['"]/g,
    ))
      names.add(fromEnv ?? fromConfig);
  }
  for (const vendor of readdirSync(join(root, "integrations"), {
    withFileTypes: true,
  })) {
    if (!vendor.isDirectory()) continue;
    for (const part of readdirSync(join(root, "integrations", vendor.name))) {
      const path = `integrations/${vendor.name}/${part}/src/descriptor.ts`;
      if (!existsSync(join(root, path))) continue;
      const descriptor = read(path);
      for (const [, list] of descriptor.matchAll(
        /\b(?:env|optionalEnv):\s*\[([^\]]*)\]/g,
      )) {
        for (const [, name] of list.matchAll(/'([A-Z][A-Z0-9_]*)'/g))
          names.add(name);
      }
    }
  }
  for (const app of Object.values(config.applications)) {
    for (const name of Object.keys(app.variables?.env ?? {})) names.add(name);
  }
  return names;
}

test("every variable the config and the apps read is in the README's table", () => {
  const missing = [...namesRead()].filter(
    (name) => !rows.has(name) && !(name in notHostVariables),
  );
  assert.deepEqual(
    missing,
    [],
    "add a row to infra/upsun/README.md, Variables",
  );
});

test("every secret is a sensitive runtime variable the config does not set", () => {
  const sensitive = [...rows].filter(
    ([, [, , isSensitive]]) => isSensitive === "yes",
  );
  assert.ok(sensitive.length > 0);
  const setInConfig = [config, deployed]
    .flatMap(({ applications }) => Object.values(applications))
    .flatMap((app) => Object.keys(app.variables?.env ?? {}));
  for (const [name, [, when, , where]] of sensitive) {
    assert.equal(
      when,
      name in buildSecrets ? "build, runtime" : "runtime",
      `${name} is a secret: runtime only, hidden from the build`,
    );
    assert.ok(
      !setInConfig.includes(name),
      `${name} is a secret: a project variable, never in config.yaml`,
    );
    assert.doesNotMatch(where, /config\.yaml/, name);
  }
  // Names that look like a secret are marked sensitive
  for (const [name, [, , isSensitive]] of rows) {
    if (
      /SECRET|TOKEN|PASSWORD|_KEY$|_HEADERS$/.test(name) &&
      !/^COMMERCETOOLS_(PROJECT|STORE)_KEYS?$/.test(name)
    ) {
      assert.equal(
        isSensitive,
        "yes",
        `${name} looks like a secret: mark it sensitive`,
      );
    }
  }
});

const commands =
  read("infra/upsun/README.md").match(/upsun variable:create[^\n]*/g) ?? [];
const nameIn = (command) => command.match(/--name[ =]env:(\w+)/)?.[1];

test("each README command reaches only the apps its row names", () => {
  assert.ok(commands.length > 0);
  for (const command of commands) {
    const app = rows.get(nameIn(command))?.[0];
    assert.ok(["both", "bff", "storefront"].includes(app), command);
    const scope = command.match(/--app-scope[ =](\S+)/)?.[1];
    assert.equal(scope, app === "both" ? undefined : app, command);
  }
});

test("the README creates secrets without a value on the command line", () => {
  // By name, so that a secret created without the flag is found too
  const secretCommands = commands.filter(
    (command) => rows.get(nameIn(command))?.[2] === "yes",
  );
  assert.ok(secretCommands.length > 0);
  for (const command of secretCommands) {
    assert.match(command, /--sensitive true/, command);
    assert.doesNotMatch(command, /--value\b/, command);
    const atBuild = nameIn(command) in buildSecrets;
    assert.ok(command.includes(`--visible-build ${atBuild} `), command);
  }
});
