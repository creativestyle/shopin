// The legs of the integrations workflow: every `npm run use` key, and every integration package removed in turn.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveShop } from "@core/integration-kit/core";
import { CONFIG_FILE, findIntegrations, loadConfig } from "./setup.mjs";
import { apply, legs } from "./ci-matrix.mjs";
import { COMMITTED, withShop } from "./test-shop.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
/** No variable set: a leg's shop config holds on its own, a required option given in it (the workflow sets none) */
const NO_ENV = new Set();
const { available } = await findIntegrations(REPO);
const all = await legs(REPO);
const names = all.map((leg) => leg.name);

test("one use leg per integration the committed config does not use, its pairing switched with it", () => {
  const uses = all.filter((leg) => leg.use);
  assert.ok(uses.length > 0);
  assert.ok(names.includes("use commerce commercetools auth commercetools"));
  for (const a of available.filter((a) => a.id !== "mock")) {
    assert.ok(
      uses.some((leg) =>
        leg.use.join(" ").includes(`${a.descriptor.category} ${a.id}`),
      ),
      `${a.path} has a use leg`,
    );
  }
});

test("every part and every whole vendor is removed, with and without the demo, on a config that holds without it", () => {
  const vendors = [...new Set(available.map((a) => a.id))];
  const units = [
    ...available.map((a) => [a.path]),
    // a whole vendor: its folder, with its core and tooling
    ...vendors.map((id) => [`integrations/${id}`]),
  ];
  const removals = all.filter((leg) => leg.remove);
  assert.equal(removals.length, units.length * 2);
  for (const paths of units) {
    for (const demo of [false, true]) {
      const leg = removals.find(
        (l) => l.demo === demo && l.remove.join() === paths.join(),
      );
      assert.ok(leg, `${paths.join(", ")} removed${demo ? " (demo)" : ""}`);
      const left = available.filter(
        (a) => !paths.some((path) => `${a.path}/`.startsWith(`${path}/`)),
      );
      assert.equal(
        resolveShop({ demo: false, ...leg.config }, left, NO_ENV).ok,
        true,
        leg.name,
      );
    }
  }
});

test("removing the whole commercetools vendor on the mock checks that npm ls lists none of it", () => {
  const leg = all.find(
    (l) => l.name === "remove integrations/commercetools" && !l.demo,
  );
  assert.equal(leg.config.commerce, "mock");
  assert.ok(
    new RegExp(leg.absent).test("├── @commercetools/platform-sdk@8.1.0"),
  );
  assert.ok(
    new RegExp(leg.absent).test("├── @integrations/commercetools-core@0.0.0"),
  );
  assert.ok(!new RegExp(leg.absent).test("├── @integrations/mock-core@0.0.0"));
});

test("removing the whole mock vendor does not count the demo's packages named after it", () => {
  const leg = all.find((l) => l.name === "remove integrations/mock" && !l.demo);
  const absent = new RegExp(leg.absent);
  assert.ok(absent.test("├── @integrations/mock-core@0.0.0"));
  assert.ok(!absent.test("├── @demo/mock-tracking-tags@0.0.0"));
  assert.ok(!absent.test("├─┬ jest-mock@30.0.5"));
});

test(
  "applying a removal leg deletes its folder and writes a shop config that loads and resolves",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  cms: 'mock',\n  psp: 'mock',",
    {},
    async (root) => {
      const leg = (await legs(root)).find(
        (l) => l.name === "remove integrations/mock" && !l.demo,
      );
      await apply(root, leg.name);
      assert.equal(existsSync(join(root, "integrations/mock")), false);
      const config = await loadConfig(root);
      assert.deepEqual(config, { demo: false, ...leg.config });
      const { available } = await findIntegrations(root, config);
      assert.equal(resolveShop(config, available, NO_ENV).ok, true);
    },
  ),
);

test(
  "applying a use leg writes its switch, the demo options as stand-ins, and a config that resolves with no variable set",
  withShop(
    "  demo: false,\n  commerce: 'mock',\n  cms: 'mock',",
    {},
    async (root) => {
      await apply(root, "use commerce commercetools auth commercetools");
      const config = await loadConfig(root);
      assert.deepEqual(config, {
        demo: false,
        commerce: {
          use: "commercetools",
          options: { storeKeys: { "en-US": "us-store", "de-DE": "eu-store" } },
        },
        auth: "commercetools",
        cms: "mock",
      });
      const { available } = await findIntegrations(root, config);
      assert.equal(resolveShop(config, available, NO_ENV).ok, true);
    },
  ),
);

test("every use leg applies on the committed config and resolves with no variable set", async () => {
  const uses = all.filter((leg) => leg.use);
  assert.ok(uses.length > 0);
  for (const leg of uses) {
    await withShop(COMMITTED, {}, async (root) => {
      await apply(root, leg.name);
      const config = await loadConfig(root);
      const { available } = await findIntegrations(root, config);
      assert.equal(resolveShop(config, available, NO_ENV).ok, true, leg.name);
    })();
  }
});

test(
  "a choice with options counts as its integration: no use leg to it, and a removal that keeps the category keeps the choice",
  withShop(
    "  demo: false,\n  commerce: { use: 'commercetools', options: { storeKeys: { 'en-US': 'a', 'de-DE': 'b' } } },\n  auth: 'commercetools',",
    {},
    async (root) => {
      const shopLegs = await legs(root);
      assert.ok(
        shopLegs
          .filter((l) => l.use)
          .every((l) => !l.name.includes("commerce commercetools")),
        shopLegs.map((l) => l.name).join("\n"),
      );
      const leg = shopLegs.find(
        (l) => l.name === "remove integrations/mock" && !l.demo,
      );
      assert.deepEqual(leg.config.commerce, {
        use: "commercetools",
        options: { storeKeys: { "en-US": "a", "de-DE": "b" } },
      });
      assert.equal(leg.config.auth, "commercetools");
      // every use leg applies on the shop's config and keeps its own stores, not the demo's
      const file = join(root, CONFIG_FILE);
      const before = readFileSync(file, "utf8");
      const uses = shopLegs.filter((l) => l.use);
      assert.ok(uses.length > 0);
      for (const { name } of uses) {
        writeFileSync(file, before);
        await apply(root, name);
        assert.deepEqual(
          (await loadConfig(root)).commerce,
          leg.config.commerce,
          name,
        );
      }
    },
  ),
);
