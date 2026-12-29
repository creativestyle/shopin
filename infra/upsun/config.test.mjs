// What the Upsun config promises: HTTPS only with TLS 1.2 or newer, edge caching only for content-hashed files,
// no cached data across a deploy or a restart, a BFF that joins the router once it is ready, and a build from the
// project itself. Run: node --test infra/upsun/*.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

const here = import.meta.dirname;
const read = (path) => readFileSync(join(here, "../..", path), "utf8");
const { applications, routes } = parse(read("infra/upsun/config.yaml"));
const buildScript = readFileSync(join(here, "build.sh"), "utf8");
const nextCache =
  "apps/presentation/.next/standalone/apps/presentation/.next/cache";
const emptyCache = `find ${nextCache} -ignore_readdir_race -type f -delete`;

// Rules for the config here and, in a project that deploys, for the copy Upsun reads, whatever apps and domains it adds
for (const path of ["infra/upsun/config.yaml", ".upsun/config.yaml"]) {
  if (!existsSync(join(here, "../..", path))) continue;
  const config = parse(read(path));
  const all = Object.entries(config.routes);
  const https = all.filter(([url]) => url.startsWith("https://"));

  test(`${path}: HTTPS only, with TLS 1.2 or newer`, () => {
    assert.ok(https.length > 0);
    for (const [url, route] of https) {
      assert.match(route.tls?.min_version ?? "", /^TLSv1\.[23]$/, url);
    }
    for (const [url, route] of all.filter((entry) => !https.includes(entry))) {
      assert.equal(route.type, "redirect", url);
      assert.match(route.to, /^https:\/\//, url);
    }
  });

  test(`${path}: the edge caches only content-hashed static files`, () => {
    for (const [url, route] of https.filter(([, r]) => r.type !== "redirect")) {
      const isStatic = /^https:\/\/[^/]+\/_next\/static\/?$/.test(url);
      // Stated on every route, never left to the platform's default
      assert.equal(route.cache?.enabled, isStatic, url);
    }
  });

  test(`${path}: a deploy and every start empty the Next.js cache mount`, () => {
    const { mounts, hooks, web } = config.applications.storefront;
    assert.equal(mounts[nextCache]?.source, "storage");
    for (const command of [hooks.deploy, web.commands.pre_start]) {
      assert.ok(command?.includes(emptyCache), command);
    }
  });

  test(`${path}: the BFF joins the router only once /bff/ready answers`, async (t) => {
    const { post_start } = config.applications.bff.web.commands;
    assert.ok(post_start, "no post_start command");
    // Refused at first (nothing listens), then no such route, then not ready, then ready
    const answers = [404, 503, 200];
    const asked = [];
    const server = createServer((req, res) => {
      asked.push(req.url);
      res.writeHead(answers.shift() ?? 200).end();
    });
    await once(server.listen(0), "listening");
    const { port } = server.address();
    await new Promise((resolve) => server.close(resolve));

    const env = { ...process.env, PORT: String(port), NO_PROXY: "localhost" };
    // Its own process group, so a failed test also ends what the shell started
    const wait = spawn("sh", ["-c", post_start], { env, detached: true });
    t.after(() => {
      if (wait.exitCode === null) process.kill(-wait.pid);
      server.close();
    });
    const exited = once(wait, "exit");
    // curl reports the refused connection, then the server starts
    const first = await Promise.race([once(wait.stderr, "data"), exited]);
    assert.equal(wait.exitCode, null, `ended while refused: ${first}`);
    server.listen(port);

    assert.deepEqual(await exited, [0, null]);
    assert.deepEqual(asked, Array(3).fill("/bff/ready"));
  });
}

test("one domain: the storefront, the BFF under /bff, HTTP redirected, HSTS on one route", () => {
  assert.equal(routes["https://{default}/"]?.upstream, "storefront:http");
  assert.equal(routes["https://{default}/bff"]?.upstream, "bff:http");
  assert.equal(routes["http://{default}/"]?.to, "https://{default}/");
  // Upsun applies it to the whole domain and asks for it on a single route
  const hsts = Object.keys(routes).filter(
    (url) => routes[url].tls?.strict_transport_security?.enabled,
  );
  assert.deepEqual(hsts, ["https://{default}/"]);
});

test("the Next.js cache is the storefront's only mount, emptied on deploy and start", () => {
  const { mounts, hooks, web } = applications.storefront;
  assert.deepEqual(Object.keys(mounts), [nextCache]);
  assert.equal(hooks.deploy, emptyCache);
  assert.equal(web.commands.pre_start, emptyCache);
});

test("each app builds from the project with the build script, in production", () => {
  assert.deepEqual(Object.keys(applications).sort(), ["bff", "storefront"]);
  for (const [name, app] of Object.entries(applications)) {
    assert.equal(app.hooks.build, `bash infra/upsun/build.sh ${name}`, name);
    assert.equal(app.build.flavor, "none", name);
    assert.equal(app.variables.env.NODE_ENV, "production", name);
    assert.equal(app.source.root, "/", name);
  }
  // The BFF checks itself after each deploy, with the same check the README runs from outside
  const check =
    'node scripts/checks/bff-capabilities.mjs "http://localhost:$PORT/bff"';
  assert.equal(applications.bff.hooks.post_deploy, check);
  assert.match(buildScript, /^npm run setup\b.* --include=dev\b/m);
  // Nothing is copied over the apps' sources: only build output into the standalone server
  for (const [, target] of buildScript.matchAll(
    /^[ \t]*(?:cp|mv|rsync|ln)\b.*[ \t](\S+)$/gm,
  )) {
    assert.match(target, /^"\$standalone\//, target);
  }
  assert.doesNotMatch(buildScript, /npm run use|pkg set|sed -i|patch /);
});

test("CI builds each app with its Node.js version", () => {
  const { steps } = parse(read(".github/workflows/ci.yml")).jobs["upsun-build"];
  const setup = steps.find((step) => step.uses?.includes("/setup-node@"));
  assert.equal(setup.with["node-version-file"], ".nvmrc");
  for (const [name, app] of Object.entries(applications)) {
    assert.equal(app.type, `nodejs:${read(".nvmrc").trim()}`, name);
  }
});
