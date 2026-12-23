// .env.example states each variable's default as the code has it (`Default: <value>.`) and marks what the app needs to
// start (`Required.`). Defaults come from ENV_DEFAULTS and the integrations' descriptors, so this file lists neither.
import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ENV_DEFAULTS } from "@config/constants";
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
});

test(".env.example states every declared default, and no other", () => {
  const declared = new Map([
    ...Object.entries(ENV_DEFAULTS),
    ...available
      .flatMap(({ descriptor }) => Object.values(descriptor.options ?? {}))
      .filter((o) => o.env && o.default !== undefined)
      .map((o) => [o.env, String(o.default)]),
  ]);
  const names = new Set([...declared.keys(), ...NOTES.keys()]);
  // Its default stands in the mock psp's own code: that package does not depend on @config/constants.
  names.delete("FRONTEND_URL");
  for (const name of names) {
    assert.deepEqual(
      statedDefaults(NOTES.get(name) ?? ""),
      declared.has(name) ? [declared.get(name)] : [],
      `${name}: .env.example (first) and the declared default (second) differ; write "Default: <value>." above it as declared`,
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
