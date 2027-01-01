// npm run use <category> <integration> | npm run use demo [off]
// Changes the one line in config/shop/shopin.config.ts, checks the result, then runs setup. A config that cannot
// work is refused before anything is written.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { CATEGORIES } from "@core/integration-kit";
import { knownCategories } from "@core/integration-kit/core";
import {
  CONFIG_FILE,
  checkShop,
  loadConfig,
  findIntegrations,
} from "./setup.mjs";

/** `npm run use <category> none` leaves the category out (the kit's reserved id: no integration is named so) */
const NONE = "none";

const USAGE =
  "Usage: npm run use <category> <integration|none> [<category> <integration|none> ...]\n" +
  "       (e.g. npm run use commerce mock auth mock)\n" +
  "       npm run use demo [off]";

/** A key as the config writes it: quoted only when it must be (`"bot-protection"`). */
export const keyText = (key, quote) =>
  /^[A-Za-z_$][\w$]*$/.test(key) ? key : `${quote}${key}${quote}`;

const literal = (value, quote = "'") =>
  Array.isArray(value)
    ? `[${value.map((v) => literal(v, quote)).join(", ")}]`
    : typeof value === "string"
      ? `${quote}${value}${quote}`
      : value && typeof value === "object"
        ? `{ ${Object.entries(value)
            .map(([k, v]) => `${keyText(k, quote)}: ${literal(v, quote)}`)
            .join(", ")} }`
        : String(value);

/** A bare id with the options its integration (one of `all`) declares for the demo (e.g. the demo project's stores). */
export const withDemo = (all, choice) => {
  const demo = all.find((a) => a.id === choice)?.descriptor.demo;
  return typeof choice === "string" && demo
    ? { use: choice, options: demo }
    : choice;
};

/** A choice's integration id: the choice itself, or its `use` when it has options. */
export const idOf = (choice) =>
  typeof choice === "string" ? choice : choice.use;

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
    const { available } = await findIntegrations(root, config);
    const next = { ...config, demo: on };
    for (const category of CATEGORIES) {
      const current = config[category];
      if (current === undefined) {
        continue;
      }
      const choices = [current].flat();
      const all = available.filter((a) => a.descriptor.category === category);
      // Off drops all but the default: options other than the ones use demo gave would be lost
      const dropped = choices
        .slice(1)
        .find(
          (c) =>
            typeof c === "object" &&
            !isDeepStrictEqual(
              c.options,
              all.find((a) => a.id === c.use)?.descriptor.demo,
            ),
        );
      if (!on && dropped) {
        return {
          error: `${category}: demo off would drop "${dropped.use}" and its options, and switching back could not give them back. Fix: make it the default first: npm run use ${category} ${dropped.use}.`,
        };
      }
      // Demo: every integration of a configured category, the current default first; off: the default alone
      next[category] = on
        ? [
            ...choices,
            ...all
              .map((a) => a.id)
              .filter((id) => !choices.some((c) => idOf(c) === id)),
          ].map((choice) => withDemo(all, choice))
        : choices[0];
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
    if (!knownCategories(config).includes(category)) {
      return {
        error: `Unknown category "${category}". Known categories: ${knownCategories(config).join(", ")}. Fix: use one of them, or declare it in the shop config: categories: ['${category}'].`,
      };
    }
    const current = [config[category] ?? []].flat();
    const demo = config.demo && CATEGORIES.includes(category);
    // Outside the demo (or with none) the others leave the config: their options would be lost to a switch back
    const dropped = current.find(
      (c) =>
        c && typeof c === "object" && idOf(c) !== id && (!demo || id === NONE),
    );
    if (dropped) {
      // The demo keeps the others for a switch, not for none, and never holds a shop's own category
      const hint =
        id !== NONE && CATEGORIES.includes(category)
          ? ", or use npm run use demo, which keeps every integration with its options"
          : "";
      return {
        error: `${category}: switching away from "${dropped.use}" would drop its options, and switching back could not give them back. Fix: move them aside by hand first${hint}.`,
      };
    }
    if (id === NONE) {
      delete next[category];
      continue;
    }
    // The integration with the options the config already gives it
    const choice = current.find((c) => idOf(c) === id) ?? id;
    // Demo keeps the others installed and makes this one the default; a shop's own category is not in the demo
    next[category] = demo
      ? [choice, ...current.filter((c) => idOf(c) !== id)]
      : choice;
  }
  return { next };
}

