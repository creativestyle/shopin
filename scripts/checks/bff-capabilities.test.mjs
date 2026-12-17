import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(
  new URL("./bff-capabilities.mjs", import.meta.url),
);

const CAPABILITIES = {
  demo: false,
  selection: "shop",
  integrations: {
    commerce: "commercetools",
    search: null,
    cms: "contentful",
    psp: "mock",
    auth: "commercetools",
  },
  unavailable: {},
};

/** The check run against a BFF that answers `/bff/capabilities` with this status and body. */
async function check(status, body) {
  const server = createServer((request, response) => {
    response.writeHead(request.url === "/bff/capabilities" ? status : 404, {
      "Content-Type": "application/json",
    });
    response.end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/bff`;
  try {
    return await new Promise((resolve) =>
      execFile(process.execPath, [SCRIPT, url], (error, stdout, stderr) =>
        resolve({ code: error?.code ?? 0, output: stdout + stderr }),
      ),
    );
  } finally {
    server.close();
  }
}

test("passes when every category is available, listing what serves each", async () => {
  const { code, output } = await check(200, CAPABILITIES);
  assert.equal(code, 0, output);
  assert.match(output, /commerce\s+commercetools/);
});

test("fails on a category marked unavailable, naming it and its reason", async () => {
  const { code, output } = await check(200, {
    ...CAPABILITIES,
    unavailable: { cms: "credentials-rejected" },
  });
  assert.equal(code, 1, output);
  assert.match(output, /cms\s+contentful\s+unavailable: credentials-rejected/);
});

test("lists a demo's left-out integration without failing", async () => {
  const { code, output } = await check(200, {
    ...CAPABILITIES,
    demo: true,
    leftOut: { commerce: ["commercetools"] },
  });
  assert.equal(code, 0, output);
  assert.match(output, /left out: commerce commercetools \(variables unset\)/);
});

test("fails when the BFF does not answer with its capabilities", async () => {
  const { code, output } = await check(500, { statusCode: 500 });
  assert.equal(code, 1, output);
  assert.match(output, /500/);
});
