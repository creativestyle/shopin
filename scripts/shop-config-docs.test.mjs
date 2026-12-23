// docs/shop-config.md lists every key of the shop config and every option of each integration, with the code's defaults.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CATEGORIES } from "@core/integration-kit";
import { REQUIRED_CATEGORIES, SETTINGS } from "@core/integration-kit/core";
import { ReturnsSettingsSchema } from "@core/contracts/order/return";
import { findIntegrations, loadConfig } from "./setup.mjs";
import { REPO } from "./test-shop.mjs";

const DOC = "docs/shop-config.md";
const code = (text) => `\`${text}\``;
const row = (...cells) => cells.join(" | ");
const fallback = ({ required, default: value }) =>
  required
    ? "required"
    : value === undefined
      ? "none"
      : code(JSON.stringify(value));

/** Each row's cells but the last: that one describes, for people only */
function documentedRows() {
  return readFileSync(join(REPO, DOC), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.startsWith("| `"))
    .map((line) =>
      row(
        ...line
          .split("|")
          .slice(1, -2)
          .map((cell) => cell.trim()),
      ),
    );
}

async function rowsOfTheCode() {
  const { available, errors } = await findIntegrations(
    REPO,
    await loadConfig(REPO),
  );
  assert.deepEqual(errors, []);
  return [
    ...Object.entries(SETTINGS).map(([key, setting]) =>
      row(code(key), fallback(setting)),
    ),
    ...Object.entries(ReturnsSettingsSchema.shape).map(([key, field]) =>
      row(
        code(`returns.${key}`),
        fallback({ required: !field.safeParse(undefined).success }),
      ),
    ),
    ...CATEGORIES.map((category) =>
      row(
        code(category),
        fallback({ required: REQUIRED_CATEGORIES.includes(category) }),
      ),
    ),
    ...available.flatMap(({ id, descriptor }) =>
      Object.entries(descriptor.options).map(([name, option]) =>
        row(
          code(`${id}/${descriptor.category}`),
          code(name),
          fallback(option),
          option.env ? code(option.env) : "none",
        ),
      ),
    ),
  ];
}

test(`${DOC} has one row per key and option, each with the code's default`, async () => {
  assert.deepEqual(
    documentedRows().sort(),
    (await rowsOfTheCode()).sort(),
    `${DOC} differs from the code (+ is the document, - the code): add a missing row, correct a default, delete the row of a key or an integration that is gone`,
  );
});
