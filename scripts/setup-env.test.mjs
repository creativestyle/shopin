// npm run setup from a fresh clone: the version check, the .env step and what is printed. Never a real platform.
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs, {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { parseEnv } from "node:util";
import {
  KEYS,
  KEYS_NOTICE,
  NOTES_FILE,
  NO_ACCOUNT,
  canAsk,
  envGroups,
  setValue,
  terminalAsk,
  writeEnv,
} from "./setup-env.mjs";
import { start, versionErrors } from "./setup-start.mjs";
import {
  CONFIG_FILE,
  envBlocks,
  findIntegrations,
  loadConfig,
  report,
  setup,
} from "./setup.mjs";
import { COMMITTED, REPO, changed, snapshot, withShop } from "./test-shop.mjs";

const read = (root, path) => readFileSync(join(root, path), "utf8");
const mode = (root) => statSync(join(root, ".env")).mode & 0o777;
const flat = (text) => text.replace(/\s+/g, " ").trim();
const never = () => assert.fail("nothing is asked here");

/** A shop on an integration of its own that needs an account: one plain variable, one secret, one optional, one URL. */
const ACME = "  demo: false,\n  commerce: 'mock',\n  cms: 'acme',";
const RULE = `# ${"-".repeat(77)}`;
const withAcme = (options, fn) =>
  withShop(ACME, options, async (root) => {
    mkdirSync(join(root, "integrations/acme/cms/src"), { recursive: true });
    writeFileSync(
      join(root, "integrations/acme/cms/package.json"),
      JSON.stringify({ name: "@integrations/acme-cms" }),
    );
    writeFileSync(
      join(root, "integrations/acme/cms/src/descriptor.ts"),
      `export const descriptor = { category: 'cms', name: 'Acme', description: '', env: ['ACME_SPACE', 'ACME_TOKEN', 'ACME_URL'], optionalEnv: ['ACME_EXTRA'], secrets: ['ACME_TOKEN'], options: {} }\n`,
    );
    appendFileSync(
      join(root, ".env.example"),
      `\n${RULE}\n# Acme (integrations/acme)\n${RULE}\n# Account: https://acme.example/sign-up\n\n# The space's id.\nACME_SPACE=\n\n# The token, with the read scope.\nACME_TOKEN=\n\n# Where it answers.\nACME_URL=\n\n# Something extra.\nACME_EXTRA=\n`,
    );
    await fn(root);
  });

/** Setup with the .env step, its report included; everything printed. `answers`: per variable what is typed. */
async function runSetup(root, { answers = {}, env = {}, ask } = {}) {
  const printed = [];
  const asked = [];
  const mocks = ["log", "error"].map((stream) =>
    mock.method(console, stream, (line) => printed.push(line)),
  );
  try {
    const result = await setup(root, {
      install: false,
      env,
      dotenv: {
        ask:
          ask ??
          (async (question, hidden) => {
            const name = question.split(" ")[0];
            asked.push([name, hidden]);
            const answer = answers[name] ?? "";
            return Array.isArray(answer) ? answer.shift() : answer;
          }),
      },
    });
    report(result);
    return {
      result,
      asked,
      output: printed.join("\n"),
      exitCode: process.exitCode,
    };
  } finally {
    mocks.forEach((m) => m.mock.restore());
    process.exitCode = undefined;
  }
}

// --- before anything is installed ---

test("a Node or npm below engines is named with the required version and where to get it", () => {
  const { engines } = JSON.parse(read(REPO, "package.json"));
  assert.deepEqual(
    versionErrors(engines, { node: "24.0.0", npm: "11.11.0" }),
    [],
  );
  assert.deepEqual(
    versionErrors(engines, { node: "25.8.2", npm: "12.0.0" }),
    [],
  );
  assert.deepEqual(versionErrors(engines, { node: "22.13.1", npm: "11.9.4" }), [
    `node ${engines.node} is required, found 22.13.1. Install it: https://nodejs.org/en/download`,
    `npm ${engines.npm} is required, found 11.9.4. Install it: npm install -g npm@11.11.0`,
  ]);
});

const NEW_ENOUGH = { node: "24.0.0", npm: "11.11.0" };
/** What `start` runs in this folder, each command in one line. */
function started(root, options = {}) {
  const ran = [];
  const code = start(root, {
    found: NEW_ENOUGH,
    ...options,
    exec: (command, args) => {
      ran.push([command, ...args].join(" "));
      return options.status?.(command) ?? 0;
    },
  });
  return { ran, code };
}

test(
  "on a version too low nothing runs",
  withShop(COMMITTED, {}, (root) => {
    const error = mock.method(console, "error", () => {});
    try {
      const found = { ...NEW_ENOUGH, node: "20.4.0" };
      assert.deepEqual(started(root, { found }), { ran: [], code: 1 });
      assert.match(error.mock.calls[0].arguments[0], /^Versions: failed\n/);
    } finally {
      error.mock.restore();
    }
  }),
);

test(
  "without a completed install npm install runs first; with one it does not; a failing step is named and ends the run with its code",
  withShop(COMMITTED, {}, (root) => {
    // the temp shop's node_modules is this repository's: an empty folder stands for a half-finished install
    const fresh = join(root, "fresh");
    mkdirSync(join(fresh, "node_modules"), { recursive: true });
    writeFileSync(join(fresh, "package.json"), read(root, "package.json"));

    const first = started(fresh, { args: ["--given"] });
    assert.equal(first.code, 0);
    assert.equal(first.ran.length, 3);
    assert.equal(first.ran[0], "npm install");
    assert.match(
      first.ran[1],
      /^npx turbo run build --filter=@core\/integration-kit/,
    );
    assert.match(first.ran[2], /setup\.mjs --given$/);

    const error = mock.method(console, "error", () => {});
    try {
      const failing = started(fresh, { status: () => 7 });
      assert.deepEqual(failing, { ran: ["npm install"], code: 7 });
      started(fresh, { status: (command) => (command === "npx" ? 7 : 0) });
      // setup.mjs prints its own report
      const last = (command) => (command === process.execPath ? 7 : 0);
      assert.equal(started(fresh, { status: last }).code, 7);
      const printed = error.mock.calls.map((call) => call.arguments[0]);
      assert.deepEqual(printed, [
        "npm install: failed",
        `${first.ran[1]}: failed`,
      ]);
    } finally {
      error.mock.restore();
    }

    writeFileSync(join(fresh, "node_modules/.package-lock.json"), "{}");
    assert.ok(!started(fresh).ran.includes("npm install"));
  }),
);

test(
  "the commands setup starts get turbo's telemetry and update check switched off",
  withShop(COMMITTED, {}, (root) => {
    const bin = join(root, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "package.json"), read(root, "package.json"));
    // npx fails, so setup.mjs itself never starts
    for (const [name, code] of Object.entries({ npm: 0, npx: 7 })) {
      const stub = `#!/bin/sh\necho "${name} $TURBO_TELEMETRY_DISABLED $TURBO_NO_UPDATE_NOTIFIER" >> ran\nexit ${code}\n`;
      writeFileSync(join(bin, name), stub, { mode: 0o755 });
    }
    const before = { ...process.env };
    const error = mock.method(console, "error", () => {});
    process.env.PATH = `${bin}:${before.PATH}`;
    delete process.env.TURBO_TELEMETRY_DISABLED;
    delete process.env.TURBO_NO_UPDATE_NOTIFIER;
    try {
      assert.equal(start(bin, { found: NEW_ENOUGH }), 7);
    } finally {
      Object.assign(process.env, before);
      error.mock.restore();
    }
    assert.equal(read(bin, "ran"), "npm 1 1\nnpx 1 1\n");
  }),
);

