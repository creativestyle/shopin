// The .env step of npm run setup: only at a terminal it creates .env from .env.example, generates the keys that are
// empty and asks for the values a configured integration needs. A filled value is never changed, and no value is ever
// printed. What a variable is and where to find it stands once, as the comment above it in .env.example: the
// prompts, the list of what is missing and SETUP-NOTES.md read it from there.
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { isDeepStrictEqual, parseEnv } from "node:util";

export const NOTES_FILE = "SETUP-NOTES.md";
const URLS = [
  "NEXT_BFF_INTERNAL_URL",
  "NEXT_PUBLIC_BFF_EXTERNAL_URL",
  "FRONTEND_URL",
];
const TOKEN_KEYS = [
  "JWT_ENCRYPTION_KEY",
  "JWT_SIGNING_KEY",
  "CSRF_TOKEN_ENCRYPTION_KEY",
  "CSRF_TOKEN_SIGNING_KEY",
];
/** What setup generates; the optional secrets that switch a feature on stay empty. */
export const KEYS = [...TOKEN_KEYS, "NEXT_DRAFT_MODE_SECRET"];
/** What every shop reads, whatever its integrations. */
const BASE = [...URLS, ...KEYS];

export const KEYS_NOTICE =
  "The keys setup generates in .env are for this machine only. Every deployment needs its own, set in the hosting platform's environment. Replacing a key signs every shopper out.";
export const NO_ACCOUNT = "No account of any service is needed.";
const RECREATED =
  "created again from .env.example, as it was deleted meanwhile";

