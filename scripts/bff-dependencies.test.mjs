// The BFF depends only on what it uses: a vendor SDK left behind would be installed by every shop, whatever its
// integrations (they bring their own SDKs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BFF = join(dirname(fileURLToPath(import.meta.url)), "..", "apps", "bff");

// Loaded at run time by another package, never imported by name
const RUNTIME_ONLY = new Set([
  "@nestjs/platform-express", // Nest's default HTTP adapter
  "reflect-metadata", // Nest's decorators
  "pino-http", // nestjs-pino
  "pino-pretty", // the logger's transport in development
]);

function sources(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : [path];
  });
}

test("every BFF dependency is used by the BFF", () => {
  const { dependencies } = JSON.parse(
    readFileSync(join(BFF, "package.json"), "utf8"),
  );
  const code = ["src", "test"]
    .flatMap((dir) => sources(join(BFF, dir)))
    .map((path) => readFileSync(path, "utf8"))
    .join("\n");
  const unused = Object.keys(dependencies).filter(
    (name) =>
      !RUNTIME_ONLY.has(name) &&
      !["'", '"'].some(
        (q) =>
          code.includes(`${q}${name}${q}`) || code.includes(`${q}${name}/`),
      ),
  );
  assert.deepEqual(unused, []);
});