// --- .env at a terminal ---

test(
  "on the committed config a new .env is the template with five keys of 32 bytes, for its owner only; nothing is asked and a second run changes no byte",
  withShop(COMMITTED, {}, async (root) => {
    const { output } = await runSetup(root, { ask: never });
    const env = read(root, ".env");
    const values = parseEnv(env);
    for (const name of KEYS) {
      assert.equal(Buffer.from(values[name], "base64").length, 32, name);
      assert.ok(!output.includes(values[name]), `${name} is printed`);
    }
    assert.equal(new Set(KEYS.map((name) => values[name])).size, 5);
    assert.equal(
      KEYS.reduce((text, name) => text.replace(values[name], ""), env),
      read(root, ".env.example"),
    );
    assert.equal(values.FRONTEND_URL, "http://localhost:3000");
    assert.equal(values.NEXT_BFF_INTERNAL_URL, "http://localhost:4000/bff");
    assert.equal(
      values.NEXT_PUBLIC_BFF_EXTERNAL_URL,
      "http://localhost:4000/bff",
    );
    assert.equal(mode(root), 0o600);

    const again = await runSetup(root, { ask: never });
    assert.equal(read(root, ".env"), env);
    assert.match(again.output, /^\.env: done \(nothing to change\)$/m);
  }),
);

