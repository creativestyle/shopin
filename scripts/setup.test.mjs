import { mock, test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { CATEGORIES } from "@core/integration-kit";
import {
  CapabilitiesResponseSchema,
  UNAVAILABLE_CODES,
} from "@core/contracts/capabilities/capabilities";
import { isValidSelection, resolveShop } from "@core/integration-kit/core";
import {
  CONFIG_FILE,
  DEMO_GENERATED,
  GENERATED,
  STOREFRONT_GENERATED,
  IMAGES_GENERATED,
  CONFIG_GENERATED,
  configCheck,
  envBlocks,
  findIntegrations,
  loadConfig,
  report,
  setup,
} from "./setup.mjs";
import { use } from "./use.mjs";

import {
  COMMITTED,
  REPO,
  changed,
  integrationDeps,
  integrationWorkspaces,
  readJson,
  snapshot,
  withShop,
  writeConfig,
} from "./test-shop.mjs";

// Setup counts COMMERCETOOLS_STORE_KEYS from the environment too: a developer's shell must not decide these tests
delete process.env.COMMERCETOOLS_STORE_KEYS;

/** commercetools commerce with the option it requires, as a config line holds it */
const CT_COMMERCE =
  "{ use: 'commercetools', options: { storeKeys: { 'en-US': 'us-store', 'de-DE': 'eu-store' } } }";

/** .env giving commercetools its stores, for a test that switches to it with `use` */
const STORE_KEYS_ENV = {
  env: "COMMERCETOOLS_STORE_KEYS=en-US:us-store,de-DE:eu-store\n",
};

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

// --- the committed config ---

test("the capabilities contract names the kit's categories, no more and no fewer", () => {
  const { integrations } = CapabilitiesResponseSchema.shape;
  assert.deepEqual(Object.keys(integrations.shape), [...CATEGORIES]);
  assert.deepEqual(
    UNAVAILABLE_CODES,
    CATEGORIES.map((category) => `${category}-unavailable`),
  );
});

test(".env.example lists every variable a descriptor declares, each vendor's in the block whose title names its folder, and only those", async () => {
  const example = readFileSync(join(REPO, ".env.example"), "utf8");
  const listed = new Set([...example.matchAll(/^(\w+)=/gm)].map(([, n]) => n));
  const { available } = await findIntegrations(REPO, await loadConfig(REPO));
  for (const { path, descriptor: d } of available) {
    for (const name of [
      ...d.env,
      ...(d.optionalEnv ?? []),
      ...Object.values(d.options ?? {}).map((o) => o.env),
    ].filter(Boolean)) {
      assert.ok(listed.has(name), `${path}: list ${name} in .env.example`);
    }
  }
  const vendors = readdirSync(join(REPO, "integrations"), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name);
  for (const { text, vendor } of envBlocks(example)) {
    for (const [, name] of text.matchAll(/^(\w+)=/gm)) {
      const id = vendors.find((v) =>
        name.startsWith(`${v.toUpperCase().replaceAll("-", "_")}_`),
      );
      assert.equal(
        vendor,
        id,
        id
          ? `${name}: put it in the .env.example block whose title names integrations/${id}`
          : `${name}: move it out of the integrations/${vendor} block`,
      );
    }
  }
});

test("the committed shop config has the demo off, runs on mock and needs no environment", async () => {
  const config = await loadConfig(REPO);
  assert.equal(config.demo, false);
  for (const category of CATEGORIES) {
    assert.ok([undefined, "mock"].includes(config[category]), category);
  }
  // a copy without .env, and env {}: neither the developer's .env nor their shell hides a name a fresh clone lacks
  await withShop(COMMITTED, {}, async (root) => {
    const result = await setup(root, { install: false, env: {} });
    assert.equal(result.ok, true, result.errors?.join("\n"));
    assert.deepEqual(result.unset, []);
  })();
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
        "bot-protection": [],
      },
      own: {},
      options: {},
    },
  });
});

test("returns resolve with the shop; settings in the wrong shape are refused, naming the field and an example", () => {
  const returns = { enabled: true, windowDays: 30, cost: { EUR: 0 } };
  assert.deepEqual(
    resolveShop({ demo: false, commerce: "mock", returns }, available).shop
      .returns,
    returns,
  );
  const { errors } = resolveShop(
    {
      demo: false,
      commerce: "mock",
      returns: { enabled: true, windowDays: 0, cost: { eur: 1 } },
    },
    available,
  );
  assert.equal(errors.length, 2);
  assert.match(errors[0], /^returns\.windowDays: .*Fix: e\.g\. returns: \{/);
  assert.match(errors[1], /^returns\.cost/);
});

test(
  "setup writes the returns into the config, and refuses them without a cost for a language's currency",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  returns: { enabled: true, windowDays: 14, cost: { EUR: 0, USD: 495 } },",
    {},
    async (root) => {
      assert.equal((await setup(root, { install: false })).ok, true);
      const { config } = await import(
        pathToFileURL(join(root, CONFIG_GENERATED)).href
      );
      assert.deepEqual(config.returns, {
        enabled: true,
        windowDays: 14,
        cost: { EUR: 0, USD: 495 },
      });

      writeConfig(
        root,
        "  demo: false,\n  commerce: 'mock',\n  returns: { enabled: true, windowDays: 14, cost: { EUR: 0 } },",
      );
      const refused = await setup(root, { install: false });
      assert.equal(refused.ok, false);
      assert.deepEqual(refused.errors, [
        "returns.cost has no USD, the currency of a language in config/locales.json. Fix: add it, e.g. cost: { USD: 0 } (minor units, 0 = free).",
      ]);
    },
  ),
);

const withOption = [
  {
    id: "acme",
    descriptor: {
      category: "commerce",
      env: [],
      options: { storeKeys: { description: "" } },
    },
  },
];

test("an integration's options resolve with it", () => {
  const storeKeys = { "en-US": "us-store" };
  const result = resolveShop(
    { demo: false, commerce: { use: "acme", options: { storeKeys } } },
    withOption,
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.shop.categories.commerce, ["acme"]);
  assert.deepEqual(result.shop.options, {
    commerce: { acme: { storeKeys } },
  });
});

test("an option the integration does not declare is refused with the declared ones", () => {
  const result = resolveShop(
    { demo: false, commerce: { use: "acme", options: { storeKey: "x" } } },
    withOption,
  );
  assert.deepEqual(result, {
    ok: false,
    errors: [
      'commerce "acme" has no option "storeKey". Its options: storeKeys.',
    ],
  });
});

