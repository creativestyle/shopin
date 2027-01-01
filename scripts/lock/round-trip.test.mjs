// npm run test:lock: needs the npm registry (a separate CI step after npm ci), so npm test stays offline.
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { loadConfig, setup } from "../setup.mjs";
import { COMMITTED, REPO, withShop, writeConfig } from "../test-shop.mjs";
import { use } from "../use.mjs";

test(
  "switching commerce and auth to commercetools and back leaves package-lock.json byte for byte, with npm's real resolution",
  { timeout: 180_000 },
  withShop(COMMITTED, {}, async (root) => {
    // every workspace's package.json, the lock and npm's settings: what npm resolves the lock from
    for (const path of ["package-lock.json", ".npmrc"]) {
      cpSync(join(REPO, path), join(root, path));
    }
    for (const dir of ["core", "config", "demo", "test"]) {
      for (const name of readdirSync(join(REPO, dir))) {
        const path = `${dir}/${name}/package.json`;
        if (existsSync(join(REPO, path))) {
          mkdirSync(join(root, dir, name), { recursive: true });
          cpSync(join(REPO, path), join(root, path));
        }
      }
    }
    const exec = (command, _args, cwd) => {
      if (command === "npm") {
        execFileSync(
          "npm",
          [
            ...["install", "--package-lock-only", "--ignore-scripts"],
            ...["--no-audit", "--no-fund"],
          ],
          { cwd, stdio: ["ignore", "ignore", "inherit"] },
        );
      }
    };
    const lock = readFileSync(join(root, "package-lock.json"), "utf8");
    const config = await loadConfig(root);
    const { commerce, auth } = config;
    const write = (changes) =>
      writeConfig(
        root,
        Object.entries({ ...config, ...changes, auth: "commercetools" })
          .map(
            ([key, value]) =>
              `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`,
          )
          .join("\n"),
      );
    // commercetools commerce needs its storeKeys, which use cannot give: written into the config, as by hand
    const storeKeys = { "en-US": "us-store", "de-DE": "eu-store" };
    write({ commerce: { use: "commercetools", options: { storeKeys } } });
    assert.equal((await setup(root, { exec })).ok, true);
    assert.match(
      readFileSync(join(root, "package-lock.json"), "utf8"),
      /"node_modules\/@commercetools\/platform-sdk"/,
    );
    // use refuses a switch that drops options: moved aside by hand first, as its error says
    write({ commerce: "commercetools" });
    assert.deepEqual(await use(root, ["commerce", commerce, "auth", auth]), {
      ok: true,
    });
    assert.equal((await setup(root, { exec })).ok, true);
    // not assert.equal: a diff of the whole lock would bury the message
    assert.ok(
      readFileSync(join(root, "package-lock.json"), "utf8") === lock,
      "package-lock.json differs after switching back",
    );
  }),
);