test(
  "the generated draft secret survives the preview URL it is pasted into unescaped; the token keys are standard base64",
  withShop(COMMITTED, {}, async (root) => {
    // These bytes are a + and a / in standard base64: random ones would fail only half of the runs
    const bytes = Buffer.alloc(32, Buffer.from("+/+/", "base64"));
    const random = mock.method(crypto, "randomBytes", () => bytes);
    syncBuiltinESMExports();
    try {
      await runSetup(root, { ask: never });
    } finally {
      random.mock.restore();
      syncBuiltinESMExports();
    }
    const { NEXT_DRAFT_MODE_SECRET: secret, ...values } = parseEnv(
      read(root, ".env"),
    );
    assert.deepEqual(Buffer.from(secret, "base64url"), bytes);
    assert.equal(
      new URLSearchParams(`secret=${secret}&slug=home`).get("secret"),
      secret,
    );
    assert.equal(values.JWT_SIGNING_KEY, bytes.toString("base64"));
  }),
);

test(
  "the run on the committed config ends with no account needed, the URLs, npm run dev and what the keys are for; statuses are words, without colour",
  withShop(COMMITTED, {}, async (root) => {
    const { output } = await runSetup(root, { ask: never });
    assert.ok(
      output.endsWith(
        `${NO_ACCOUNT}\nStorefront: http://localhost:3000\nBFF: http://localhost:4000/bff\nNext: npm run dev\n${KEYS_NOTICE}`,
      ),
      output,
    );
    assert.match(
      KEYS_NOTICE,
      /this machine only.*[Ee]very deployment.*signs every shopper out/,
    );
    for (const step of ["Shop config", "\\.env", "Wiring", "npm install"]) {
      assert.match(
        output,
        new RegExp(`^${step}: (done|skipped|failed)( \\(|$)`, "m"),
      );
    }
    // eslint-disable-next-line no-control-regex
    assert.doesNotMatch(output, /\u001b/);
  }),
);

test(
  "a name is called unused only when .env gives it a value of its own: not on the first run, but for a filled leftover",
  withShop(COMMITTED, {}, async (root) => {
    const first = await runSetup(root, { ask: never });
    assert.doesNotMatch(first.output, /No configured integration reads/);
    const filled = setValue(read(root, ".env"), "CONTENTFUL_SPACE", "left");
    // emptied: no longer the template's "master", and still nothing to remove
    const env = setValue(filled, "CONTENTFUL_ENVIRONMENT", "");
    writeFileSync(join(root, ".env"), env);
    const { output } = await runSetup(root, { ask: never });
    assert.match(
      output,
      /^No configured integration reads \(remove from \.env\): CONTENTFUL_SPACE$/m,
    );
  }),
);

const FILLED = (eol, { space = "shop", url = "https://acme.example" } = {}) =>
  [
    "# mine",
    "NEXT_BFF_INTERNAL_URL=http://localhost:4000/bff",
    "NEXT_PUBLIC_BFF_EXTERNAL_URL=http://localhost:4000/bff",
    "FRONTEND_URL=http://localhost:3000",
    ...KEYS.map(
      (name) => `${name}=${Buffer.alloc(32, name).toString("base64")}`,
    ),
    `ACME_SPACE=${space}`,
    "",
    "ACME_TOKEN='a token'  # quoted by hand",
    `ACME_URL=${url}`,
    "ACME_EXTRA=x",
  ].join(eol);