test("an integration without an option it requires is refused, naming the option and where to give it", () => {
  const result = resolveShop({ demo: false, commerce: "acme" }, [
    {
      id: "acme",
      descriptor: {
        category: "commerce",
        env: [],
        options: { storeKeys: { description: "", required: true } },
      },
    },
  ]);
  assert.deepEqual(result, {
    ok: false,
    errors: [
      `commerce "acme" needs the option "storeKeys". Fix: give it in the shop config, e.g. commerce: { use: 'acme', options: { storeKeys: … } }.`,
    ],
  });
});

test("a required option with a variable is given by it when set, else refused naming both", () => {
  const options = {
    storeKeys: { description: "", required: true, env: "ACME_KEYS" },
  };
  const acme = [
    { id: "acme", descriptor: { category: "commerce", env: [], options } },
  ];
  const config = { demo: false, commerce: "acme" };
  assert.equal(resolveShop(config, acme, new Set(["ACME_KEYS"])).ok, true);
  assert.deepEqual(resolveShop(config, acme, new Set()).errors, [
    `commerce "acme" needs the option "storeKeys" or ACME_KEYS. Fix: give it in the shop config, e.g. commerce: { use: 'acme', options: { storeKeys: … } }, or set ACME_KEYS in .env.`,
  ]);
});

