// npm run use <category> <integration> | npm run use demo [off]
// Changes the one line in config/shop/shopin.config.ts, checks the result, then runs setup. A config that cannot
// work is refused before anything is written.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CATEGORIES } from "@core/integration-kit";
import {
  CONFIG_FILE,
  checkShop,
  loadConfig,
  findIntegrations,
} from "./setup.mjs";

const USAGE =
  "Usage: npm run use <category> <integration> [<category> <integration> ...]\n" +
  "       (e.g. npm run use commerce commercetools auth commercetools)\n" +
  "       npm run use demo [off]";

const literal = (value, quote = "'") =>
  Array.isArray(value)
    ? `[${value.map((v) => `${quote}${v}${quote}`).join(", ")}]`
    : typeof value === "string"
      ? `${quote}${value}${quote}`
      : String(value);

/** Whether a category's value holds `{ use, options }`, which only a person rewrites. */
const hasOptions = (value) =>
  [value ?? []].flat().some((choice) => typeof choice === "object");

/** The quote the config already uses (its commerce line), so a round trip gives the same file back. */
const quoteOf = (text) => (/^\s*commerce:[^'"]*"/m.test(text) ? '"' : "'");

/** The config after the command, or an error. */
async function nextConfig(root, config, args) {
  const [first, second, ...rest] = args;
  if (!first) {
    return { error: USAGE };
  }
  if (first === "demo") {
    if (rest.length || (second !== undefined && second !== "off")) {
      return { error: USAGE };
    }
    const on = second === undefined;
    const { available } = await findIntegrations(root);
    const next = { ...config, demo: on };
    for (const category of CATEGORIES) {
      const current = config[category];
      if (current === undefined) {
        continue;
      }
      const ids = [current].flat();
      // Demo: every integration of a configured category, the current default first; off: the default alone
      next[category] = on
        ? [
            ...new Set([
              ...ids,
              ...available
                .filter((a) => a.descriptor.category === category)
                .map((a) => a.id),
            ]),
          ]
        : ids[0];
    }
    return { next };
  }
  if (args.length % 2) {
    return { error: USAGE };
  }
  // Every pair applied, then checked together: a pairing may need two categories switched at once
  const next = { ...config };
  for (let i = 0; i < args.length; i += 2) {
    const [category, id] = [args[i], args[i + 1]];
    if (!CATEGORIES.includes(category)) {
      return {
        error: `Unknown category "${category}". Known categories: ${CATEGORIES.join(", ")}.`,
      };
    }
    const current = [config[category] ?? []].flat();
    // Demo keeps the others installed and makes this one the default
    next[category] = config.demo ? [...new Set([id, ...current])] : id;
  }
  return { next };
}

// A whole value on its key's line: a string, a one-line array, a boolean or null, then an optional comma and comment
const ONE_LINE_VALUE = String.raw`(?:'[^'\n]*'|"[^"\n]*"|\[[^\]\n]*\]|true|false|null)[ \t]*,?[ \t]*(?:\/\/.*)?`;
const keyLine = (key) =>
  new RegExp(`^(\\s*)${key}:[ \\t]*${ONE_LINE_VALUE}$`, "m");
const notOnOneLine = (key) => ({
  error: `${CONFIG_FILE}: "${key}" is not on one line; edit it by hand.`,
});

/** Rewrites only the lines of the keys that changed; a key whose value is not whole on one line is left to a person. */
function editConfigText(text, config, next) {
  let out = text;
  const quote = quoteOf(text);
  for (const key of Object.keys(next)) {
    if (literal(next[key]) === literal(config[key])) {
      continue;
    }
    if (hasOptions(next[key]) || hasOptions(config[key])) {
      return {
        error: `${CONFIG_FILE}: "${key}" has an integration with options; edit it by hand.`,
      };
    }
    const line = keyLine(key);
    if (line.test(out)) {
      out = out.replace(line, `$1${key}: ${literal(next[key], quote)},`);
    } else if (key in config) {
      return notOnOneLine(key);
    } else if (keyLine("commerce").test(out)) {
      // a new key goes after commerce, which must be whole on its line not to land inside it
      out = out.replace(
        keyLine("commerce"),
        `$&\n$1${key}: ${literal(next[key], quote)},`,
      );
    } else {
      return notOnOneLine("commerce");
    }
  }
  return { text: out };
}

export async function use(root, args) {
  const config = await loadConfig(root);
  const { next, error } = await nextConfig(root, config, args);
  if (error) {
    return { ok: false, errors: [error] };
  }
  const checked = await checkShop(root, next);
  if (!checked.ok) {
    return checked;
  }
  const file = join(root, CONFIG_FILE);
  const edited = editConfigText(readFileSync(file, "utf8"), config, next);
  if (edited.error) {
    return { ok: false, errors: [edited.error] };
  }
  writeFileSync(file, edited.text);
  return { ok: true };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root =
    process.env.SHOPIN_ROOT ??
    join(dirname(fileURLToPath(import.meta.url)), "..");
  const result = await use(root, process.argv.slice(2));
  if (!result.ok) {
    console.error(
      `Nothing was changed:\n${result.errors.map((e) => `  - ${e}`).join("\n")}`,
    );
    process.exitCode = 1;
  } else {
    execFileSync(
      process.execPath,
      [
        ...process.execArgv,
        join(dirname(fileURLToPath(import.meta.url)), "setup.mjs"),
      ],
      { stdio: "inherit", env: process.env },
    );
  }
}