for (const [ending, eol, last] of [
  ["LF", "\n", "\n"],
  ["CRLF", "\r\n", "\r\n"],
  ["no last newline", "\n", ""],
]) {
  test(
    `one value emptied and one invalid are the two named, and no byte of .env and the shop config changes (${ending})`,
    withAcme(
      { env: FILLED(eol, { space: "", url: "not-a-url-SENTINEL" }) + last },
      async (root) => {
        const before = [read(root, ".env"), read(root, CONFIG_FILE)];
        const { result, output } = await runSetup(root);
        assert.deepEqual(result.review.empty, ["ACME_SPACE"]);
        assert.deepEqual(result.review.invalid, [
          "ACME_URL must be an absolute http or https URL",
        ]);
        assert.doesNotMatch(output, /SENTINEL/);
        assert.deepEqual([read(root, ".env"), read(root, CONFIG_FILE)], before);
      },
    ),
  );

  test(
    `an emptied key and an entered value change their own lines alone (${ending})`,
    withAcme(
      {
        env:
          FILLED(eol, { space: "" }).replace(
            /^(JWT_SIGNING_KEY=).*?(?=\r?$)/m,
            "$1",
          ) + last,
      },
      async (root) => {
        const before = read(root, ".env").split("\n");
        await runSetup(root, { answers: { ACME_SPACE: "my-space" } });
        const after = read(root, ".env").split("\n");
        assert.equal(after.length, before.length);
        const cr = eol === "\r\n" ? "\r" : "";
        const differing = after.filter((line, i) => line !== before[i]);
        assert.equal(differing.length, 2);
        assert.match(
          differing[0],
          new RegExp(`^JWT_SIGNING_KEY=[A-Za-z0-9+/]{43}=${cr}$`),
        );
        assert.equal(differing[1], `ACME_SPACE=my-space${cr}`);
      },
    ),
  );
}

for (const [ending, eol] of [
  ["LF", "\n"],
  ["CRLF", "\r\n"],
]) {
  test(
    `a variable .env does not name is added below its description, once for neighbours that share it (${ending})`,
    withAcme(
      { env: `# mine${eol}FRONTEND_URL=http://localhost:3000${eol}` },
      async (root) => {
        const before = read(root, ".env");
        await runSetup(root, { answers: { ACME_SPACE: "shop" } });
        const after = read(root, ".env");
        assert.ok(after.startsWith(before));
        const added = after.slice(before.length);
        assert.ok(
          added.endsWith(`${eol}# The space's id.${eol}ACME_SPACE=shop${eol}`),
          added,
        );
        assert.equal(added.split("# Four base64-encoded").length, 2);
        assert.match(
          added,
          /^# Four base64-encoded.*\r?\n(#.*\r?\n)+JWT_ENCRYPTION_KEY=.*\r?\nJWT_SIGNING_KEY=.*\r?\nCSRF_TOKEN_ENCRYPTION_KEY=.*\r?\nCSRF_TOKEN_SIGNING_KEY=/m,
        );
        assert.equal(
          after.split("\n").length,
          after.split(eol).length,
          "one kind of line ending",
        );
        assert.equal(after.includes("\r"), eol === "\r\n");
      },
    ),
  );
}

test("a value goes to the last line that sets the name, or a new line; an edit that would change another variable is refused", () => {
  assert.equal(setValue("A=1\nA=\n", "A", "2"), "A=1\nA=2\n");
  assert.equal(
    setValue("export A=1\r\nB=1\r\n", "A", "2"),
    "export A=2\r\nB=1\r\n",
  );
  assert.equal(setValue("B=1", "A", "2"), "B=1\nA=2\n");
  // Node reads this as A = "B=1": setting A would make B appear
  assert.equal(setValue("A=   \nB=1\n", "A", "2"), undefined);
  // the name inside another variable's multi-line value
  assert.equal(setValue("B='x\nA=\n'\n", "A", "2"), undefined);
});

test(
  "secrets are asked for hidden, other values not; a secret typed is in .env alone, and an existing .env becomes its owner's",
  withAcme({ env: "" }, async (root) => {
    chmodSync(join(root, ".env"), 0o644);
    const { asked, output } = await runSetup(root, {
      answers: {
        ACME_SPACE: "shop",
        // the first is refused (a space), asked again
        ACME_TOKEN: ["SENTINEL one", "SENTINEL-two"],
        ACME_URL: "https://acme.example",
      },
    });
    assert.deepEqual(asked, [
      ["ACME_SPACE", false],
      ["ACME_TOKEN", true],
      ["ACME_TOKEN", true],
      ["ACME_URL", false],
    ]);
    assert.equal(parseEnv(read(root, ".env")).ACME_TOKEN, "SENTINEL-two");
    assert.equal(mode(root), 0o600);
    assert.doesNotMatch(output, /SENTINEL/);
    const holding = Object.entries(snapshot(root))
      .filter(([, text]) => text.includes("SENTINEL"))
      .map(([path]) => path);
    assert.deepEqual(holding, [".env"]);
  }),
);

