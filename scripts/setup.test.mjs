import { execFileSync } from "node:child_process";
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveShop } from "@core/integration-kit";
import {
  CONFIG_FILE,
  DEMO_GENERATED,
  GENERATED,
  STOREFRONT_GENERATED,
  CONFIG_GENERATED,
  findIntegrations,
  loadConfig,
  report,
  setup,
} from "./setup.mjs";
import { use } from "./use.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A shop with the repository's real descriptors and package files, and the given config text. */
/** Pass as the config body to start from the committed config/shop/shopin.config.ts itself, as written. */
const COMMITTED = Symbol("the committed shop config");

function tempShop(configBody, { env } = {}) {
  const root = mkdtempSync(join(tmpdir(), "shopin-setup-"));
  const copy = (path) => {
    if (existsSync(join(REPO, path))) {
      cpSync(join(REPO, path), join(root, path), { recursive: true });
    }
  };
  copy("package.json");
  copy("config/shop/package.json");
  for (const app of readdirSync(join(REPO, "apps"))) {
    copy(`apps/${app}/package.json`);
  }
  const subdirs = (path) =>
    readdirSync(join(REPO, path), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  for (const id of subdirs("integrations")) {
    for (const folder of subdirs(`integrations/${id}`)) {
      copy(`integrations/${id}/${folder}/package.json`);
      copy(`integrations/${id}/${folder}/src/descriptor.ts`);
    }
  }
  mkdirSync(join(root, dirname(CONFIG_FILE)), { recursive: true });
  if (configBody === COMMITTED) {
    copy(CONFIG_FILE);
  } else {
    writeConfig(root, configBody);
  }
  if (env !== undefined) {
    writeFileSync(join(root, ".env"), env);
  }
  // Descriptors import the kit from node_modules
  symlinkSync(join(REPO, "node_modules"), join(root, "node_modules"));
  return root;
}

function writeConfig(root, body) {
  writeFileSync(
    join(root, CONFIG_FILE),
    `import type { ShopConfig } from '@core/integration-kit'\n\nexport default {\n${body}\n} satisfies ShopConfig\n`,
  );
}

/** Every file in the temp shop (outside node_modules) with its content. */
function snapshot(root) {
  const files = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.name === "node_modules") {
        continue;
      }
      if (entry.isDirectory()) {
        walk(path);
      } else {
        files[relative(root, path)] = readFileSync(path, "utf8");
      }
    }
  };
  walk(root);
  return files;
}

const changed = (before, after) =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((f) => before[f] !== after[f])
    .sort();

const readJson = (root, path) =>
  JSON.parse(readFileSync(join(root, path), "utf8"));

const integrationWorkspaces = (root) =>
  readJson(root, "package.json").workspaces.filter((w) =>
    w.startsWith("integrations/"),
  );

/** The integration packages a package.json depends on: an app's (`bff`), or the wiring's (`config/shop`). */
const integrationDeps = (root, app) =>
  Object.keys(
    readJson(root, `${app.includes("/") ? app : `apps/${app}`}/package.json`)
      .dependencies ?? {},
  )
    .filter((d) => d.startsWith("@integrations/"))
    .sort();