test("options given beside use, not under options, are refused naming the shape, and only that", () => {
  const config = { demo: false, commerce: { use: "acme", storeKeys: {} } };
  assert.deepEqual(resolveShop(config, available).errors, [
    `commerce: options go under options, e.g. commerce: { use: 'acme', options: { storeKeys: … } }.`,
  ]);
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
    "Unknown category \"payments\". Known categories: commerce, search, cms, psp, auth, bot-protection. Fix: use one of them, or declare it in the shop config: categories: ['payments'].",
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
    "Unknown category \"reviews\". Known categories: commerce, search, cms, psp, auth, bot-protection. Fix: use one of them, or declare it in the shop config: categories: ['reviews'].",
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
        `categories: "${name}" cannot be a shop's own category; name it in lowercase letters and digits, starting with a letter (it is a key in generated code), and not commerce, search, cms, psp, auth, bot-protection, demo, categories or returns.`,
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

test("a shop's own category holds one integration, also with the demo on", () => {
  const other = { id: "other", descriptor: { category: "reviews", env: [] } };
  const config = { categories: ["reviews"], commerce: "mock" };
  for (const demo of [false, true]) {
    const result = resolveShop(
      { ...config, demo, reviews: ["acme", "other"] },
      [...available, reviews, other],
    );
    assert.deepEqual(result.errors, [
      "reviews lists 2 integrations; a shop's own category uses one, also with the demo. Fix: keep one.",
    ]);
  }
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
      assert.match(
        declared[CONFIG_GENERATED],
        /categories: \["reviews"\] as const,/,
      );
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
        /categories: \["reviews"\] as const,[\s\S]*reviews: "acme",/,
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
  "with a category declared, use and setup still refuse an unknown one and list SHOPin's categories and the shop's",
  withShop(
    "  demo: false,\n  categories: ['reviews'],\n  commerce: 'mock',",
    {},
    async (root) => {
      const known =
        "Known categories: commerce, search, cms, psp, auth, bot-protection, reviews.";
      assert.deepEqual((await use(root, ["payments", "mock"])).errors, [
        `Unknown category "payments". ${known} Fix: use one of them, or declare it in the shop config: categories: ['payments'].`,
      ]);
      addIntegration(root, "acme", "payments");
      const before = snapshot(root);
      assert.deepEqual((await setup(root, { install: false })).errors, [
        `integrations/acme/payments/src/descriptor.ts declares the unknown category "payments". ${known} Fix: use one of them, or declare it in the shop config: categories: ['payments'].`,
      ]);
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
  "use on an own category named like an object member (constructor): none leaves its line out and back gives the file back",
  withShop(
    "  demo: false,\n  categories: ['constructor'],\n  commerce: 'mock',\n  constructor: 'acme',",
    {},
    async (root) => {
      addIntegration(root, "acme", "constructor");
      const file = join(root, CONFIG_FILE);
      const original = readFileSync(file, "utf8");
      assert.deepEqual(await use(root, ["constructor", "none"]), { ok: true });
      assert.equal(Object.hasOwn(await loadConfig(root), "constructor"), false);
      assert.deepEqual(await use(root, ["constructor", "acme"]), { ok: true });
      assert.equal(readFileSync(file, "utf8"), original);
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
      "integrations/acme/payments/src/descriptor.ts declares the unknown category \"payments\". Known categories: commerce, search, cms, psp, auth, bot-protection. Fix: use one of them, or declare it in the shop config: categories: ['payments'].",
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

test("an integration of a shop's own category whose pairing is unmet is refused and names the fix", () => {
  const needsAcme = {
    id: "acme",
    descriptor: {
      category: "reviews",
      env: [],
      requires: { commerce: "acme" },
    },
  };
  const result = resolveShop(
    { demo: false, categories: ["reviews"], commerce: "mock", reviews: "acme" },
    [...available, needsAcme],
  );
  assert.deepEqual(result.errors, [
    'reviews "acme" requires commerce "acme" (configured: "mock"). Fix: npm run use reviews acme commerce acme.',
  ]);
});

test("with the demo on, a selection that breaks an own category's pairing is not valid", () => {
  const needsAcme = {
    id: "acme",
    descriptor: {
      category: "reviews",
      env: [],
      requires: { commerce: "acme" },
    },
  };
  const all = [...available, needsAcme];
  const result = resolveShop(
    {
      demo: true,
      categories: ["reviews"],
      commerce: ["acme", "mock"],
      reviews: "acme",
    },
    all,
  );
  assert.equal(result.ok, true);
  assert.equal(isValidSelection({ commerce: "acme" }, result.shop, all), true);
  assert.equal(isValidSelection({ commerce: "mock" }, result.shop, all), false);
});

// --- secrets: a config key named like a variable an integration marks as one ---

const secretShop = [
  {
    id: "acme",
    descriptor: {
      category: "commerce",
      env: ["ACME_CLIENT_SECRET", "ACME_TOKEN"],
      secrets: ["ACME_CLIENT_SECRET", "ACME_TOKEN"],
      options: {
        storeKeys: {},
        clientSecret: {},
        clientSecretName: {},
        pass: { env: "ACME_TOKEN" },
      },
    },
  },
  {
    id: "other",
    descriptor: { category: "search", env: [], options: { token: {} } },
  },
];
const VALUE = "s3cret-value";
const secretErrors = (config) =>
  resolveShop({ demo: false, commerce: "acme", ...config }, secretShop).errors;
const acme = (options, rest) => ({
  commerce: { use: "acme", options, ...rest },
});

for (const [name, config, key, where, variable = "ACME_CLIENT_SECRET"] of [
  [
    "as an option its integration declares",
    acme({ clientSecret: VALUE }),
    "clientSecret",
    'commerce "acme": ',
  ],
  [
    "in another case",
    acme({ CLIENT_SECRET: VALUE }),
    "CLIENT_SECRET",
    'commerce "acme": ',
  ],
  [
    "in an option's value",
    acme({ storeKeys: { "en-US": { acmeClientSecret: VALUE } } }),
    "acmeClientSecret",
    'commerce "acme": ',
  ],
  [
    "beside use and options",
    acme({}, { clientSecret: VALUE }),
    "clientSecret",
    'commerce "acme": ',
  ],
  [
    "beside use",
    { commerce: { use: "acme", clientSecret: VALUE } },
    "clientSecret",
    'commerce "acme": ',
  ],
  [
    "in a list",
    { demo: true, commerce: ["acme", acme({ clientSecret: VALUE }).commerce] },
    "clientSecret",
    'commerce "acme": ',
  ],
  ["at the top level", { clientSecret: VALUE }, "clientSecret", ""],
  [
    "in another integration's options, by its full name",
    { search: { use: "other", options: { ACME_CLIENT_SECRET: VALUE } } },
    "ACME_CLIENT_SECRET",
    'search "other": ',
  ],
  [
    "as an option a secret variable gives",
    acme({ pass: VALUE }),
    "pass",
    'commerce "acme": ',
    "ACME_TOKEN",
  ],
]) {
  test(`a secret ${name} is refused, naming its variable and not its value`, () => {
    assert.deepEqual(secretErrors(config), [
      `${where}"${key}" is a secret, and the shop config is committed. Fix: remove it and set ${variable} in .env or the environment; if it was committed, replace the secret.`,
    ]);
  });
}

test("a key only close to a secret, and another vendor's option of the same short name, are no secrets", () => {
  assert.equal(
    secretErrors({
      ...acme({ clientSecretName: "x", storeKeys: { "en-US": "us" } }),
      search: { use: "other", options: { token: "x" } },
    }),
    undefined,
  );
});

test(
  "setup stops on a secret in the config, writes nothing and prints no value",
  withShop(
    `  demo: false,\n  commerce: { use: 'commercetools', options: { storeKeys: { 'en-US': 'a', 'de-DE': 'b' }, clientSecret: '${VALUE}' } },`,
    {},
    async (root) => {
      const before = snapshot(root);
      const result = await setup(root, { install: false });
      const printed = mock.method(console, "error", () => {});
      report(result);
      process.exitCode = 0;
      printed.mock.restore();
      const output = printed.mock.calls[0].arguments.join("\n");
      assert.match(output, /set COMMERCETOOLS_CLIENT_SECRET in \.env/);
      assert.doesNotMatch(output, new RegExp(VALUE));
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
);

test("allowDemoInProduction is true or false", () => {
  const { errors } = resolveShop(
    { demo: false, commerce: "mock", allowDemoInProduction: "yes" },
    available,
  );
  assert.deepEqual(errors, ["allowDemoInProduction must be true or false."]);
});

test(
  "allowDemoInProduction reaches the generated config, and stays through the demo and back",
  withShop(
    "  demo: false,\n  allowDemoInProduction: true,\n  commerce: 'mock',\n  auth: 'mock',",
    STORE_KEYS_ENV,
    async (root) => {
      for (const args of [undefined, ["demo"], ["demo", "off"]]) {
        if (args) {
          assert.deepEqual(await use(root, args), { ok: true });
        }
        assert.equal((await setup(root, { install: false })).ok, true);
        assert.match(
          readFileSync(join(root, CONFIG_GENERATED), "utf8"),
          /^ {2}allowDemoInProduction: true,$/m,
          String(args),
        );
      }
    },
  ),
);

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
  const { available: found, errors } = await findIntegrations(
    REPO,
    await loadConfig(REPO),
  );
  assert.deepEqual(errors, []);
  assert.ok(found.length > 0);
  for (const { path, descriptor } of found) {
    assert.equal(path.split("/")[2], descriptor.category, path);
    assert.equal(typeof descriptor.name, "string", path);
    assert.equal(typeof descriptor.description, "string", path);
    assert.ok(Array.isArray(descriptor.env), path);
  }
});

test("every descriptor marks its secrets, by names it declares; the mock's are marked as a mock, and none with secrets is", async () => {
  const { available: found } = await findIntegrations(
    REPO,
    await loadConfig(REPO),
  );
  for (const { id, path, descriptor: d } of found) {
    const names = [...d.env, ...(d.optionalEnv ?? [])];
    const secrets = d.secrets ?? [];
    for (const name of secrets) {
      assert.ok(names.includes(name), `${path}: ${name} is not declared`);
    }
    for (const name of names.filter((n) =>
      /(SECRET|TOKEN|PASSWORD|API_KEY)$/.test(n),
    )) {
      assert.ok(secrets.includes(name), `${path}: list ${name} in secrets`);
    }
    if (id === "mock") {
      assert.equal(d.mock, true, `${path}: set mock: true`);
    }
    // a stand-in of the shop's own may be marked too; one that needs a secret serves a real platform
    assert.ok(
      !(d.mock && secrets.length),
      `${path}: remove mock: true, it has secrets`,
    );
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
    `  demo: false,\n  commerce: ${CT_COMMERCE},\n  auth: 'commercetools',`,
    { env: "COMMERCETOOLS_PROJECT_KEY=shop\n" },
    async (root) => {
      const result = await setup(root, { install: false, env: {} });
      assert.equal(result.ok, true);
      assert.deepEqual(integrationWorkspaces(root), [
        "integrations/commercetools/auth",
        "integrations/commercetools/bootstrap",
        "integrations/commercetools/commerce",
        "integrations/commercetools/core",
      ]);
      assert.equal(
        readFileSync(join(root, ".env"), "utf8"),
        "COMMERCETOOLS_PROJECT_KEY=shop\n",
      );
      assert.ok(!result.written.includes(".env"));
      // required ones are named once, on the line before the BFF stops; .env's line keeps the optional one
      for (const name of [
        "COMMERCETOOLS_CLIENT_ID",
        "COMMERCETOOLS_CLIENT_SECRET",
      ]) {
        assert.ok(result.unset.includes(name), name);
      }
      assert.deepEqual(result.missingEnv, ["COMMERCETOOLS_STORE_KEYS"]);
      const log = mock.method(console, "log", () => {});
      try {
        report(result);
      } finally {
        log.mock.restore();
      }
      assert.match(
        log.mock.calls.at(-1).arguments[0],
        /^Set in \.env \(described in \.env\.example\): COMMERCETOOLS_STORE_KEYS$/,
      );
    },
  ),
);

test(
  "setup names the required variables unset in .env and the environment, before the BFF stops on them",
  withShop(
    `  demo: false,\n  commerce: ${CT_COMMERCE},`,
    { env: "COMMERCETOOLS_PROJECT_KEY=shop\nCOMMERCETOOLS_CLIENT_ID=\n" },
    async (root) => {
      const result = await setup(root, {
        install: false,
        env: { COMMERCETOOLS_API_URL: "https://api.example" },
      });
      // empty counts as unset; the environment counts; an optional one (COMMERCETOOLS_STORE_KEYS) is not named
      assert.deepEqual(result.unset, [
        "COMMERCETOOLS_CLIENT_ID",
        "COMMERCETOOLS_CLIENT_SECRET",
        "COMMERCETOOLS_AUTH_URL",
      ]);
      // the second line keeps only what the first does not name: no name in both, none the environment sets
      assert.deepEqual(result.missingEnv, ["COMMERCETOOLS_STORE_KEYS"]);
      const log = mock.method(console, "log", () => {});
      try {
        report(result);
      } finally {
        log.mock.restore();
      }
      const printed = log.mock.calls.map((c) => c.arguments[0]).join("\n");
      assert.match(
        printed,
        /Set before starting the BFF: COMMERCETOOLS_CLIENT_ID, COMMERCETOOLS_CLIENT_SECRET, COMMERCETOOLS_AUTH_URL/,
      );
    },
  ),
);

test(
  "after a switch, setup lists the .env names no configured integration reads any more, and leaves .env as it is",
  withShop(
    "  demo: false,\n  commerce: 'commercetools',\n  auth: 'commercetools',",
    {
      env: "COMMERCETOOLS_PROJECT_KEY=shop\nCOMMERCETOOLS_STORE_KEYS=x\nFRONTEND_URL=http://localhost:3000\nLOG_LEVEL=info\n",
    },
    async (root) => {
      assert.deepEqual((await setup(root, { install: false })).unusedEnv, []);
      assert.equal(
        (await use(root, ["commerce", "mock", "auth", "mock"])).ok,
        true,
      );
      const result = await setup(root, { install: false });
      assert.equal(result.ok, true);
      // an optional name counts too; FRONTEND_URL is not a vendor's name (the apps read it too), LOG_LEVEL no integration's
      assert.deepEqual(result.unusedEnv, [
        "COMMERCETOOLS_PROJECT_KEY",
        "COMMERCETOOLS_STORE_KEYS",
      ]);
      assert.equal(
        readFileSync(join(root, ".env"), "utf8"),
        "COMMERCETOOLS_PROJECT_KEY=shop\nCOMMERCETOOLS_STORE_KEYS=x\nFRONTEND_URL=http://localhost:3000\nLOG_LEVEL=info\n",
      );
      const log = mock.method(console, "log", () => {});
      try {
        report(result);
      } finally {
        log.mock.restore();
      }
      assert.ok(
        log.mock.calls.some(({ arguments: [line] }) =>
          /^No configured integration reads \(remove from \.env\): COMMERCETOOLS_PROJECT_KEY, COMMERCETOOLS_STORE_KEYS$/.test(
            line,
          ),
        ),
      );
    },
  ),
);

test(
  "setup writes an integration's options into the wiring",
  withShop(
    "  demo: false,\n  commerce: { use: 'commercetools', options: { storeKeys: { 'en-US': 'us-store', 'de-DE': 'eu-store' } } },",
    {},
    async (root) => {
      const result = await setup(root, { install: false });
      assert.equal(result.ok, true);
      const { config } = await import(
        pathToFileURL(join(root, "config/shop/src/config.generated.ts")).href
      );
      assert.deepEqual(config.commerce, {
        use: "commercetools",
        options: { storeKeys: { "en-US": "us-store", "de-DE": "eu-store" } },
      });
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
        "Unknown category \"payments\". Known categories: commerce, search, cms, psp, auth, bot-protection. Fix: use one of them, or declare it in the shop config: categories: ['payments'].",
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

const DEMO_STORES = {
  use: "commercetools",
  options: { storeKeys: { "en-US": "us-store", "de-DE": "eu-store" } },
};

test(
  "use refuses commercetools commerce without its storeKeys, names where to give them, and changes nothing",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  auth: 'mock',",
    {},
    async (root) => {
      const before = snapshot(root);
      const result = await use(root, [
        ...["commerce", "commercetools", "auth", "commercetools"],
      ]);
      assert.deepEqual(result, {
        ok: false,
        errors: [
          `commerce "commercetools" needs the option "storeKeys" or COMMERCETOOLS_STORE_KEYS. Fix: give it in the shop config, e.g. commerce: { use: 'commercetools', options: { storeKeys: … } }, or set COMMERCETOOLS_STORE_KEYS in .env.`,
        ],
      });
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
);

test(
  "use and setup take commercetools commerce without storeKeys when .env sets COMMERCETOOLS_STORE_KEYS",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  auth: 'mock',",
    { env: "COMMERCETOOLS_STORE_KEYS=en-US:us-store,de-DE:eu-store\n" },
    async (root) => {
      const args = ["commerce", "commercetools", "auth", "commercetools"];
      assert.deepEqual(await use(root, args), { ok: true });
      assert.equal((await setup(root, { install: false })).ok, true);
    },
  ),
);

const NO_STORE_KEYS = `commerce "commercetools" needs the option "storeKeys" or COMMERCETOOLS_STORE_KEYS. Fix: give it in the shop config, e.g. commerce: { use: 'commercetools', options: { storeKeys: … } }, or set COMMERCETOOLS_STORE_KEYS in .env.`;

/** use with COMMERCETOOLS_STORE_KEYS in the environment as given (undefined: not there), then put back as it was */
async function useWithEnv(root, value) {
  process.env.COMMERCETOOLS_STORE_KEYS = value;
  if (value === undefined) delete process.env.COMMERCETOOLS_STORE_KEYS;
  try {
    return await use(root, ["commerce", "commercetools"]);
  } finally {
    delete process.env.COMMERCETOOLS_STORE_KEYS;
  }
}

for (const [env, shell] of [
  ["COMMERCETOOLS_STORE_KEYS=\n", undefined],
  ['COMMERCETOOLS_STORE_KEYS=""\n', undefined],
  ["COMMERCETOOLS_STORE_KEYS= # later\n", undefined],
  ["COMMERCETOOLS_STORE_KEYS=en-US:a,de-DE:b\n", ""],
]) {
  test(
    `.env ${JSON.stringify(env)} with ${JSON.stringify(shell)} in the environment does not stand in for storeKeys, as the BFF reads them`,
    withShop("  demo: false,\n  commerce: 'mock',", { env }, async (root) => {
      assert.deepEqual(await useWithEnv(root, shell), {
        ok: false,
        errors: [NO_STORE_KEYS],
      });
    }),
  );
}

test(
  "use takes commercetools commerce without storeKeys when the environment sets COMMERCETOOLS_STORE_KEYS",
  withShop("  demo: false,\n  commerce: 'mock',", {}, async (root) => {
    assert.deepEqual(await useWithEnv(root, "en-US:a,de-DE:b"), { ok: true });
  }),
);

test(
  "use rewrites a category whose integration has options on one line, and keeps the options",
  withShop(
    "  demo: true,\n  commerce: [{ use: 'commercetools', options: { storeKeys: { 'en-US': 'us-store', 'de-DE': 'eu-store' } } }, 'mock'],",
    {},
    async (root) => {
      assert.deepEqual(await use(root, ["commerce", "mock"]), { ok: true });
      assert.deepEqual((await loadConfig(root)).commerce, [
        "mock",
        DEMO_STORES,
      ]);
      assert.deepEqual(await use(root, ["commerce", "commercetools"]), {
        ok: true,
      });
      assert.deepEqual((await loadConfig(root)).commerce, [
        DEMO_STORES,
        "mock",
      ]);
    },
  ),
);

const DEMO_HINT =
  ", or use npm run use demo, which keeps every integration with its options";
for (const [demo, commerce, args, hint] of [
  [false, CT_COMMERCE, ["commerce", "mock"], DEMO_HINT],
  [false, CT_COMMERCE, ["cms", "mock", "commerce", "none"], ""],
  [true, `[${CT_COMMERCE}, 'mock']`, ["commerce", "none"], ""],
]) {
  test(
    `use ${args.join(" ")} ${demo ? "in" : "outside"} the demo refuses to drop commercetools' options, and changes nothing`,
    withShop(
      `  demo: ${demo},\n  commerce: ${commerce},\n  cms: 'mock',`,
      {},
      async (root) => {
        const before = snapshot(root);
        assert.deepEqual(await use(root, args), {
          ok: false,
          errors: [
            `commerce: switching away from "commercetools" would drop its options, and switching back could not give them back. Fix: move them aside by hand first${hint}.`,
          ],
        });
        assert.deepEqual(changed(before, snapshot(root)), []);
      },
    ),
  );
}

test(
  "use outside the demo keeps the options of the integration it switches to",
  withShop(
    "  demo: false,\n  commerce: { use: 'commercetools', options: { storeKeys: { 'en-US': 'a', 'de-DE': 'b' } } },\n  auth: 'commercetools',",
    {},
    async (root) => {
      const original = readFileSync(join(root, CONFIG_FILE), "utf8");
      assert.deepEqual(
        await use(root, ["commerce", "commercetools", "auth", "commercetools"]),
        { ok: true },
      );
      assert.equal(readFileSync(join(root, CONFIG_FILE), "utf8"), original);
    },
  ),
);

test(
  "use replaces a one-line choice with options up to its own closing brace, keeping the line's comment",
  withShop(
    "  demo: false,\n  commerce: { use: 'commercetools', options: { storeKeys: { 'en-US': 'us-store', 'de-DE': 'eu-store' } } }, // stores: see {README}\n  auth: 'commercetools',",
    {},
    async (root) => {
      assert.deepEqual(await use(root, ["demo"]), { ok: true });
      assert.match(
        readFileSync(join(root, CONFIG_FILE), "utf8"),
        /\n {2}commerce: \[\{ use: 'commercetools', options: \{ storeKeys: \{ 'en-US': 'us-store', 'de-DE': 'eu-store' \} \} \}, 'mock'\], \/\/ stores: see \{README\}\n/,
      );
    },
  ),
);

test(
  "use demo gives the commercetools commerce it adds, or finds bare, the demo project's stores",
  withShop(
    "  demo: false,\n  commerce: 'commercetools',\n  auth: 'commercetools',",
    {},
    async (root) => {
      assert.deepEqual(await use(root, ["demo"]), { ok: true });
      assert.deepEqual((await loadConfig(root)).commerce, [
        DEMO_STORES,
        "mock",
      ]);
      assert.equal((await setup(root, { install: false })).ok, true);
      // and demo off keeps them: commercetools commerce without stores cannot start
      assert.deepEqual(await use(root, ["demo", "off"]), { ok: true });
      assert.deepEqual((await loadConfig(root)).commerce, DEMO_STORES);
    },
  ),
);

test(
  "use demo off refuses to drop a choice with the shop's own options, and changes nothing; after making it the default it works",
  withShop(
    "  demo: false,\n  commerce: { use: 'commercetools', options: { storeKeys: { 'en-US': 'a', 'de-DE': 'b' } } },",
    {},
    async (root) => {
      const own = {
        use: "commercetools",
        options: { storeKeys: { "en-US": "a", "de-DE": "b" } },
      };
      assert.deepEqual(await use(root, ["demo"]), { ok: true });
      assert.deepEqual(await use(root, ["commerce", "mock"]), { ok: true });
      const before = snapshot(root);
      assert.deepEqual(await use(root, ["demo", "off"]), {
        ok: false,
        errors: [
          `commerce: demo off would drop "commercetools" and its options, and switching back could not give them back. Fix: make it the default first: npm run use commerce commercetools.`,
        ],
      });
      assert.deepEqual(changed(before, snapshot(root)), []);
      assert.deepEqual(await use(root, ["commerce", "commercetools"]), {
        ok: true,
      });
      assert.deepEqual(await use(root, ["demo", "off"]), { ok: true });
      assert.deepEqual((await loadConfig(root)).commerce, own);
    },
  ),
);

test(
  "use refuses an unknown category with the known ones",
  withShop("  demo: false,\n  commerce: 'mock',", {}, async (root) => {
    const result = await use(root, ["payments", "mock"]);
    assert.deepEqual(result.errors, [
      "Unknown category \"payments\". Known categories: commerce, search, cms, psp, auth, bot-protection. Fix: use one of them, or declare it in the shop config: categories: ['payments'].",
    ]);
  }),
);

test(
  "use refuses a value wrapped over several lines (hand-formatted) and changes nothing",
  withShop(
    `  demo: true,\n  commerce: [\n    'mock',\n    ${CT_COMMERCE},\n  ],\n  auth: [\n    'mock',\n  ],`,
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
    "  demo: false,\n  commerce: 'mock',\n  // the shop's content\n  cms: 'mock',\n  psp: 'mock',",
    { env: "FRONTEND_URL=http://localhost:3000\n" },
    async (root) => {
      const before = snapshot(root);
      assert.deepEqual(await use(root, ["cms", "contentful"]), {
        ok: true,
      });
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.equal(
        readFileSync(join(root, CONFIG_FILE), "utf8"),
        before[CONFIG_FILE].replace("cms: 'mock',", "cms: 'contentful',"),
      );
      assert.deepEqual(
        changed(before, snapshot(root)),
        [
          GENERATED,
          "config/shop/package.json",
          DEMO_GENERATED,
          STOREFRONT_GENERATED,
          IMAGES_GENERATED,
          // contentful brings the storefront its image hosts and preview
          "apps/presentation/package.json",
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
      // every commerce integration in the repository, the config's own first; commercetools with the demo's stores
      assert.deepEqual(demo.commerce, [current, DEMO_STORES]);
      assert.equal((await use(root, ["demo", "off"])).ok, true);
      assert.equal(readFileSync(join(root, CONFIG_FILE), "utf8"), original);
      // and setup after switching back writes every file as it was
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
);

// --- descriptors: one package per category, each exporting its port ---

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
      if (!CATEGORIES.includes(folder)) {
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
  assert.deepEqual(packages, [
    "auth",
    "bot-protection",
    "cms",
    "commerce",
    "core",
    "psp",
  ]);
});

test(
  "switching a category away and back leaves every file setup writes as it was",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  cms: 'mock',\n  psp: 'mock',",
    {},
    async (root) => {
      // a dependency after the integrations, so a re-added one would land elsewhere
      writeFileSync(
        join(root, "config/shop/package.json"),
        `${JSON.stringify({ name: "@config/shop", dependencies: { "@integrations/mock-cms": "*", "@integrations/mock-commerce": "*", "@integrations/mock-psp": "*", zod: "*" } }, null, 2)}\n`,
      );
      await setup(root, { install: false });
      const before = snapshot(root);
      assert.equal((await use(root, ["cms", "contentful"])).ok, true);
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.equal((await use(root, ["cms", "mock"])).ok, true);
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
);

test(
  "switching there and back, categories added and left out again with none, leaves the config as written (comment, no last comma), every setup file and .env byte for byte",
  withShop(
    "  demo: false,\n  commerce: 'mock', // the shop's catalog\n  auth: 'mock'",
    { env: "FRONTEND_URL=http://localhost:3000\n" },
    async (root) => {
      await setup(root, { install: false });
      const before = snapshot(root);
      const there = ["cms", "contentful", "psp", "mock"];
      assert.deepEqual(await use(root, there), { ok: true });
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.match(
        readFileSync(join(root, CONFIG_FILE), "utf8"),
        /^ {2}cms: 'contentful',$/m,
      );
      assert.ok(changed(before, snapshot(root)).includes(GENERATED));
      const back = ["cms", "none", "psp", "none"];
      assert.deepEqual(await use(root, back), { ok: true });
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
);

test(
  "a category whose name has a dash is left out and switched back like any other: quoted in the config, every file byte for byte",
  withShop(COMMITTED, {}, async (root) => {
    assert.equal((await setup(root, { install: false })).ok, true);
    const before = snapshot(root);
    const folder = "integrations/mock/bot-protection";
    assert.ok(integrationWorkspaces(root).includes(folder));

    assert.deepEqual(await use(root, ["bot-protection", "none"]), { ok: true });
    assert.equal((await setup(root, { install: false })).ok, true);
    assert.ok(!integrationWorkspaces(root).includes(folder));
    assert.doesNotMatch(
      readFileSync(join(root, GENERATED), "utf8"),
      /mock-bot-protection/,
    );

    assert.deepEqual(await use(root, ["bot-protection", "mock"]), { ok: true });
    assert.equal((await setup(root, { install: false })).ok, true);
    assert.deepEqual(changed(before, snapshot(root)), []);
  }),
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
  "a config with CRLF line endings keeps them: a category left out and switched back gives the file back",
  withShop(COMMITTED, {}, async (root) => {
    const file = join(root, CONFIG_FILE);
    const original = readFileSync(file, "utf8").replace(/\n/g, "\r\n");
    writeFileSync(file, original);
    assert.deepEqual(await use(root, ["cms", "none"]), { ok: true });
    assert.doesNotMatch(readFileSync(file, "utf8"), /(^|[^\r])\n/);
    assert.deepEqual(await use(root, ["cms", "mock"]), { ok: true });
    assert.equal(readFileSync(file, "utf8"), original);
  }),
);

test(
  "a config out of category order comes back in category order: a re-added line goes after the nearest category before it",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  auth: 'mock',\n  cms: 'mock',",
    {},
    async (root) => {
      const file = join(root, CONFIG_FILE);
      assert.deepEqual(await use(root, ["cms", "none"]), { ok: true });
      assert.deepEqual(await use(root, ["cms", "mock"]), { ok: true });
      assert.match(
        readFileSync(file, "utf8"),
        /commerce: 'mock',\n {2}cms: 'mock',\n {2}auth: 'mock',/,
      );
    },
  ),
);

test(
  "use <category> none refuses, writing nothing, when a comment line sits above the key: switching back could not put it back",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  // pages and layout\n  cms: 'mock',\n  psp: 'mock',",
    {},
    async (root) => {
      const before = snapshot(root);
      assert.deepEqual((await use(root, ["cms", "none"])).errors, [
        `${CONFIG_FILE}:6: the comment "// pages and layout" sits above "cms" and would stay behind; move or remove it by hand, then run the command again.`,
      ]);
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
);

test(
  "use <category> none refuses when a blank line sits above the key, also below a comment: it would stay behind",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  // pages and layout\n\n  cms: 'mock',\n  psp: 'mock',",
    {},
    async (root) => {
      const before = snapshot(root);
      assert.deepEqual((await use(root, ["cms", "none"])).errors, [
        `${CONFIG_FILE}:7: a blank line sits above "cms" and would stay behind; remove it by hand, then run the command again.`,
      ]);
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
);

test(
  "use <category> none refuses when a blank line sits above the key, so switching back cannot move it",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n\n  cms: 'mock',\n  psp: 'mock',",
    {},
    async (root) => {
      const before = snapshot(root);
      assert.deepEqual((await use(root, ["cms", "none"])).errors, [
        `${CONFIG_FILE}:6: a blank line sits above "cms" and would stay behind; remove it by hand, then run the command again.`,
      ]);
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
);

test(
  "a block comment at the end of the line above is no comment line: none and back give the file back",
  withShop(
    "  demo: false,\n  commerce: 'mock', /* the platform */\n  cms: 'mock',\n  psp: 'mock',",
    {},
    async (root) => {
      const file = join(root, CONFIG_FILE);
      const original = readFileSync(file, "utf8");
      assert.deepEqual(await use(root, ["cms", "none"]), { ok: true });
      assert.deepEqual(await use(root, ["cms", "mock"]), { ok: true });
      assert.equal(readFileSync(file, "utf8"), original);
    },
  ),
);

test(
  "use refuses, writing nothing, when its edit would not give the intended config (a key inside a block comment)",
  withShop(
    "  demo: false,\n  /*\n  cms: 'mock',\n  */\n  commerce: 'mock',\n  cms: 'mock',",
    {},
    async (root) => {
      const before = snapshot(root);
      const result = await use(root, ["cms", "contentful"]);
      assert.deepEqual(result.errors, [
        `${CONFIG_FILE}: the edit would not give the intended config (is a key inside a comment?); edit it by hand.`,
      ]);
      assert.deepEqual(changed(before, snapshot(root)), []);
    },
  ),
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
  "use switches several categories in one call, checked together; one pair alone is refused with the combined command",
  withShop(
    "  demo: false,\n  commerce: 'commercetools',\n  auth: 'commercetools',",
    { env: "COMMERCETOOLS_STORE_KEYS=en-US:us-store,de-DE:eu-store\n" },
    async (root) => {
      // The stores come from .env: the shop the test starts from is set up as it is
      assert.equal((await setup(root, { install: false })).ok, true);
      const before = snapshot(root);
      const alone = await use(root, ["commerce", "mock"]);
      assert.deepEqual(alone.errors, [
        'auth "commercetools" requires commerce "commercetools" (configured: "mock"). Fix: npm run use commerce mock auth mock, or npm run use auth commercetools commerce commercetools.',
      ]);
      assert.deepEqual(changed(before, snapshot(root)), []);

      assert.deepEqual(await use(root, ["commerce", "mock", "auth", "mock"]), {
        ok: true,
      });
      const config = await loadConfig(root);
      assert.equal(config.commerce, "mock");
      assert.equal(config.auth, "mock");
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
      // the descriptor's description too, for the switcher to show
      assert.match(switcher, /accounts kept in BFF memory/);
      // each sign-in requires its own commerce: the two coupled selections, never a mixed one
      const selections = [
        ...switcher.matchAll(/"([a-z-]+(?:_[a-z-]+){5})"/g),
      ].map((m) => m[1]);
      assert.deepEqual(
        new Set(selections),
        new Set([
          "mock_none_none_mock_mock_none",
          "commercetools_none_none_mock_commercetools_none",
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
        /export const PaymentPage: ComponentType<PaymentPageProps> \| null = null/,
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

// --- what the configured integrations bring to the storefront: images (`exports["./images"]`), a CMS's preview
// (`exports["./preview"]`) ---

const images = (root) => readFileSync(join(root, IMAGES_GENERATED), "utf8");
const server = (root) => readFileSync(join(root, STOREFRONT_GENERATED), "utf8");

test(
  "the storefront imports the images entry of each configured integration that has one, the configured CMS's preview, and depends on them",
  withShop(
    `  demo: false,\n  commerce: ${CT_COMMERCE},\n  cms: 'contentful',`,
    {},
    async (root) => {
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.match(
        images(root),
        /import \{ images as commercetoolsCommerce \} from "@integrations\/commercetools-commerce\/images";\nimport \{ images as contentfulCms \} from "@integrations\/contentful-cms\/images";/,
      );
      assert.match(
        images(root),
        /export const imageSources: readonly ImageSource\[\] = \[\s*\.\.\.commercetoolsCommerce,\s*\.\.\.contentfulCms,?\s*\];/,
      );
      // client components read the images file: it imports no preview and no payment page
      assert.doesNotMatch(images(root), /preview|page/);
      // the server wiring refuses a client bundle, and takes the preview from the configured CMS
      assert.match(server(root), /^import "server-only";$/m);
      assert.match(
        server(root),
        /import \{ preview \} from "@integrations\/contentful-cms\/preview";\s*\/\/ [^\n]*\s*export const cmsPreview: CmsPreview = preview\(\{\s*CONTENTFUL_SPACE: process\.env\.CONTENTFUL_SPACE,/,
      );
      assert.deepEqual(integrationDeps(root, "presentation"), [
        "@integrations/commercetools-commerce",
        "@integrations/contentful-cms",
      ]);
    },
  ),
);

test(
  "integrations without images or a preview bring nothing to the storefront",
  withShop("  demo: false,\n  commerce: 'mock',", {}, async (root) => {
    assert.equal((await setup(root, { install: false })).ok, true);
    assert.match(
      images(root),
      /export const imageSources: readonly ImageSource\[\] = \[\];/,
    );
    // no CMS, no preview: the draft route answers 404
    assert.match(
      server(root),
      /export const cmsPreview: CmsPreview \| null = null;/,
    );
    assert.deepEqual(integrationDeps(root, "presentation"), []);
  }),
);

test(
  "the mock CMS brings its preview",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  cms: 'mock',",
    {},
    async (root) => {
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.match(
        server(root),
        /import \{ preview \} from "@integrations\/mock-cms\/preview";\s*\/\/ [^\n]*\s*export const cmsPreview: CmsPreview = preview\(\{\s*MOCK_CMS_PREVIEW_ORIGINS: process\.env\.MOCK_CMS_PREVIEW_ORIGINS,\s*\}\);/,
      );
      assert.deepEqual(integrationDeps(root, "presentation"), [
        "@integrations/mock-cms",
      ]);
    },
  ),
);

test(
  "with several CMSes (demo), the preview is the configured default CMS's, the images every CMS's",
  withShop(
    "  demo: true,\n  commerce: 'mock',\n  cms: ['mock', 'contentful'],",
    {},
    async (root) => {
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.match(
        server(root),
        /import \{ preview \} from "@integrations\/mock-cms\/preview";\s*\/\/ [^\n]*\s*export const cmsPreview: CmsPreview = preview\(\{\s*MOCK_CMS_PREVIEW_ORIGINS: process\.env\.MOCK_CMS_PREVIEW_ORIGINS,\s*\}\);/,
      );
      assert.match(
        images(root),
        /export const imageSources: readonly ImageSource\[\] = \[\.\.\.contentfulCms\];/,
      );
    },
  ),
);

// --- config:check and removal ---

/** The files setup writes: where a removed integration must leave nothing. */
const SETUP_FILES = [
  "package.json",
  "apps/bff/package.json",
  "apps/presentation/package.json",
  "config/shop/package.json",
  GENERATED,
  CONFIG_GENERATED,
  STOREFRONT_GENERATED,
  IMAGES_GENERATED,
  DEMO_GENERATED,
];
const mentions = (root, text) =>
  SETUP_FILES.filter(
    (path) =>
      existsSync(join(root, path)) &&
      readFileSync(join(root, path), "utf8").includes(text),
  );

test(
  "config:check passes on what setup wrote, and fails, naming the files, when setup would change one",
  withShop(
    "  demo: false,\n  commerce: 'mock',",
    STORE_KEYS_ENV,
    async (root) => {
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.deepEqual(await configCheck(root), { ok: true, errors: [] });
      assert.equal((await use(root, ["commerce", "commercetools"])).ok, true);
      const result = await configCheck(root);
      assert.equal(result.ok, false);
      assert.match(
        result.errors.join("\n"),
        /setup would change .*package\.json/,
      );
    },
  ),
);

test(
  "config:check fails for an installed integration the config no longer uses",
  withShop("  demo: false,\n  commerce: 'mock',", {}, async (root) => {
    assert.equal((await setup(root, { install: false })).ok, true);
    writeFileSync(
      join(root, "package-lock.json"),
      JSON.stringify({
        packages: {
          "integrations/mock/commerce": { name: "@integrations/mock-commerce" },
          "integrations/mock/core": { name: "@integrations/mock-core" },
          "integrations/mock/commerce/node_modules/nested": {},
          "integrations/commercetools/auth": {
            name: "@integrations/commercetools-auth",
          },
        },
      }),
    );
    const result = await configCheck(root);
    assert.equal(result.ok, false);
    assert.deepEqual(result.errors, [
      "integrations/commercetools/auth is installed (package-lock.json) but not configured. Fix: npm run setup.",
    ]);
  }),
);

test(
  "config:check passes when the lockfile keeps an integration npm marks extraneous",
  withShop("  demo: false,\n  commerce: 'mock',", {}, async (root) => {
    assert.equal((await setup(root, { install: false })).ok, true);
    writeFileSync(
      join(root, "package-lock.json"),
      JSON.stringify({
        packages: {
          "integrations/mock/commerce": { name: "@integrations/mock-commerce" },
          "integrations/mock/core": { name: "@integrations/mock-core" },
          "integrations/mock/auth": { extraneous: true },
        },
      }),
    );
    assert.deepEqual(await configCheck(root), { ok: true, errors: [] });
  }),
);

test(
  "removing one part of a vendor, then the whole vendor: no import or config line is left",
  withShop(
    `  demo: false,\n  commerce: ${CT_COMMERCE},\n  auth: 'commercetools',`,
    { env: "FRONTEND_URL=http://localhost:3000\n" },
    async (root) => {
      const envExample = readFileSync(join(root, ".env.example"), "utf8");
      assert.equal((await setup(root, { install: false })).ok, true);

      // commercetools auth goes; its commerce and core stay
      writeConfig(root, `  demo: false,\n  commerce: ${CT_COMMERCE},`);
      rmSync(join(root, "integrations/commercetools/auth"), {
        recursive: true,
      });
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.deepEqual(mentions(root, "commercetools-auth"), []);
      // the vendor's folder stays, so does its .env.example block
      assert.equal(
        readFileSync(join(root, ".env.example"), "utf8"),
        envExample,
      );
      assert.deepEqual(integrationWorkspaces(root), [
        "integrations/commercetools/bootstrap",
        "integrations/commercetools/commerce",
        "integrations/commercetools/core",
      ]);
      assert.deepEqual(await configCheck(root), { ok: true, errors: [] });

      // then the whole vendor
      writeConfig(root, "  demo: false,\n  commerce: 'mock',");
      rmSync(join(root, "integrations/commercetools"), { recursive: true });
      assert.ok(
        (await configCheck(root)).errors.includes(
          "setup would change .env.example. Fix: npm run setup, and commit what it writes.",
        ),
      );
      assert.equal((await setup(root, { install: false })).ok, true);
      assert.deepEqual(mentions(root, "commercetools"), []);
      // its .env.example block goes, every other block stays as it was
      assert.equal(
        readFileSync(join(root, ".env.example"), "utf8"),
        envExample.replace(/# -+\n# Commercetools [\s\S]*?(?=# -+\n# BFF)/, ""),
      );
      // .env is the developer's: setup never writes it
      assert.equal(
        readFileSync(join(root, ".env"), "utf8"),
        "FRONTEND_URL=http://localhost:3000\n",
      );
      assert.deepEqual(await configCheck(root), { ok: true, errors: [] });
    },
  ),
);

test(
  "setup names a configured package that depends on a removed one, and changes nothing",
  withShop(`  demo: false,\n  commerce: ${CT_COMMERCE},`, {}, async (root) => {
    rmSync(join(root, "integrations/commercetools/core"), { recursive: true });
    const before = snapshot(root);
    const result = await setup(root, { install: false });
    assert.equal(result.ok, false);
    assert.deepEqual(result.errors, [
      "@integrations/commercetools-commerce depends on @integrations/commercetools-core, which is not in integrations/. Fix: restore it, or switch away from @integrations/commercetools-commerce.",
      "@integrations/commercetools-bootstrap depends on @integrations/commercetools-core, which is not in integrations/. Fix: restore it, or switch away from @integrations/commercetools-bootstrap.",
    ]);
    assert.deepEqual(changed(before, snapshot(root)), []);
  }),
);

test(
  "setup names a configured package that depends on an integration the config does not use",
  withShop("  demo: false,\n  commerce: 'mock',", {}, async (root) => {
    const path = "integrations/mock/commerce/package.json";
    const pkg = readJson(root, path);
    pkg.peerDependencies = {
      ...pkg.peerDependencies,
      "@integrations/contentful-cms": "*",
    };
    writeFileSync(join(root, path), json(pkg));
    const result = await setup(root, { install: false });
    assert.deepEqual(result.errors, [
      "@integrations/mock-commerce depends on @integrations/contentful-cms, which the config does not use. Fix: configure it, or switch away from @integrations/mock-commerce.",
    ]);
  }),
);