test(
  "a value the environment sets is copied into .env without being asked or printed; one that .env cannot hold is named",
  withAcme({ env: FILLED("\n", { space: "", url: "" }) }, async (root) => {
    const { output } = await runSetup(root, {
      ask: never,
      env: {
        ACME_SPACE: "SENTINEL-space",
        ACME_URL: "https://x.example/$SENTINEL",
      },
    });
    assert.equal(parseEnv(read(root, ".env")).ACME_SPACE, "SENTINEL-space");
    assert.equal(parseEnv(read(root, ".env")).ACME_URL, "");
    assert.match(
      output,
      /taken from the environment: ACME_SPACE; not set: ACME_URL holds /,
    );
    assert.doesNotMatch(output, /SENTINEL/);
  }),
);

test(
  "in a new .env a value the environment sets wins over a template default, but not over a local URL; an existing .env keeps its own",
  withShop(COMMITTED, {}, async (root) => {
    const write = (env) =>
      writeEnv(root, {
        groups: [
          {
            vars: ["CONTENTFUL_ENVIRONMENT", "FRONTEND_URL"].map((name) => ({
              name,
            })),
          },
        ],
        example: read(root, ".env.example"),
        env: { ...env, FRONTEND_URL: "https://shop.example" },
        ask: never,
      });
    await write({ CONTENTFUL_ENVIRONMENT: "staging" });
    const created = read(root, ".env");
    assert.equal(parseEnv(created).CONTENTFUL_ENVIRONMENT, "staging");
    assert.equal(parseEnv(created).FRONTEND_URL, "http://localhost:3000");
    await write({ CONTENTFUL_ENVIRONMENT: "other" });
    assert.equal(read(root, ".env"), created);
  }),
);

test(
  "stopped at a prompt, setup leaves every file as it was and exits 130",
  withAcme({ env: "FRONTEND_URL=\n" }, async (root) => {
    const before = snapshot(root);
    const { exitCode, output } = await runSetup(root, {
      ask: async () => undefined,
    });
    assert.equal(exitCode, 130);
    assert.match(output, /^\.env: skipped \(stopped at a prompt\)$/m);
    assert.deepEqual(changed(before, snapshot(root)), []);
  }),
);

/** Answers every question with `answers`; `save` runs once, while the first question waits. */
const meanwhile = (answers, save) => async (question) => {
  save?.();
  save = undefined;
  return answers[question.split(" ")[0]] ?? "";
};

test(
  "what is saved in .env while setup asks stays, a typed value for the same name included, which the output says",
  withAcme({ env: "ACME_SPACE=\nACME_TOKEN=\n" }, async (root) => {
    const saved =
      "# SENTINEL note\nACME_SPACE=SENTINEL-saved\nACME_TOKEN='SENTINEL $#'\n";
    const { output } = await runSetup(root, {
      ask: meanwhile(
        { ACME_SPACE: "SENTINEL-typed", ACME_URL: "https://acme.example" },
        () => writeFileSync(join(root, ".env"), saved),
      ),
    });
    const env = read(root, ".env");
    assert.ok(env.startsWith(saved), env);
    assert.equal(parseEnv(env).ACME_URL, "https://acme.example");
    assert.ok(KEYS.every((name) => parseEnv(env)[name]));
    assert.match(
      output,
      /entered: ACME_URL; not set: ACME_SPACE was set in \.env meanwhile/,
    );
    assert.doesNotMatch(output, /SENTINEL/);
  }),
);

test(
  "a .env created while setup asks is completed like one that was there, for its owner only",
  withAcme({}, async (root) => {
    const saved = "ACME_TOKEN=saved\nFRONTEND_URL=http://localhost:3001\n";
    const { output } = await runSetup(root, {
      ask: meanwhile({ ACME_SPACE: "shop" }, () =>
        writeFileSync(join(root, ".env"), saved, { mode: 0o644 }),
      ),
    });
    assert.ok(read(root, ".env").startsWith(saved));
    assert.equal(parseEnv(read(root, ".env")).ACME_SPACE, "shop");
    assert.equal(mode(root), 0o600);
    assert.match(
      output,
      /^\.env: done \(generated: .*; entered: ACME_SPACE\)$/m,
    );
  }),
);