// A whole value on its key's line (a string, a one-line array or object, a boolean or null), between the key and an optional
// comma and comment (`// …` or `/* … */`), and its line ending (LF or CRLF). Only the value is replaced, so switching
// back gives the line back; `none` removes the whole line, a comment at its end included (a blank or comment line
// right above it is refused: leftBehind).
const VALUE = String.raw`'[^'\n]*'|"[^"\n]*"|\[[^\]\n]*\]|\{[^\n]*?\}|true|false|null`;
const keyLine = (key) =>
  new RegExp(
    String.raw`^([ \t]*)(['"]?${key}['"]?:[ \t]*)(${VALUE})([ \t]*,?[ \t]*(?:\/\/.*|\/\*.*\*\/)?)$(\r?\n|)`,
    "m",
  );
const notOnOneLine = (key) => ({
  error: `${CONFIG_FILE}: "${key}" is not on one line; edit it by hand.`,
});

/** `none` takes the key's line only: a blank or comment line right above it would stay behind, where switching back cannot put it. */
function leftBehind(text, key) {
  const before = text.slice(0, text.match(keyLine(key)).index).split(/\r?\n/);
  const above = before.at(-2)?.trim();
  const where = `${CONFIG_FILE}:${before.length - 1}:`;
  if (above === "") {
    return `${where} a blank line sits above "${key}" and would stay behind; remove it by hand, then run the command again.`;
  }
  return /^(\/\/|\/\*|\*)/.test(above ?? "")
    ? `${where} the comment "${above}" sits above "${key}" and would stay behind; move or remove it by hand, then run the command again.`
    : undefined;
}

/** Rewrites only the values of the keys that changed (a key left out: its line); a key whose value is not whole on one line is left to a person. */
function editConfigText(text, config, next) {
  let out = text;
  const quote = quoteOf(text);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  for (const key of new Set([...Object.keys(config), ...Object.keys(next)])) {
    if (literal(next[key]) === literal(config[key])) {
      continue;
    }
    const line = keyLine(key);
    if (line.test(out)) {
      const stays = !Object.hasOwn(next, key) && leftBehind(out, key);
      if (stays) {
        return { error: stays };
      }
      out = out.replace(line, (_line, indent, name, _value, rest, newline) =>
        Object.hasOwn(next, key)
          ? `${indent}${name}${literal(next[key], quote)}${rest}${newline}`
          : "",
      );
    } else if (Object.hasOwn(config, key)) {
      return notOnOneLine(key);
    } else {
      // a new key goes after the nearest category before it, in category order, that the file has (commerce at
      // least), whose line must be whole not to land inside it: where it was left out only in a config in category
      // order. That line gets a comma if it was the last, and keeps it when the key is removed again: byte for byte
      // holds for configs in category order with trailing commas (Prettier's)
      const known = knownCategories(next);
      const after = known
        .slice(0, known.indexOf(key))
        .reverse()
        .find((k) => keyLine(k).test(out));
      if (!after) {
        return notOnOneLine("commerce");
      }
      out = out.replace(
        keyLine(after),
        (_line, indent, name, value, rest, newline) =>
          `${indent}${name}${value}${/^[ \t]*,/.test(rest) ? rest : `,${rest}`}${newline || eol}` +
          `${indent}${keyText(key, quote)}: ${literal(next[key], quote)},${eol}`,
      );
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
  const original = readFileSync(file, "utf8");
  const edited = editConfigText(original, config, next);
  if (edited.error) {
    return { ok: false, errors: [edited.error] };
  }
  writeFileSync(file, edited.text);
  // The text edit found the lines by pattern: only the config it was meant to give counts (not a key in a comment)
  const written = await loadConfig(root).catch(() => undefined);
  if (!isDeepStrictEqual(written, next)) {
    writeFileSync(file, original);
    return {
      ok: false,
      errors: [
        `${CONFIG_FILE}: the edit would not give the intended config (is a key inside a comment?); edit it by hand.`,
      ],
    };
  }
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
