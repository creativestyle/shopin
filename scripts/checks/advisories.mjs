// Fails on a High or Critical advisory without an exception, on an exception past its date, and on anything it can't
// read: an answer it does not understand is never "no advisories".
// Usage: npm run check-dependencies. Its npm flags matter: npm audit reports nothing when offline, and leaves out
// development packages when NODE_ENV=production.
import { readFileSync } from "node:fs";
import { text } from "node:stream/consumers";

const list = process.argv[2] ?? ".github/dependency-review.yml";
const today = new Date().toISOString().slice(0, 10);
const problems = [];

const exceptions = new Set();
for (const line of readFileSync(list, "utf8").split("\n")) {
  if (!/GHSA-/i.test(line)) continue;
  const [, id, date] =
    line.match(/^ +- (GHSA(?:-[0-9a-z]{4}){3}) # \S.*; review by (\S+)$/) ?? [];
  const time = Date.parse(`${date}T00:00:00Z`);
  // the round trip refuses a date the calendar does not have, such as 2027-02-30
  if (!time || new Date(time).toISOString().slice(0, 10) !== date) {
    throw new Error(`${list}: needs "# <reason>; review by <date>": ${line}`);
  }
  exceptions.add(id);
  if (date < today) problems.push(`exception expired on ${date}: ${id}`);
}

const report = JSON.parse(await text(process.stdin));
if (report.auditReportVersion !== 2 || !report.vulnerabilities) {
  throw new Error(`npm audit gave no report: ${report.message}`);
}
for (const { name, via } of Object.values(report.vulnerabilities)) {
  // a string names the dependency the advisory comes from, which has its own entry
  for (const { severity, url } of via.filter((v) => typeof v !== "string")) {
    if (["info", "low", "moderate"].includes(severity)) continue;
    if (exceptions.has(url?.split("/").at(-1))) continue;
    problems.push(`${severity}: ${name} ${url}`);
  }
}

for (const problem of problems) console.error(problem);
console.log(`${problems.length} to fix, ${exceptions.size} exceptions`);
process.exitCode = problems.length ? 1 : 0;