test(
  "a .env deleted while setup asks is created again with what was typed, also over a template default, and the output says so",
  withAcme({ env: "ACME_SPACE=\n" }, async (root) => {
    const example = setValue(read(root, ".env.example"), "ACME_SPACE", "main");
    writeFileSync(join(root, ".env.example"), example);
    const { output } = await runSetup(root, {
      ask: meanwhile({ ACME_SPACE: "shop" }, () => rmSync(join(root, ".env"))),
    });
    assert.equal(parseEnv(read(root, ".env")).ACME_SPACE, "shop");
    assert.match(output, /^\.env: done \(created again .*deleted meanwhile; /m);
  }),
);

test(
  "a script added to package.json while setup asks survives the wiring",
  withAcme({}, async (root) => {
    const { result } = await runSetup(root, {
      ask: meanwhile({}, () => {
        const pkg = JSON.parse(read(root, "package.json"));
        pkg.scripts.mine = "true";
        writeFileSync(join(root, "package.json"), JSON.stringify(pkg));
      }),
    });
    assert.ok(result.written.includes("package.json"));
    const { scripts, workspaces } = JSON.parse(read(root, "package.json"));
    assert.equal(scripts.mine, "true");
    assert.ok(workspaces.includes("integrations/acme/cms"));
  }),
);

test(
  "a .env that cannot be written is a failed step, not a crash",
  { skip: process.getuid?.() === 0 && "root writes everywhere" },
  withShop(COMMITTED, {}, async (root) => {
    chmodSync(root, 0o500);
    try {
      const { status, detail } = await writeEnv(root, {
        groups: [],
        example: "",
        env: {},
        ask: never,
        log: () => {},
      });
      assert.equal(status, "failed");
      assert.match(detail, /EACCES/);
    } finally {
      chmodSync(root, 0o700);
    }
  }),
);

test(
  "when others can still read .env after its mode is set, no secret is written and the step fails",
  withShop(COMMITTED, { env: "FRONTEND_URL=\n" }, async (root) => {
    chmodSync(join(root, ".env"), 0o644);
    // a Windows drive under WSL: chmod succeeds and changes nothing
    const chmod = mock.method(fs, "chmodSync", () => {});
    syncBuiltinESMExports();
    try {
      const { output, exitCode } = await runSetup(root, { ask: never });
      assert.match(output, /^\.env: failed \(others can read the file/m);
      assert.equal(exitCode, 1);
    } finally {
      chmod.mock.restore();
      syncBuiltinESMExports();
    }
    assert.equal(read(root, ".env"), "FRONTEND_URL=\n");
  }),
);

test(
  "an invalid value in .env is named at a terminal although the shell holds a valid one; without a terminal the environment's counts",
  withAcme({ env: FILLED("\n", { url: "not-a-url" }) }, async (root) => {
    const env = { ACME_URL: "https://acme.example" };
    const { output } = await runSetup(root, { env });
    assert.match(output, /^Invalid:\n {2}ACME_URL must be an absolute/m);
    assert.doesNotMatch(cli(root, "setup.mjs", [], env).stdout, /^Invalid:/m);
  }),
);

// --- a config that needs a variable before it holds ---

/** What a team clones: commercetools in the committed config, its stores left to .env, and no .env yet. */
const TEAM_SHOP =
  "  demo: false,\n  commerce: 'commercetools',\n  auth: 'commercetools',";
const STORES = "COMMERCETOOLS_STORE_KEYS";
const STORE_KEYS = "en-US:us-store,de-DE:eu-store";
const NO_STORES = /commerce "commercetools" needs the option "storeKeys"/;
// A shop may have deleted the integration
const teamTest = existsSync(join(REPO, "integrations/commercetools/commerce"))
  ? test
  : test.skip;

teamTest(
  "a fresh clone that lacks only its store keys is asked for them as required, then set up",
  withShop(TEAM_SHOP, {}, async (root) => {
    const { result, asked, output } = await runSetup(root, {
      answers: { [STORES]: STORE_KEYS },
    });
    assert.ok(result.ok, output);
    assert.ok(asked.some(([name]) => name === STORES));
    const env = parseEnv(read(root, ".env"));
    assert.equal(env[STORES], STORE_KEYS);
    assert.equal(env.FRONTEND_URL, "http://localhost:3000");
    assert.ok(KEYS.every((name) => env[name]));
    assert.match(output, /^Shop config: done$/m);
    assert.match(read(root, "package.json"), /integrations\/commercetools/);
    assert.match(read(root, NOTES_FILE), /^### COMMERCETOOLS_STORE_KEYS$/m);
  }),
);

teamTest(
  "store keys left empty at the prompt: refused, and what is changed is .env alone, which the message says",
  withShop(TEAM_SHOP, {}, async (root) => {
    const before = snapshot(root);
    const { output, exitCode } = await runSetup(root);
    assert.equal(exitCode, 1);
    assert.match(output, /^Shop config: failed$/m);
    assert.match(output, NO_STORES);
    assert.match(
      output,
      /^Setup stopped, nothing outside \.env was changed:$/m,
    );
    assert.deepEqual(changed(before, snapshot(root)), [".env"]);
  }),
);

teamTest(
  "a second fault in the config: refused before anything is asked or written",
  withShop(TEAM_SHOP + "\n  cms: 'nope',", {}, async (root) => {
    const before = snapshot(root);
    const { output } = await runSetup(root, { ask: never });
    assert.match(output, /No cms integration "nope"/);
    assert.match(output, /^Setup stopped, nothing was changed:$/m);
    const { status, stderr } = cli(root, "setup.mjs", [], { [STORES]: "" });
    assert.equal(status, 1, "without a terminal");
    assert.match(stderr, /No cms integration "nope"/);
    assert.deepEqual(changed(before, snapshot(root)), []);
  }),
);

teamTest(
  "without a terminal, missing store keys are listed as required with the rest, and setup finishes without a .env",
  withShop(TEAM_SHOP, {}, (root) => {
    const { status, stdout } = cli(root, "setup.mjs", [], { [STORES]: "" });
    assert.equal(status, 0);
    assert.match(stdout, /^Shop config: done$/m);
    assert.match(stdout, /^Wiring: done \(package\.json/m);
    for (const name of [STORES, "COMMERCETOOLS_CLIENT_SECRET", ...KEYS]) {
      assert.match(stdout, new RegExp(`^ {2}${name}$`, "m"));
    }
    assert.match(read(root, NOTES_FILE), /^### COMMERCETOOLS_STORE_KEYS$/m);
    assert.equal(existsSync(join(root, ".env")), false);
  }),
);

teamTest(
  "from npm run use, missing store keys are refused and nothing is written",
  withShop(TEAM_SHOP, {}, (root) => {
    const before = snapshot(root);
    const run = cli(root, "setup.mjs", ["--no-env"], { [STORES]: "" });
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "Shop config: failed\n");
    assert.match(run.stderr, NO_STORES);
    assert.deepEqual(changed(before, snapshot(root)), []);
  }),
);

test("a required option's variable is required unless the shop config gives the option, also when it is the integration's only one", () => {
  const descriptor = {
    ...{ category: "cms", name: "Acme", env: [], optionalEnv: ["ACME_KEYS"] },
    options: { keys: { required: true, env: "ACME_KEYS" } },
  };
  const optional = (options) =>
    envGroups([{ id: "acme", descriptor }], [], { options })
      .slice(1)
      .map(({ vars }) => vars[0].optional);
  assert.deepEqual(optional({}), [false]);
  assert.deepEqual(optional({ cms: { acme: { keys: "x" } } }), []);
});

// --- without a terminal ---

test("prompts need a terminal on both sides and no CI", () => {
  const [tty, pipe] = [{ isTTY: true }, {}];
  assert.equal(canAsk(tty, tty, {}), true);
  assert.equal(canAsk(pipe, tty, {}), false);
  assert.equal(canAsk(tty, pipe, {}), false);
  assert.equal(canAsk(tty, tty, { CI: "true" }), false);
});

/** The command itself, as npm runs it: its standard input and output are no terminal. */
const cli = (root, script, args = [], env = {}) =>
  spawnSync(process.execPath, [join(REPO, "scripts", script), ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      SHOPIN_ROOT: root,
      SHOPIN_SETUP_NO_INSTALL: "1",
      ...env,
    },
  });

test(
  "without a terminal a missing .env stays missing, the rest finishes and the empty variables are listed; one the environment sets is not",
  withAcme({}, (root) => {
    const { status, stdout } = cli(root, "setup.mjs", [], { ACME_SPACE: "x" });
    assert.equal(status, 0);
    assert.equal(existsSync(join(root, ".env")), false);
    assert.match(stdout, /^\.env: skipped \(no terminal, or CI is set/m);
    assert.match(stdout, /^Wiring: done/m);
    assert.match(stdout, /^ {2}ACME_TOKEN$/m);
    assert.match(stdout, /^ {2}JWT_SIGNING_KEY$/m);
    assert.doesNotMatch(stdout, /^ {2}ACME_SPACE$/m);
  }),
);

test(
  "without a terminal an existing .env keeps its bytes and mode; npm run use has no .env step at all",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  cms: 'mock',",
    { env: "FRONTEND_URL=\n" },
    (root) => {
      chmodSync(join(root, ".env"), 0o644);
      assert.equal(cli(root, "setup.mjs").status, 0);
      assert.equal(read(root, ".env"), "FRONTEND_URL=\n");
      assert.equal(mode(root), 0o644);
      const { status, stdout } = cli(root, "use.mjs", ["cms", "none"]);
      assert.equal(status, 0);
      assert.match(stdout, /^Wiring: done/m);
      assert.doesNotMatch(stdout, /^\.env:/m);
      assert.equal(read(root, ".env"), "FRONTEND_URL=\n");
    },
  ),
);

// --- the prompt ---

/** What the screen shows while `typed` is entered at a prompt, and the answer. */
async function typedAt(hidden, typed) {
  const input = new PassThrough();
  let shown = "";
  const screen = new Writable({
    write(chunk, _encoding, done) {
      shown += chunk;
      done();
    },
  });
  const answer = terminalAsk(input, screen)("ACME_TOKEN: ", hidden);
  input.write(typed);
  return { answer: await answer, shown };
}

test("a hidden prompt shows its question and nothing typed; a plain one echoes", async () => {
  const hidden = await typedAt(true, "SENTINEL\r");
  assert.equal(hidden.answer, "SENTINEL");
  assert.equal(hidden.shown, "ACME_TOKEN: \n");
  const plain = await typedAt(false, "shop\r");
  assert.equal(plain.answer, "shop");
  assert.match(plain.shown, /shop/);
});

for (const [key, typed] of [
  ["Ctrl-C", "\u0003"],
  ["Ctrl-D", "\u0004"],
]) {
  test(`${key} at a prompt stops it`, async () => {
    assert.equal((await typedAt(true, typed)).answer, undefined);
  });
}

// --- the texts ---

test(
  "an empty variable's account and text are the same in the output, above it in .env and in the notes file",
  withAcme({}, async (root) => {
    const { output } = await runSetup(root);
    const last = output.slice(output.indexOf("Still empty"));
    for (const place of [
      last,
      read(root, ".env").replace(/^#/gm, ""),
      read(root, NOTES_FILE),
    ]) {
      for (const text of [
        "Account: https://acme.example/sign-up",
        "The space's id.",
        "The token, with the read scope.",
        "Something extra.",
      ]) {
        assert.ok(flat(place).includes(text), `${text} in:\n${place}`);
      }
    }
    assert.match(last, /^ {2}ACME_EXTRA \(optional\)$/m);
  }),
);

/** The groups of a shop on every integration in the repository. */
const repoGroups = async () => {
  const { available } = await findIntegrations(REPO, await loadConfig(REPO));
  const blocks = envBlocks(read(REPO, ".env.example"));
  return envGroups(available, blocks, { options: {} });
};

test("every integration that needs an account has a sign-up link, and each of its variables a text of its own, in .env.example", async () => {
  const [, ...vendors] = await repoGroups();
  for (const { name, account, vars } of vendors) {
    assert.match(account ?? "", /^Account: [\s\S]*https:\/\//, name);
    const texts = vars.map((v) => v.text);
    assert.ok(!texts.includes("No description in .env.example."), name);
    assert.equal(new Set(texts).size, vars.length, name);
  }
});

test("the commercetools scopes in .env.example are the ones its README lists for every shop", async (t) => {
  const file = "integrations/commercetools/commerce/README.md";
  if (!existsSync(join(REPO, file))) {
    return t.skip("no commercetools in this shop");
  }
  const table = /Every commercetools shop:\n\n([\s\S]*?)\n\n/.exec(
    read(REPO, file),
  )[1];
  const scopes = (text) =>
    [...new Set(text.match(/\b(?:view|manage|create)_[a-z_]+/g))].sort();
  const { text } = (await repoGroups())
    .flatMap(({ vars }) => vars)
    .find(({ name }) => name === "COMMERCETOOLS_CLIENT_ID");
  assert.deepEqual(
    scopes(text),
    // the first column names the scopes
    scopes(table.replace(/^(\|[^|]*\|).*$/gm, "$1")),
  );
});

test("each URL's text in .env.example names its local value, for a .env that has it empty", async () => {
  const values = parseEnv(read(REPO, ".env.example"));
  const [{ vars }] = await repoGroups();
  for (const { name, text } of vars.filter((v) => v.name.endsWith("_URL"))) {
    assert.ok(text.includes(`Local: ${values[name]}`), `${name}: ${text}`);
  }
});