const uncomment = (comment) =>
  comment
    .replace(/^#[ \t]?/gm, "")
    .replace(/\r/g, "")
    .trim();

/**
 * The comments of .env.example (its `envBlocks`): `texts` per variable, the one right above it or above the variables
 * it follows directly, and `accounts` per vendor, the paragraph its block starts with.
 */
function envTexts(blocks) {
  const texts = {};
  const accounts = {};
  for (const { text, vendor } of blocks) {
    const body = text.replace(/^# -+\r?\n.*\r?\n# -+\r?\n/, "");
    const intro = /^((?:#.*\r?\n)+)\r?\n/.exec(body)?.[1];
    if (vendor && intro) {
      accounts[vendor] ??= uncomment(intro);
    }
    for (const [, comment, lines] of body.matchAll(
      /((?:^#.*\r?\n)+)((?:^\w+=.*(?:\r?\n|$))+)/gm,
    )) {
      for (const [, name] of lines.matchAll(/^(\w+)=/gm)) {
        texts[name] = uncomment(comment);
      }
    }
  }
  return { texts, accounts };
}

/**
 * What .env holds for a shop, per group: first the variables of every shop, then each vendor whose integration
 * requires some, with its account. Each variable with its text and whether it is optional or a secret. A required
 * option the shop config does not give makes its variable required.
 */
export function envGroups(selected, blocks, shop) {
  const { texts, accounts } = envTexts(blocks);
  const variable = (name) => ({
    name,
    text: texts[name] ?? "No description in .env.example.",
  });
  const groups = [{ name: "Every shop", vars: BASE.map(variable) }];
  const required = ({ id, descriptor: { category, env, options } }) => [
    ...env,
    ...Object.entries(options)
      .filter(([, option]) => option.required && option.env)
      .filter(([name]) => !(name in (shop.options[category]?.[id] ?? {})))
      .map(([, option]) => option.env),
  ];
  const inNeed = selected.filter((a) => required(a).length);
  for (const id of new Set(inNeed.map((a) => a.id))) {
    const vendor = selected.filter((a) => a.id === id);
    const own = vendor.map((a) => a.descriptor);
    const needed = vendor.flatMap(required);
    const all = (field) => own.flatMap((d) => d[field] ?? []);
    const names = new Set([...needed, ...all("optionalEnv")]);
    groups.push({
      name: own[0].name,
      account: accounts[id],
      vars: [...names]
        .filter((name) => !BASE.includes(name))
        .map((name) => ({
          ...variable(name),
          optional: !needed.includes(name),
          secret: all("secrets").includes(name),
        })),
    });
  }
  return groups;
}

const label = ({ name, optional }) => `${name}${optional ? " (optional)" : ""}`;

/** SETUP-NOTES.md: the texts of the configured integrations; it depends on the config and .env.example alone. */
export const notes = ([, ...vendors]) =>
  [
    "# Setup notes",
    "<!-- Written by npm run setup from config/shop/shopin.config.ts and .env.example. Change those and run setup instead. -->",
    "The accounts and values the configured integrations need in `.env`, as described in `.env.example`. This file is committed: no secret belongs in it.",
    ...(vendors.length ? [] : [NO_ACCOUNT]),
    ...vendors.flatMap(({ name, account, vars }) => [
      `## ${name}`,
      account ?? "",
      ...vars.flatMap((v) => [`### ${label(v)}`, v.text]),
    ]),
    "## Generated keys",
    KEYS_NOTICE,
  ].join("\n\n");

const isUrl = (value) =>
  URL.canParse(value) && /^https?:$/.test(new URL(value).protocol);

/**
 * The rule a value breaks, checked offline; undefined when it breaks none. The BFF checks the keys the same way at
 * start; the storefront is stricter on FRONTEND_URL (apps/presentation/lib/site-url.ts).
 */
function brokenRule(name, value) {
  if (TOKEN_KEYS.includes(name)) {
    return Buffer.from(value, "base64").length === 32
      ? undefined
      : "must be 32 bytes, base64-encoded";
  }
  return name.endsWith("_URL") && !isUrl(value)
    ? "must be an absolute http or https URL"
    : undefined;
}

/** The same for a value setup would write: the BFF and the storefront read .env with different parsers. */
const unwritable = (name, value) =>
  /[\s"'`#$\\]/.test(value)
    ? "holds whitespace, a quote, #, $, a backtick or a backslash: set it in .env by hand"
    : brokenRule(name, value);

/** `text` with the last line that sets `name` changed after its `=`, or a line added below `comment`; undefined when anything else would change. */
export function setValue(text, name, value, comment) {
  const line = [
    ...text.matchAll(
      new RegExp(`^([ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=)[^\\r\\n]*`, "gm"),
    ),
  ].at(-1);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const above = comment
    ? `${text && eol}${comment.replace(/^/gm, "# ").replaceAll("\n", eol)}${eol}`
    : "";
  const next = line
    ? text.slice(0, line.index) +
      line[1] +
      value +
      text.slice(line.index + line[0].length)
    : `${text}${text && !text.endsWith("\n") ? eol : ""}${above}${name}=${value}${eol}`;
  return isDeepStrictEqual(
    { ...parseEnv(next) },
    { ...parseEnv(text), [name]: value },
  )
    ? next
    : undefined;
}

/** What .env (or `name`) holds; nothing when there is none. */
export function readEnv(root, name = ".env") {
  const file = join(root, name);
  return existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
}

/** What is empty and what is invalid in .env, where `env` does not set it. */
export function reviewEnv(root, groups, env) {
  const values = { ...readEnv(root), ...env };
  const names = groups.flatMap(({ vars }) => vars.map((v) => v.name));
  return {
    empty: names.filter((name) => !values[name]),
    invalid: names
      .filter((name) => values[name] && brokenRule(name, values[name]))
      .map((name) => `${name} ${brokenRule(name, values[name])}`),
  };
}

const indent = (text, by) => text.replace(/^(?=.)/gm, by);

/** The variables named in `empty` as printed: per group its account, then each with its text (once, when neighbours share it). */
export const emptyText = (groups, empty) =>
  groups
    .flatMap(({ name, account, vars }) => {
      const own = vars.filter((v) => empty.includes(v.name));
      return own.length
        ? [
            name,
            ...(account ? [indent(account, "  ")] : []),
            ...own.flatMap((v, i) => [
              `  ${label(v)}`,
              ...(own[i + 1]?.text === v.text ? [] : [indent(v.text, "    ")]),
            ]),
          ]
        : [];
    })
    .join("\n");

/** Somebody can answer a prompt: a terminal on both sides, and no CI. */
export const canAsk = (input, output, env) =>
  !!input.isTTY && !!output.isTTY && !env.CI;

/** The terminal prompt: `hidden` echoes nothing typed; undefined when the person stops it (Ctrl-C or Ctrl-D). */
export function terminalAsk(input = process.stdin, screen = process.stdout) {
  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!muted) {
        screen.write(chunk);
      }
      done();
    },
  });
  return async (question, hidden) => {
    // terminal: raw mode, so only readline echoes, through the output that can be muted
    const prompt = createInterface({ input, output, terminal: true });
    const stopped = new Promise((resolve) => prompt.once("close", resolve));
    if (hidden) {
      screen.write(question);
    }
    muted = hidden;
    try {
      return await Promise.race([
        prompt.question(hidden ? "" : question).then((answer) => answer.trim()),
        stopped,
      ]).catch(() => undefined);
    } finally {
      muted = false;
      prompt.close();
      if (hidden) {
        screen.write("\n");
      }
    }
  };
}

/**
 * Creates or completes .env, asking for the required values it lacks. Without `ask` (no terminal) it touches
 * nothing. The answers come first, then .env is read again: stopped at a prompt, it is as it was, and what was saved
 * in it meanwhile stays. Returns { status, detail }, or { stopped: true }.
 */
export async function writeEnv(root, { groups, example, env, ask, log }) {
  if (!ask) {
    return {
      status: "skipped",
      detail: "no terminal, or CI is set: not created or changed",
    };
  }
  const file = join(root, ".env");
  const readNow = () =>
    existsSync(file) ? readFileSync(file, "utf8") : undefined;
  const before = readNow();
  const filled = parseEnv(before ?? example);
  const answers = new Map();
  for (const { account, ...group } of groups.slice(1)) {
    const missing = group.vars.filter(
      ({ name, optional }) =>
        !optional && !filled[name] && !answers.has(name) && !env[name],
    );
    for (const { name, secret } of missing) {
      log(
        emptyText(
          [name === missing[0].name ? { ...group, account } : group],
          [name],
        ),
      );
      let answer = await ask(`${name} (Enter to skip): `, secret);
      while (answer && unwritable(name, answer)) {
        log(`  Not accepted: the value ${unwritable(name, answer)}`);
        answer = await ask(`${name} (Enter to skip): `, secret);
      }
      if (answer === undefined) {
        return { stopped: true };
      }
      if (answer) {
        answers.set(name, answer);
      }
    }
  }
  const now = readNow();
  const isNew = now === undefined;
  const original = now ?? example;
  let text = original;
  const done = { generated: [], entered: [], "taken from the environment": [] };
  const refused = [];
  const variables = groups.flatMap(({ vars }) => vars);
  let described;
  const put = (how, name, value) => {
    const rule = unwritable(name, value);
    const comment = variables.find((v) => v.name === name).text;
    const above = comment === described ? undefined : comment;
    const next = rule ? undefined : setValue(text, name, value, above);
    if (next === undefined) {
      refused.push(
        `${name} ${rule ?? "cannot be set without changing another line: edit .env by hand"}`,
      );
      return;
    }
    described = name in parseEnv(text) ? described : comment;
    text = next;
    done[how].push(name);
  };
  const isEmpty = (name) => !parseEnv(text)[name];

  // npm run dev reads .env, not the shell's variables: in a new .env they win over the template, except its local URLs
  for (const { name } of variables) {
    if (env[name] && (isEmpty(name) || (isNew && !URLS.includes(name)))) {
      put("taken from the environment", name, env[name]);
    } else if (KEYS.includes(name) && isEmpty(name)) {
      // The draft secret is pasted into the CMS's preview URL, where a + of plain base64 would read as a space
      const encoding = TOKEN_KEYS.includes(name) ? "base64" : "base64url";
      put("generated", name, randomBytes(32).toString(encoding));
    }
  }
  for (const [name, answer] of answers) {
    if (isNew || isEmpty(name)) {
      put("entered", name, answer);
    } else {
      refused.push(`${name} was set in .env meanwhile, which is kept`);
    }
  }

  try {
    if (isNew) {
      writeFileSync(file, original, { mode: 0o600, flag: "wx" });
    }
    chmodSync(file, 0o600);
    if (statSync(file).mode & 0o077) {
      return {
        status: "failed",
        detail:
          "others can read the file and its mode cannot be changed here (a Windows drive under WSL?): no secret was written. Fix: clone into the Linux file system",
      };
    }
    if (text !== original) {
      writeFileSync(file, text);
    }
  } catch (error) {
    return { status: "failed", detail: `it cannot be written (${error.code})` };
  }
  const details = [
    ...(isNew ? [before === undefined ? "created" : RECREATED] : []),
    ...Object.entries(done)
      .filter(([, names]) => names.length)
      .map(([how, names]) => `${how}: ${names.join(", ")}`),
    ...refused.map((reason) => `not set: ${reason}`),
  ];
  return { status: "done", detail: details.join("; ") || "nothing to change" };
}
