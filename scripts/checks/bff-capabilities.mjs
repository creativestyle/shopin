// After a start or a deployment: fails when the BFF does not answer with its capabilities, or reports a category
// unavailable (its platform rejected the credentials at start). Prints what serves each category, and in a demo the
// integrations it started without (variables unset; not a failure). It asks as a visitor without a choice, so it
// checks the shop config's defaults: the deployment's shop (in a demo, a visitor's other choices are not checked).
// Usage: node scripts/checks/bff-capabilities.mjs [<bff-url>]   (default http://localhost:4000/bff)

const base = (process.argv[2] ?? "http://localhost:4000/bff").replace(
  /\/+$/,
  "",
);

function fail(message) {
  console.error(`BFF capabilities check failed: ${message}`);
  process.exit(1);
}

const response = await fetch(`${base}/capabilities`, {
  signal: AbortSignal.timeout(10_000),
}).catch((error) => fail(`${base}/capabilities: ${error.message}`));
if (!response.ok) {
  fail(`${base}/capabilities answered ${response.status}`);
}
const { integrations, unavailable, leftOut } = await response
  .json()
  .catch(() => ({}));
if (!integrations || !unavailable) {
  fail(`${base}/capabilities did not answer with the capabilities`);
}

for (const [category, integration] of Object.entries(integrations)) {
  const reason = unavailable[category];
  console.log(
    `${category.padEnd(9)} ${(integration ?? "-").padEnd(14)} ${reason ? `unavailable: ${reason}` : "ok"}`,
  );
}
// a demo may run without a vendor on purpose: listed, not failed
for (const [category, ids] of Object.entries(leftOut ?? {})) {
  for (const id of ids) {
    console.log(`left out: ${category} ${id} (variables unset)`);
  }
}
if (Object.keys(unavailable).length) {
  fail(`unavailable: ${Object.keys(unavailable).join(", ")}`);
}