const withShop = (configBody, options, fn) => async () => {
  const root = tempShop(configBody, options);
  try {
    await fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

// --- the committed config ---

test("the committed shop config has the demo off", async () => {
  const config = await loadConfig(REPO);
  assert.equal(config.demo, false);
});

// --- the rules (kit) ---

const available = [
  { id: "mock", descriptor: { category: "commerce", env: [] } },
  { id: "acme", descriptor: { category: "commerce", env: [] } },
  {
    id: "acme",
    descriptor: { category: "auth", env: [], requires: { commerce: "acme" } },
  },
  { id: "mock", descriptor: { category: "auth", env: [] } },
];

test("a valid config resolves; a category left out is empty", () => {
  const result = resolveShop(
    { demo: false, commerce: "mock", auth: "mock" },
    available,
  );
  assert.deepEqual(result, {
    ok: true,
    shop: {
      demo: false,
      categories: {
        commerce: ["mock"],
        search: [],
        cms: [],
        psp: [],
        auth: ["mock"],
      },
      own: {},
    },
  });
});

test("an integration folder whose name cannot be part of a selection is refused, by its folder", () => {
  const result = resolveShop({ demo: false, commerce: "mock" }, [
    ...available,
    { id: "Acme_Pay", descriptor: { category: "psp", env: [] } },
    { id: "none", descriptor: { category: "cms", env: [] } },
  ]);
  assert.deepEqual(result.ok ? [] : result.errors, [
    'integrations/Acme_Pay: an integration folder is named in lowercase letters, digits and dashes, and not "none" (the name is part of a selection, e.g. in URLs).',
    'integrations/none: an integration folder is named in lowercase letters, digits and dashes, and not "none" (the name is part of a selection, e.g. in URLs).',
  ]);
});

test("an unknown category is refused with the known ones", () => {
  const result = resolveShop(
    { demo: false, commerce: "mock", payments: "mock" },
    available,
  );
  assert.deepEqual(result.errors, [
    'Unknown category "payments". Known categories: commerce, search, cms, psp, auth.',
  ]);
});

const reviews = { id: "acme", descriptor: { category: "reviews", env: [] } };

test("a shop's own category, once declared, resolves next to SHOPin's; undeclared it is refused", () => {
  const config = { demo: false, commerce: "mock", reviews: "acme" };
  const declared = resolveShop({ ...config, categories: ["reviews"] }, [
    ...available,
    reviews,
  ]);
  assert.deepEqual(declared.ok && declared.shop.own, { reviews: ["acme"] });
  assert.deepEqual(resolveShop(config, [...available, reviews]).errors, [
    'Unknown category "reviews". Known categories: commerce, search, cms, psp, auth.',
  ]);
});

test("a shop cannot declare one of SHOPin's categories, or a name that cannot be a key in generated code", () => {
  const result = resolveShop(
    {
      demo: false,
      commerce: "mock",
      categories: ["search", "Reviews", "my-reviews", 3],
    },
    available,
  );
  assert.deepEqual(
    result.errors,
    ["search", "Reviews", "my-reviews", 3].map(
      (name) =>
        `categories: "${name}" cannot be a shop's own category; name it in lowercase letters and digits, starting with a letter (it is a key in generated code), and not commerce, search, cms, psp, auth, demo or categories.`,
    ),
  );
  assert.deepEqual(
    resolveShop(
      { demo: false, commerce: "mock", categories: "reviews" },
      available,
    ).errors,
    [
      "categories must list the shop's own categories, e.g. categories: ['reviews'].",
    ],
  );
});

/** An integration package of the temp shop: integrations/<vendor>/<category>, with its descriptor. */
function addIntegration(root, vendor, category) {
  const pkg = join(root, "integrations", vendor, category);
  mkdirSync(join(pkg, "src"), { recursive: true });
  writeFileSync(
    join(pkg, "package.json"),
    JSON.stringify({ name: `@integrations/${vendor}-${category}` }),
  );
  writeFileSync(
    join(pkg, "src/descriptor.ts"),
    `export const descriptor = { category: '${category}', name: 'Acme', description: '', env: [], options: {} }\n`,
  );
}

test(
  "setup and use accept a shop's own category once declared: setup wires its integration and keeps the declaration in the config it writes",
  withShop(
    "  demo: false,\n  categories: ['reviews'],\n  commerce: 'mock',",
    {},
    async (root) => {
      addIntegration(root, "acme", "reviews");
      // declared, no line yet: the declaration reaches the written config, no integration is wired
      assert.equal((await setup(root, { install: false })).ok, true);
      const declared = snapshot(root);
      assert.match(declared[CONFIG_GENERATED], /categories: \["reviews"\],/);
      assert.doesNotMatch(declared[CONFIG_GENERATED], /reviews: "/);
      assert.doesNotMatch(declared[GENERATED], /acme-reviews/);

      assert.deepEqual(await use(root, ["reviews", "acme"]), { ok: true });
      assert.equal((await loadConfig(root)).reviews, "acme");
      const result = await setup(root, { install: false });
      assert.equal(result.ok, true);
      assert.ok(
        integrationWorkspaces(root).includes("integrations/acme/reviews"),
      );
      assert.deepEqual(integrationDeps(root, "config/shop"), [
        "@integrations/acme-reviews",
        "@integrations/mock-commerce",
      ]);
      assert.match(
        readFileSync(join(root, CONFIG_GENERATED), "utf8"),
        /categories: \["reviews"\],[\s\S]*reviews: "acme",/,
      );
      assert.match(
        readFileSync(join(root, GENERATED), "utf8"),
        /\{ id: "acme", integration: acmeReviews \}/,
      );
      const log = mock.method(console, "log", () => {});
      try {
        report(result);
      } finally {
        log.mock.restore();
      }
      assert.match(log.mock.calls[0].arguments[0], /\n {2}reviews: acme/);

      // and out again: every file as it was
      assert.deepEqual(await use(root, ["reviews", "none"]), { ok: true });
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.deepEqual(changed(declared, snapshot(root)), []);
    },
  ),
);

test(
  "with the demo on, a shop's own category keeps one integration, so demo off gives the config and setup files back",
  withShop(
    "  demo: false,\n  categories: ['reviews'],\n  commerce: 'mock',\n  reviews: 'acme',",
    {},
    async (root) => {
      addIntegration(root, "acme", "reviews");
      addIntegration(root, "other", "reviews");
      await setup(root, { install: false });
      const before = snapshot(root);
      for (const args of [
        ["demo"],
        ["reviews", "other"],
        ["reviews", "acme"],
      ]) {
        assert.deepEqual(await use(root, args), { ok: true }, args.join(" "));
      }
      assert.equal((await loadConfig(root)).reviews, "acme");
      assert.deepEqual(await use(root, ["demo", "off"]), { ok: true });
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
);

test(
  "a shop's own category named like an object member (constructor) is set up like any other",
  withShop(
    "  demo: false,\n  categories: ['constructor'],\n  commerce: 'mock',\n  constructor: 'acme',",
    {},
    async (root) => {
      addIntegration(root, "acme", "constructor");
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.ok(
        integrationDeps(root, "config/shop").includes(
          "@integrations/acme-constructor",
        ),
      );
    },
  ),
);

test(
  "an integration package declaring an unknown category is refused with the known ones, before anything is written",
  withShop("  demo: false,\n  commerce: 'mock',", {}, async (root) => {
    addIntegration(root, "acme", "payments");
    const before = snapshot(root);

    const result = await setup(root, { install: false });

    assert.equal(result.ok, false);
    assert.deepEqual(result.errors, [
      'integrations/acme/payments/src/descriptor.ts declares the unknown category "payments". Known categories: commerce, search, cms, psp, auth.',
    ]);
    assert.deepEqual(changed(before, snapshot(root)), []);
  }),
);

test(
  "a failing install after the files are written says which files changed and how to finish or undo, no stack trace",
  withShop("  demo: false,\n  commerce: 'mock',", {}, async (root) => {
    const ran = [];
    const result = await setup(root, {
      exec: (command, args) => {
        ran.push([command, ...args].join(" "));
        throw Object.assign(new Error("Command failed: npm install"), {
          status: 1,
        });
      },
    });

    assert.deepEqual(ran, ["npm install"]);
    assert.equal(result.ok, false);
    assert.equal(result.failed, "npm install");
    assert.ok(result.written.includes(GENERATED), result.written.join(", "));

    const error = mock.method(console, "error", () => {});
    try {
      report(result);
    } finally {
      error.mock.restore();
      process.exitCode = undefined;
    }
    const [message] = error.mock.calls[0].arguments;
    assert.match(message, /npm install. failed/);
    assert.ok(message.includes(GENERATED), message);
    assert.match(message, /run npm run setup again/);
    assert.match(message, /undo/i);
    assert.doesNotMatch(message, /\n\s+at /);
  }),
);

test("commerce is required", () => {
  const result = resolveShop({ demo: false, auth: "mock" }, available);
  assert.deepEqual(result.errors, [
    "commerce is required. Fix: npm run use commerce <integration> (available: mock, acme).",
  ]);
});

test("an unknown integration is refused with the available ones", () => {
  const result = resolveShop({ demo: false, commerce: "nope" }, available);
  assert.deepEqual(result.errors, [
    'No commerce integration "nope". Available for commerce: mock, acme.',
  ]);
});

test("a wrong pairing is refused and names the fix", () => {
  const result = resolveShop(
    { demo: false, commerce: "mock", auth: "acme" },
    available,
  );
  assert.deepEqual(result.errors, [
    'auth "acme" requires commerce "acme" (configured: "mock"). Fix: npm run use commerce mock auth mock, or npm run use auth acme commerce acme.',
  ]);
});

test("several integrations in one category need the demo", () => {
  const shop = resolveShop(
    { demo: false, commerce: ["mock", "acme"] },
    available,
  );
  assert.deepEqual(shop.errors, [
    "commerce lists 2 integrations; a shop uses one per category. Fix: keep one, or npm run use demo.",
  ]);
  const demo = resolveShop(
    { demo: true, commerce: ["acme", "mock"] },
    available,
  );
  assert.deepEqual(demo.shop.categories.commerce, ["acme", "mock"]);
});

// --- the repository's descriptors ---

test("every descriptor in the repository loads and sits in the folder of its category", async () => {
  const { available: found, errors } = await findIntegrations(REPO);
  assert.deepEqual(errors, []);
  assert.ok(found.length > 0);
  for (const { path, descriptor } of found) {
    assert.equal(path.split("/")[2], descriptor.category, path);
    assert.equal(typeof descriptor.name, "string", path);
    assert.equal(typeof descriptor.description, "string", path);
    assert.ok(Array.isArray(descriptor.env), path);
  }
});

// --- setup and use on a temp shop ---

test(
  "setup makes only the configured integrations workspaces and app dependencies",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  psp: 'mock',",
    {},
    async (root) => {
      const result = await setup(root, { install: false });
      assert.equal(result.ok, true);
      // mock/core comes with any mock integration: the code the mock parts share
      assert.deepEqual(integrationWorkspaces(root), [
        "integrations/mock/commerce",
        "integrations/mock/core",
        "integrations/mock/psp",
      ]);
      // the wiring package depends on the configured integrations; the BFF on none
      assert.deepEqual(integrationDeps(root, "config/shop"), [
        "@integrations/mock-commerce",
        "@integrations/mock-psp",
      ]);
      assert.deepEqual(integrationDeps(root, "bff"), []);
      assert.deepEqual(integrationDeps(root, "presentation"), [
        "@integrations/mock-psp",
      ]);
      // the BFF wiring imports exactly the configured integrations
      const wiring = readFileSync(join(root, GENERATED), "utf8");
      assert.deepEqual(
        [...wiring.matchAll(/from "(@integrations\/[^"]+)"/g)].map((m) => m[1]),
        ["@integrations/mock-commerce", "@integrations/mock-psp"],
      );
      // no account, no credentials: nothing to add, and no .env is created
      assert.equal(existsSync(join(root, ".env")), false);
    },
  ),
);

test(
  "setup brings a vendor's support folders, lists the env variables .env does not name, and writes no .env",
  withShop(
    "  demo: false,\n  commerce: 'commercetools',\n  auth: 'commercetools',",
    { env: "COMMERCETOOLS_PROJECT_KEY=shop\n" },
    async (root) => {
      const result = await setup(root, { install: false });
      assert.equal(result.ok, true);
      assert.deepEqual(integrationWorkspaces(root), [
        "integrations/commercetools/auth",
        "integrations/commercetools/commerce",
        "integrations/commercetools/core",
      ]);
      assert.equal(
        readFileSync(join(root, ".env"), "utf8"),
        "COMMERCETOOLS_PROJECT_KEY=shop\n",
      );
      assert.ok(!result.written.includes(".env"));
      for (const name of [
        "COMMERCETOOLS_CLIENT_ID",
        "COMMERCETOOLS_CLIENT_SECRET",
        "COMMERCETOOLS_STORE_KEYS",
      ]) {
        assert.ok(result.missingEnv.includes(name), name);
      }
      assert.ok(!result.missingEnv.includes("COMMERCETOOLS_PROJECT_KEY"));
      const log = mock.method(console, "log", () => {});
      try {
        report(result);
      } finally {
        log.mock.restore();
      }
      assert.match(
        log.mock.calls.at(-1).arguments[0],
        /^Set in \.env \(described in \.env\.example\): .*COMMERCETOOLS_CLIENT_ID/,
      );
    },
  ),
);

test(
  "setup refuses an unknown category, lists the known ones and changes nothing",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  payments: 'mock',",
    {},
    async (root) => {
      const before = snapshot(root);
      const result = await setup(root, { install: false });
      assert.equal(result.ok, false);
      assert.deepEqual(result.errors, [
        'Unknown category "payments". Known categories: commerce, search, cms, psp, auth.',
      ]);
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
);

test(
  "use refuses a wrong pairing before anything is written, and names the fix",
  withShop("  demo: false,\n  commerce: 'mock',", {}, async (root) => {
    const before = snapshot(root);
    const result = await use(root, ["auth", "commercetools"]);
    assert.equal(result.ok, false);
    assert.deepEqual(result.errors, [
      'auth "commercetools" requires commerce "commercetools" (configured: "mock"). Fix: npm run use commerce mock auth mock, or npm run use auth commercetools commerce commercetools.',
    ]);
    assert.deepEqual(changed(before, snapshot(root)), []);
  }),
);

test(
  "use refuses an unknown category with the known ones",
  withShop("  demo: false,\n  commerce: 'mock',", {}, async (root) => {
    const result = await use(root, ["payments", "mock"]);
    assert.deepEqual(result.errors, [
      'Unknown category "payments". Known categories: commerce, search, cms, psp, auth.',
    ]);
  }),
);

test(
  "use refuses a value wrapped over several lines (hand-formatted) and changes nothing",
  withShop(
    "  demo: true,\n  commerce: [\n    'mock',\n    'commercetools',\n  ],\n  auth: [\n    'mock',\n  ],",
    {},
    async (root) => {
      const before = snapshot(root);
      // switching a wrapped key, and adding a key next to a wrapped commerce
      for (const args of [
        ["commerce", "commercetools", "auth", "commercetools"],
        ["cms", "mock"],
      ]) {
        const result = await use(root, args);
        assert.equal(result.ok, false, args.join(" "));
        assert.match(result.errors[0], /not on one line; edit it by hand/);
      }
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
);

test(
  "use switches a category by its one line, and with setup changes only the config and the setup files, never .env",
  withShop(
    "  demo: false,\n  // the shop's catalog\n  commerce: 'mock',\n  psp: 'mock',",
    { env: "FRONTEND_URL=http://localhost:3000\n" },
    async (root) => {
      const before = snapshot(root);
      assert.deepEqual(await use(root, ["commerce", "commercetools"]), {
        ok: true,
      });
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.equal(
        readFileSync(join(root, CONFIG_FILE), "utf8"),
        before[CONFIG_FILE].replace(
          "commerce: 'mock',",
          "commerce: 'commercetools',",
        ),
      );
      assert.deepEqual(
        changed(before, snapshot(root)),
        [
          GENERATED,
          "config/shop/package.json",
          DEMO_GENERATED,
          STOREFRONT_GENERATED,
          CONFIG_GENERATED,
          CONFIG_FILE,
          "package.json",
        ].sort(),
      );
    },
  ),
);

test(
  "use demo installs every integration of a configured category, the current one first; demo off restores the committed config and every file setup writes, byte for byte",
  withShop(
    // the committed file as written (its formatting included): a hand-written config hid a quote-style change
    COMMITTED,
    {},
    async (root) => {
      await setup(root, { install: false });
      const before = snapshot(root);
      const original = before[CONFIG_FILE];
      const { commerce: current } = await loadConfig(root);
      assert.equal((await use(root, ["demo"])).ok, true);
      assert.equal((await setup(root, { install: false })).ok, true);
      const demo = await loadConfig(root);
      assert.equal(demo.demo, true);
      // every commerce integration in the repository, the config's own first
      assert.equal(demo.commerce[0], current);
      assert.deepEqual([...demo.commerce].sort(), ["commercetools", "mock"]);
      assert.equal((await use(root, ["demo", "off"])).ok, true);
      assert.equal(readFileSync(join(root, CONFIG_FILE), "utf8"), original);
      // and setup after switching back writes every file as it was
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
);

// --- descriptors: one package per category, each exporting its port ---

const CATEGORY_FOLDERS = ["commerce", "search", "cms", "psp", "auth"];
const subfolders = (path) =>
  readdirSync(join(REPO, path), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

test("every integration package has a descriptor and exports its category's port; vendor support folders have neither", () => {
  const problems = [];
  for (const id of subfolders("integrations")) {
    for (const folder of subfolders(`integrations/${id}`)) {
      const path = `integrations/${id}/${folder}`;
      if (!existsSync(join(REPO, path, "package.json"))) {
        continue;
      }
      const hasDescriptor = existsSync(join(REPO, path, "src/descriptor.ts"));
      if (!CATEGORY_FOLDERS.includes(folder)) {
        if (hasDescriptor) {
          problems.push(`${path}: not a category, but has a descriptor`);
        }
        continue;
      }
      if (!hasDescriptor) {
        problems.push(`${path}: no src/descriptor.ts`);
      }
      const entry = ["src/index.ts", "src/port/index.ts"]
        .map((f) => join(REPO, path, f))
        .find(
          (f) =>
            existsSync(f) && readFileSync(f, "utf8").includes("integration:"),
        );
      const source = entry ? readFileSync(entry, "utf8") : "";
      if (!source.includes(`integration: IntegrationPackage<'${folder}'>`)) {
        problems.push(
          `${path}: no integration: IntegrationPackage<'${folder}'> export`,
        );
      }
    }
  }
  assert.deepEqual(problems, []);
});

test("the mock is one package per category plus its core, with no mock search", () => {
  const packages = subfolders("integrations/mock").filter((f) =>
    existsSync(join(REPO, "integrations/mock", f, "package.json")),
  );
  assert.deepEqual(packages, ["auth", "cms", "commerce", "core", "psp"]);
});

test(
  "switching a category away and back leaves every file setup writes as it was",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  psp: 'mock',",
    {},
    async (root) => {
      // a dependency after the integrations, so a re-added one would land elsewhere
      writeFileSync(
        join(root, "config/shop/package.json"),
        `${JSON.stringify({ name: "@config/shop", dependencies: { "@integrations/mock-commerce": "*", "@integrations/mock-psp": "*", zod: "*" } }, null, 2)}\n`,
      );
      await setup(root, { install: false });
      const before = snapshot(root);
      assert.equal((await use(root, ["commerce", "commercetools"])).ok, true);
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.equal((await use(root, ["commerce", "mock"])).ok, true);
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
);

test(
  "switching there and back, a category added and left out again with none, leaves the config as written (comment, no last comma), every setup file and .env byte for byte",
  withShop(
    "  demo: false,\n  commerce: 'mock', // the shop's catalog\n  auth: 'mock'",
    { env: "FRONTEND_URL=http://localhost:3000\n" },
    async (root) => {
      await setup(root, { install: false });
      const before = snapshot(root);
      const there = [
        ...["commerce", "commercetools", "auth", "commercetools"],
        ...["search", "algolia"],
      ];
      assert.deepEqual(await use(root, there), { ok: true });
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.match(
        readFileSync(join(root, CONFIG_FILE), "utf8"),
        /^ {2}search: 'algolia',$/m,
      );
      assert.ok(changed(before, snapshot(root)).includes(GENERATED));
      const back = ["commerce", "mock", "auth", "mock", "search", "none"];
      assert.deepEqual(await use(root, back), { ok: true });
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
);

test(
  "a category of the committed config left out and switched back returns to its place; a new key after a last line without a comma gets one",
  withShop(COMMITTED, {}, async (root) => {
    const original = readFileSync(join(root, CONFIG_FILE), "utf8");
    for (const category of ["psp", "cms"]) {
      const { [category]: id } = await loadConfig(root);
      assert.deepEqual(await use(root, [category, "none"]), { ok: true });
      assert.deepEqual(await use(root, [category, id]), { ok: true });
      assert.equal(readFileSync(join(root, CONFIG_FILE), "utf8"), original);
    }
    writeConfig(root, "  demo: false,\n  commerce: 'mock'");
    assert.deepEqual(await use(root, ["cms", "mock"]), { ok: true });
    assert.deepEqual(await loadConfig(root), {
      demo: false,
      commerce: "mock",
      cms: "mock",
    });
  }),
);

test(
  "use commerce none is refused: commerce is required",
  withShop("  demo: false,\n  commerce: 'mock',", {}, async (root) => {
    const before = snapshot(root);
    const result = await use(root, ["commerce", "none"]);
    assert.equal(result.ok, false);
    assert.match(result.errors[0], /^commerce is required/);
    assert.deepEqual(changed(before, snapshot(root)), []);
  }),
);

test(
  "switching commerce and auth to commercetools and back leaves package-lock.json byte for byte, with npm's real resolution (needs the npm registry)",
  { timeout: 180_000 },
  withShop(COMMITTED, {}, async (root) => {
    // every workspace's package.json, the lock and npm's settings: what npm resolves the lock from
    for (const path of ["package-lock.json", ".npmrc"]) {
      cpSync(join(REPO, path), join(root, path));
    }
    for (const dir of ["core", "config", "demo", "test"]) {
      for (const name of readdirSync(join(REPO, dir))) {
        const path = `${dir}/${name}/package.json`;
        if (existsSync(join(REPO, path))) {
          mkdirSync(join(root, dir, name), { recursive: true });
          cpSync(join(REPO, path), join(root, path));
        }
      }
    }
    const exec = (command, _args, cwd) => {
      if (command === "npm") {
        execFileSync(
          "npm",
          [
            ...["install", "--package-lock-only", "--ignore-scripts"],
            ...["--no-audit", "--no-fund"],
          ],
          { cwd, stdio: ["ignore", "ignore", "inherit"] },
        );
      }
    };
    const lock = readFileSync(join(root, "package-lock.json"), "utf8");
    const { commerce, auth } = await loadConfig(root);
    assert.deepEqual(
      await use(root, ["commerce", "commercetools", "auth", "commercetools"]),
      { ok: true },
    );
    assert.equal((await setup(root, { exec })).ok, true);
    assert.match(
      readFileSync(join(root, "package-lock.json"), "utf8"),
      /"node_modules\/@commercetools\/platform-sdk"/,
    );
    assert.deepEqual(await use(root, ["commerce", commerce, "auth", auth]), {
      ok: true,
    });
    assert.equal((await setup(root, { exec })).ok, true);
    // not assert.equal: a diff of the whole lock would bury the message
    assert.ok(
      readFileSync(join(root, "package-lock.json"), "utf8") === lock,
      "package-lock.json differs after switching back",
    );
  }),
);

test(
  "use switches several categories in one call, checked together; one pair alone is refused with the combined command",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  auth: 'mock',",
    {},
    async (root) => {
      const before = snapshot(root);
      const alone = await use(root, ["commerce", "commercetools"]);
      assert.deepEqual(alone.errors, [
        'auth "mock" requires commerce "mock" (configured: "commercetools"). Fix: npm run use commerce commercetools auth commercetools, or npm run use auth mock commerce mock.',
      ]);
      assert.deepEqual(changed(before, snapshot(root)), []);

      assert.deepEqual(
        await use(root, ["commerce", "commercetools", "auth", "commercetools"]),
        { ok: true },
      );
      const config = await loadConfig(root);
      assert.equal(config.commerce, "commercetools");
      assert.equal(config.auth, "commercetools");
      assert.equal((await setup(root, { install: false })).ok, true);
    },
  ),
);

// --- the demo: only with `npm run use demo` ---

const demoDeps = (root, app) =>
  Object.keys(
    readJson(root, `${app.includes("/") ? app : `apps/${app}`}/package.json`)
      .dependencies ?? {},
  )
    .filter((d) => d.startsWith("@demo/"))
    .sort();

test(
  "with the demo off a shop contains none of it: no demo package, no switcher, no selection reader",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  auth: 'mock',",
    {},
    async (root) => {
      assert.equal((await setup(root, { install: false })).ok, true);
      for (const app of ["bff", "presentation", "storybook"]) {
        assert.deepEqual(demoDeps(root, app), [], app);
      }
      assert.match(
        readFileSync(join(root, DEMO_GENERATED), "utf8"),
        /export const demo: DemoBuild \| null = null/,
      );
      assert.match(
        readFileSync(join(root, GENERATED), "utf8"),
        /export const readSelection:[\s\S]*?\| undefined = undefined/,
      );
    },
  ),
);

test(
  "use demo installs the switcher: its packages, and every selection that can work, by declared name",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  psp: 'mock',\n  auth: 'mock',",
    {},
    async (root) => {
      assert.equal((await use(root, ["demo"])).ok, true);
      assert.equal((await setup(root, { install: false })).ok, true);

      assert.deepEqual(demoDeps(root, "presentation"), [
        "@demo/data-source-selector",
        "@demo/demo-disclaimer",
        "@demo/mock-tracking-tags",
      ]);
      assert.deepEqual(demoDeps(root, "config/shop"), [
        "@demo/data-source-header-reader",
      ]);
      assert.deepEqual(demoDeps(root, "bff"), []);
      assert.match(
        readFileSync(join(root, GENERATED), "utf8"),
        /export \{ readSelection \} from/,
      );

      const switcher = readFileSync(join(root, DEMO_GENERATED), "utf8");
      assert.match(switcher, /Mock sign-in/);
      // each sign-in requires its own commerce: the two coupled selections, never a mixed one
      const selections = [
        ...switcher.matchAll(/"([a-z-]+(?:_[a-z-]+){4})"/g),
      ].map((m) => m[1]);
      assert.deepEqual(
        new Set(selections),
        new Set([
          "mock_none_none_mock_mock",
          "commercetools_none_none_mock_commercetools",
        ]),
      );
    },
  ),
);

test(
  "setup writes the config into an entry of its own that imports nothing, and the wiring re-exports it",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  auth: 'mock',",
    {},
    async (root) => {
      assert.equal((await setup(root, { install: false })).ok, true);
      const entry = readFileSync(join(root, CONFIG_GENERATED), "utf8");
      assert.doesNotMatch(entry, /^\s*(import|export .* from)/m);
      assert.match(
        entry,
        /export const config = \{\n {2}demo: false,\n {2}commerce: "mock",/,
      );
      assert.match(
        readFileSync(join(root, GENERATED), "utf8"),
        /export \{ config \} from "\.\/config\.generated";/,
      );
    },
  ),
);

// --- a storefront page from the psp integration (the mock's payment page) ---

test(
  "with psp left out, the storefront has no payment page and depends on no psp package",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  auth: 'mock',",
    {},
    async (root) => {
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.match(
        readFileSync(join(root, STOREFRONT_GENERATED), "utf8"),
        /export const PaymentPage: ComponentType \| null = null/,
      );
      assert.deepEqual(integrationDeps(root, "presentation"), []);
    },
  ),
);

test(
  "with the mock psp, the storefront gets its payment page and depends on it",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  psp: 'mock',\n  auth: 'mock',",
    {},
    async (root) => {
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.match(
        readFileSync(join(root, STOREFRONT_GENERATED), "utf8"),
        /export \{ PaymentPage \} from "@integrations\/mock-psp\/page"/,
      );
      assert.deepEqual(integrationDeps(root, "presentation"), [
        "@integrations/mock-psp",
      ]);
    },
  ),
);
