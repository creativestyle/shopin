// .env.example states each variable's default as the code has it (`Default: <value>.`) and marks what the app needs to
// start (`Required.`). The code is read for both, so this file lists neither.
import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { findIntegrations, loadConfig } from "./setup.mjs";
import { REPO } from "./test-shop.mjs";

/** Each variable of an env template (a commented-out one too) with the comment above it; names in a row share one. */
function envNotes(text) {
  const notes = new Map();
  let note = "";
  let afterName = false;
  for (const line of text.split(/\r?\n/)) {
    const [, name] = /^(?:# )?([A-Z][A-Z0-9_]*)=/.exec(line) ?? [];
    if (name) {
      notes.set(name, note);
    } else {
      note = line.startsWith("#") && !afterName ? `${note} ${line}` : line;
    }
    afterName = !!name;
  }
  return notes;
}

const statedDefaults = (note) =>
  [...note.matchAll(/\bDefault: (\S+?)\.(?=\s|$)/g)].map(([, value]) => value);

/** The defaults `source` gives the variable: `NAME … ?? 'x'`, `NAME … || 'x'`, and false for `NAME … === 'true'`. */
const codeDefaults = (source, name) => [
  ...[
    ...source.matchAll(
      new RegExp(
        `\\b${name}\\b[^;\\n]*?(?:\\?\\?|\\|\\|)\\s*(['"\`]?)([\\w.:/-]+)\\1`,
        "g",
      ),
    ),
  ]
    .filter(([, quote, value]) => quote || /^\d+$/.test(value))
    .map(([, , value]) => value),
  ...(new RegExp(`\\b${name}\\b[^;\\n]*?[!=]==\\s*['"]true['"]`).test(source)
    ? ["false"]
    : []),
];

const sources = (pattern) =>
  globSync(pattern, {
    cwd: REPO,
    exclude: (path) =>
      /(^|\/)(node_modules|dist|\.next|__tests__|test)$/.test(path),
  })
    .filter((path) => !/\.(test|spec)\.\w+$/.test(path))
    .map((path) => readFileSync(join(REPO, path), "utf8"))
    .join("\n");

const NOTES = envNotes(readFileSync(join(REPO, ".env.example"), "utf8"));
const { available } = await findIntegrations(REPO, await loadConfig(REPO));

test("the check reads a comment and a default in each spelling, and nothing else", () => {
  const notes = envNotes(
    "# Host. Default: a.example.\nA=\nB=\n# Own note\n# C=1\n\nD=\n",
  );
  assert.deepEqual(
    [...notes].map(([name, note]) => [name, statedDefaults(note)]),
    [
      ["A", ["a.example"]],
      ["B", ["a.example"]],
      ["C", []],
      ["D", []],
    ],
  );
  for (const [source, found] of [
    ["env.LEVEL?.trim() || '3600'", ["3600"]],
    ['get("LEVEL") ?? "info"', ["info"]],
    ["env.LEVEL ?? 4000", ["4000"]],
    ["env.LEVEL !== 'true'", ["false"]],
    ["env.LEVEL ?? ''", []],
    ["env.LEVEL || fallback", []],
    ["env.LEVELS || 'info'", []],
  ]) {
    assert.deepEqual(codeDefaults(source, "LEVEL"), found, source);
  }
});

test(".env.example states the code's default of every variable, and no other", () => {
  const code =
    sources("{apps,core}/**/*.{ts,tsx,js,mjs}") +
    sources("integrations/*/*/src/**/*.ts");
  const options = available.flatMap(({ descriptor }) =>
    Object.values(descriptor.options ?? {}),
  );
  for (const [name, note] of NOTES) {
    const inCode = new Set([
      ...options
        .filter((o) => o.env === name && o.default !== undefined)
        .map((o) => String(o.default)),
      ...codeDefaults(code, name),
    ]);
    assert.deepEqual(
      statedDefaults(note),
      [...inCode],
      `${name}: .env.example (first) and the code (second) differ; write "Default: <value>." above it as the code has it`,
    );
  }
});

test('.env.example marks what the BFF does not start without as "Required."', () => {
  const read = [
    ...sources("apps/bff/src/**/*.ts").matchAll(
      /getOrThrow(?:<\w+>)?\(\s*'(\w+)'/g,
    ),
  ].map(([, name]) => name);
  const needed = [
    ...read,
    ...available.flatMap(({ descriptor }) => [
      ...descriptor.env,
      ...Object.values(descriptor.options ?? {})
        .filter((o) => o.required && o.env)
        .map((o) => o.env),
    ]),
  ];
  assert.ok(read.length, "the BFF reads variables it needs");
  for (const name of new Set(needed)) {
    assert.match(NOTES.get(name) ?? "", /\bRequired\./, name);
  }
});
