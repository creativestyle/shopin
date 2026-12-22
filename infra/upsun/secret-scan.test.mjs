// No file of the hosting config holds a secret value: secrets are sensitive project variables (README, Variables).
// Run: node --test infra/upsun/*.test.mjs
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "../..");
const patterns = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  [
    "vendor key",
    /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}|\bghp_[0-9A-Za-z]{36}\b|\bAKIA[0-9A-Z]{16}\b/,
  ],
  // A long literal value given to a secret's name, in YAML (also a block scalar), .env or a shell line (also with
  // --value); `$VAR` references are not values
  [
    "secret value",
    /(?:SECRET|TOKEN|KEY|PASSWORD)\w*["']?(?:\s*[:=]\s*(?:[|>][-+]?\s+)?|[^\n]*\s--value[ =]\s*)["']?(?![$<])[A-Za-z0-9+/_\-=]{20,}/i,
  ],
];

function findSecrets(text) {
  return patterns
    .filter(([, pattern]) => pattern.test(text))
    .map(([name]) => name);
}

function deploymentFiles() {
  const dirs = ["infra/upsun", ".upsun"]
    .map((dir) => join(root, dir))
    .filter(existsSync);
  return dirs.flatMap((dir) =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name)),
  );
}

test("no deployment file holds a secret value", () => {
  const files = deploymentFiles();
  assert.ok(files.some((file) => file.endsWith("config.yaml")));
  for (const file of files) {
    if (file === import.meta.filename) continue;
    assert.deepEqual(findSecrets(readFileSync(file, "utf8")), [], file);
  }
});

test("finds a planted secret of each kind", () => {
  const value = "q8VtZ2mXr7Lk3PwN9sYd4Hf6Jc1Gb5Ta";
  assert.deepEqual(findSecrets("-----BEGIN RSA PRIVATE KEY-----"), [
    "private key",
  ]);
  assert.deepEqual(findSecrets("ghp_" + "a".repeat(36)), ["vendor key"]);
  assert.deepEqual(findSecrets("AKIA" + "ABCDEFGHIJKLMNOP"), ["vendor key"]);
  assert.deepEqual(findSecrets(`        JWT_SIGNING_KEY: ${value}`), [
    "secret value",
  ]);
  assert.deepEqual(findSecrets(`BFF_INTERNAL_SECRET="${value}"`), [
    "secret value",
  ]);
  for (const text of [
    `contentful_access_token = '${value}'`,
    `        JWT_SIGNING_KEY: >-\n          ${value}`,
    `upsun variable:create --name env:JWT_SIGNING_KEY --value ${value}`,
  ]) {
    assert.deepEqual(findSecrets(text), ["secret value"], text);
  }
});

test("lets through names, references and short values", () => {
  for (const text of [
    "| `JWT_SIGNING_KEY` | bff | runtime | yes |",
    "upsun variable:create --level project --name env:ALGOLIA_WRITE_API_KEY --sensitive true",
    "BFF_INTERNAL_SECRET: $BFF_INTERNAL_SECRET",
    "NEXT_DRAFT_MODE_SECRET=<typed at the prompt>",
    "ALGOLIA_INDEX_NAME: products",
    "SECRET_KEY: short-value-1234",
    "NEXT_BFF_INTERNAL_URL: http://bff.internal/bff",
  ]) {
    assert.deepEqual(findSecrets(text), [], text);
  }
});
