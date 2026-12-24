import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ID = "GHSA-aaaa-bbbb-cccc";
const VALID = `  - ${ID} # not reachable; review by 2999-12-31`;
const url = `https://github.com/advisories/${ID}`;
const report = (severity) => ({
  auditReportVersion: 2,
  vulnerabilities: { pkg: { name: "pkg", via: ["dep", { severity, url }] } },
});

function run(input, line) {
  const dir = mkdtempSync(join(tmpdir(), "advisories-"));
  const list = join(dir, "list.yml");
  if (line !== undefined) writeFileSync(list, `allow-ghsas:\n${line}\n`);
  const script = join(import.meta.dirname, "advisories.mjs");
  const args = line === undefined ? [script] : [script, list];
  const { status, stdout, stderr } = spawnSync(process.execPath, args, {
    cwd: join(import.meta.dirname, "../.."),
    input: typeof input === "string" ? input : JSON.stringify(input),
    encoding: "utf8",
  });
  rmSync(dir, { recursive: true, force: true });
  return { status, out: stdout + stderr };
}

test("an open High, Critical or unknown severity fails and is named, a lower one passes", () => {
  for (const severity of ["high", "critical", "catastrophic"]) {
    const { status, out } = run(report(severity), "");
    assert.equal(status, 1, severity);
    assert.match(out, new RegExp(`${severity}: pkg ${url}`));
  }
  assert.equal(run(report("moderate"), "").status, 0);
});

test("an exception passes until its date, then fails and is named", () => {
  assert.equal(run(report("high"), VALID).status, 0);
  const { status, out } = run(report("high"), VALID.replace("2999", "2000"));
  assert.equal(status, 1);
  assert.match(out, new RegExp(`expired on 2000-12-31: ${ID}`));
});

test("an exception covers only its own advisory", () => {
  const other = "GHSA-dddd-eeee-ffff";
  const { status, out } = run(report("high"), VALID.replace(ID, other));
  assert.equal(status, 1);
  assert.match(out, new RegExp(`high: pkg ${url}`));
});

test("an exception without a reason or a real date fails", () => {
  for (const line of [
    `  - ${ID}`,
    `  - ${ID} # review by 2999-12-31`,
    `  - ${ID} # not reachable`,
    VALID.replace("12-31", "02-30"),
  ]) {
    assert.match(run(report("low"), line).out, /Error: .*needs/, line);
  }
});

test("no answer from the registry fails", () => {
  for (const input of ["", { message: "request failed", error: {} }]) {
    assert.equal(run(input, VALID).status, 1);
  }
});

// Not its exit code: a date that passes turns the weekly run red, not a pull request
test("every line of the repository's list can be read", () => {
  const { out } = run({ auditReportVersion: 2, vulnerabilities: {} });
  assert.match(out, /\d+ exceptions/);
});
