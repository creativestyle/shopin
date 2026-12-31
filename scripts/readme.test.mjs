import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(REPO, path), "utf8");
const README = read("README.md");

// Paths the README names that a command writes and git ignores, so a clone lacks them.
const WRITTEN_AND_IGNORED = [
  "integrations/commercetools/commerce/.recordings/contract.json",
];

// GitHub's heading anchor: lower case, punctuation dropped, spaces to hyphens.
// Not covered: the -1, -2 GitHub adds to repeated headings, and a heading with a link (its anchor is the text alone).
const slug = (heading) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .replace(/ /g, "-");

test("every relative link in the README points to a file, and every #anchor of a .md file to a heading in it", () => {
  for (const [, target] of README.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^[a-z]+:/.test(target)) continue;
    // A shop may delete demo/
    if (target.startsWith("demo/") && !existsSync(join(REPO, "demo"))) continue;
    const [path, anchor] = target.split("#");
    const file = path || "README.md";
    assert.ok(existsSync(join(REPO, file)), `${target}: no such file`);
    if (!anchor || !file.endsWith(".md")) continue;
    const headings = [...read(file).matchAll(/^#+ (.+)$/gm)].map(([, h]) =>
      slug(h),
    );
    assert.ok(headings.includes(anchor), `${target}: no such heading`);
  }
});

test("every backticked repository path in the README exists", () => {
  const folders = readdirSync(REPO, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !/^\.|^node_modules$/.test(e.name))
    .map((e) => e.name);
  const locale = Object.keys(JSON.parse(read("config/locales.json")))[0];
  const paths = [...README.matchAll(/`([^`\n]+)`/g)]
    .flatMap(([, span]) => span.split(/\s+/))
    .filter(
      (token) => folders.includes(token.split("/")[0]) && token.includes("/"),
    );
  for (const path of WRITTEN_AND_IGNORED)
    assert.ok(paths.includes(path), `${path}: no longer in the README`);
  for (const path of paths.filter((p) => !WRITTEN_AND_IGNORED.includes(p))) {
    const file = path.replaceAll("{locale}", locale);
    // A placeholder: integrations/<vendor>, integrations/*, apps/{bff,storybook}
    if (/[<*{]/.test(file)) continue;
    assert.ok(existsSync(join(REPO, file)), `${path}: no such file`);
  }
});

test("an audit command the README quotes is the check-dependencies script", () => {
  const script = JSON.parse(read("package.json")).scripts["check-dependencies"];
  for (const [, quoted] of README.matchAll(/`(npm audit[^`]*)`/g))
    assert.equal(quoted, script);
});

test("every variable the README names in code is in .env.example", () => {
  const listed = new Set(
    [...read(".env.example").matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm)].map(
      ([, name]) => name,
    ),
  );
  // In no .env: Node's own, and a constant of the Algolia sync
  listed.add("NODE_ENV").add("CURRENCY_MAP");
  for (const [, name] of README.matchAll(/`([A-Z][A-Z0-9]*_[A-Z0-9_]+)`/g)) {
    assert.ok(listed.has(name), `${name} is not in .env.example`);
  }
});

test("the README names every integration package on disk, and no other", () => {
  const row = README.match(/^\| \*\*integrations\/\*\* .*$/m)[0];
  const named = [...row.matchAll(/([\w-]+) \(([^)]*)\)/g)].flatMap(
    ([, vendor, folders]) => folders.split(", ").map((f) => `${vendor}/${f}`),
  );
  const onDisk = readdirSync(join(REPO, "integrations"), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .flatMap(({ name: vendor }) =>
      readdirSync(join(REPO, "integrations", vendor))
        .filter((f) =>
          existsSync(join(REPO, "integrations", vendor, f, "package.json")),
        )
        .map((f) => `${vendor}/${f}`),
    );
  assert.deepEqual(named.sort(), onDisk.sort());
});
