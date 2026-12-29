// No file of the hosting config holds a secret value: secrets are sensitive project variables (README, Variables).
// Run: node --test infra/upsun/*.test.mjs
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "../..");
// A secret's name; commercetools project and store keys are no secrets
const name =
  /(?:SECRET|TOKEN|(?<!COMMERCETOOLS_(?:PROJECT|STORE)_)KEY|PASSWORD|OTLP_(?:TRACES_)?HEADERS)/
    .source;
// A long literal value, also in a header list (`x-team=shop, authorization=Basic <key>`): whole `name=value,` pairs
// first, then any scheme word; `$VAR` references are not values
const value =
  /["']?(?:[\w.-]+=[^,\n]*,\s*)*(?:[\w.-]+=(?:[\w-]+(?:\s|%20)+)?)?(?![$<])[A-Za-z0-9+/_-]{20,}/
    .source;
const patterns = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  [
    "vendor key",
    /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}|\bghp_[0-9A-Za-z]{36}\b|\bAKIA[0-9A-Z]{16}\b/,
  ],
  // In YAML (also a block scalar), .env or a shell line (also with --value, before or after the name)
  [
    "secret value",
    new RegExp(
      `${name}\\w*["']?(?:\\s*[:=]\\s*(?:[|>][-+]?\\s+)?|[^\\n]*\\s--value[ =]\\s*)${value}|--value[ =]\\s*${value}[^\\n;&|]*${name}`,
      "i",
    ),
  ],
];

function findSecrets(text) {
  // A shell command wrapped with `\` is one line
  const joined = text.replace(/\\\r?\n\s*/g, " ");
  return patterns
    .filter(([, pattern]) => pattern.test(joined))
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
    `upsun variable:create --value ${value} --name env:JWT_SIGNING_KEY`,
    `upsun variable:create --name env:JWT_SIGNING_KEY \\\n  --value ${value}`,
    `upsun variable:create --value ${value} \\\n  --name env:JWT_SIGNING_KEY`,
    `upsun variable:create --name env:JWT_SIGNING_KEY --value \\\n  ${value}`,
    `OTEL_EXPORTER_OTLP_HEADERS: authorization=Basic ${value}`,
    `OTEL_EXPORTER_OTLP_HEADERS="x-team=shop,authorization=Bearer%20${value}"`,
    `OTEL_EXPORTER_OTLP_HEADERS: x-team=shop, authorization=Basic ${value}`,
    `OTEL_EXPORTER_OTLP_HEADERS=x-team=my%20shop,authorization=Basic%20${value}`,
    `OTEL_EXPORTER_OTLP_HEADERS=authorization=Api-Token%20${value}`,
    `OTEL_EXPORTER_OTLP_HEADERS: authorization=Token ${value}`,
    `COMMERCETOOLS_PROJECT_KEY: my-shop-production-eu\nJWT_SIGNING_KEY: ${value}`,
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
    "COMMERCETOOLS_PROJECT_KEY: my-shop-production-eu",
    "upsun variable:create --name env:COMMERCETOOLS_STORE_KEYS --value my-shop-store-germany",
    "upsun variable:create --value my-shop-store-germany --name env:COMMERCETOOLS_STORE_KEYS",
    "OTEL_EXPORTER_OTLP_HEADERS: authorization=Bearer $COLLECTOR_KEY",
    "NEXT_BFF_INTERNAL_URL: http://bff.internal/bff",
  ]) {
    assert.deepEqual(findSecrets(text), [], text);
  }
});
