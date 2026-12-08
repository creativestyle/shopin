import fs from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";

const packageCache = new Map();

/** The nearest directory holding a package.json, with that package's name. */
function findPackage(startDir) {
  const visited = [];
  let dir = startDir;
  for (;;) {
    if (packageCache.has(dir)) {
      const found = packageCache.get(dir);
      for (const d of visited) packageCache.set(d, found);
      return found;
    }
    visited.push(dir);
    const manifest = path.join(dir, "package.json");
    if (fs.existsSync(manifest)) {
      let json = {};
      try {
        json = JSON.parse(fs.readFileSync(manifest, "utf8"));
      } catch {
        // an unreadable manifest has no name and declares nothing
      }
      const dependencies = new Set(
        ["dependencies", "devDependencies", "peerDependencies"].flatMap(
          (field) => Object.keys(json[field] ?? {}),
        ),
      );
      const found = { dir, name: json.name, dependencies };
      for (const d of visited) packageCache.set(d, found);
      return found;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      for (const d of visited) packageCache.set(d, null);
      return null;
    }
    dir = parent;
  }
}

const rootCache = new Map();

/**
 * The monorepo root above a path: the nearest directory whose package.json declares `workspaces` (the filesystem
 * root when there is none). Folders above it never count, so a checkout under `.../integrations/x/` stays checked.
 */
function findRepoRoot(start) {
  for (let dir = start; ; ) {
    if (rootCache.has(dir)) return rootCache.get(dir);
    const manifest = path.join(dir, "package.json");
    let root;
    if (fs.existsSync(manifest)) {
      try {
        if (JSON.parse(fs.readFileSync(manifest, "utf8")).workspaces)
          root = dir;
      } catch {
        // an unreadable manifest is not a root
      }
    }
    const parent = path.dirname(dir);
    if (root || parent === dir) {
      root ??= dir;
      rootCache.set(start, root);
      return root;
    }
    dir = parent;
  }
}

/** True for a package directory at `<repo>/integrations/<vendor>/<category>` (including `<vendor>/core`). */
function isIntegrationPackage(dir) {
  const parts = path.relative(findRepoRoot(dir), dir).split(path.sep);
  return parts.length === 3 && parts[0] === "integrations";
}

/** A path with its symlinks resolved, as far as it exists (`node_modules/@integrations/x` → `integrations/v/c`). */
function realPath(target) {
  let existing = target;
  while (!fs.existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) return target;
    existing = parent;
  }
  try {
    return path.join(
      fs.realpathSync(existing),
      path.relative(existing, target),
    );
  } catch {
    return target;
  }
}

/**
 * The integration package a path lies in (`.../integrations/<vendor>/<category>` with a package.json), or null. A
 * nested package.json below it does not end the package: its files still belong to the integration.
 */
function findIntegrationPackage(start) {
  const root = findRepoRoot(start);
  for (let dir = start; ; ) {
    if (
      isIntegrationPackage(dir) &&
      fs.existsSync(path.join(dir, "package.json"))
    )
      return findPackage(dir);
    const parent = path.dirname(dir);
    if (dir === root || parent === dir) return null;
    dir = parent;
  }
}

/** The name of the vendor's shared core (`integrations/<vendor>/core`) a part may import, or undefined. */
function vendorCoreOf(pkg) {
  const coreDir = path.join(path.dirname(pkg.dir), "core");
  if (coreDir === pkg.dir || !fs.existsSync(path.join(coreDir, "package.json")))
    return undefined;
  return findPackage(coreDir)?.name;
}

/** The folders under `<repo>/integrations/`: the provider ids (vendors), e.g. `mock`. */
function integrationFolders(root) {
  try {
    return fs
      .readdirSync(path.join(root, "integrations"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

/** A path relative to the repo root, with forward slashes. */
const repoPath = (file) =>
  path
    .relative(findRepoRoot(path.dirname(file)), file)
    .split(path.sep)
    .join("/");

function packageNameOf(source) {
  const parts = source.split("/");
  return source.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/**
 * The module path of an import argument: a string literal, or a template literal's text. A template with
 * expressions gives its static start (`@integrations/${name}` → `@integrations/`), which is enough to see where it
 * points.
 */
const literal = (node) => {
  if (node?.type === "Literal" && typeof node.value === "string")
    return node.value;
  // a template with no static start says nothing about where it points (like import(name))
  if (node?.type === "TemplateLiteral")
    return node.quasis[0]?.value.cooked || undefined;
  return undefined;
};

/** A type-only import or export (`import type`, `export type … from`, `import('x').T`). */
const isTypeOnly = (node) =>
  node.parent?.importKind === "type" ||
  node.parent?.exportKind === "type" ||
  node.type === "TSImportType";

/** Calls check(node, source) for every way a file can import: import, export from, import(), require(), TS forms. */
function importVisitors(check) {
  return {
    ImportDeclaration: (node) => check(node.source, node.source.value),
    ExportAllDeclaration: (node) => check(node.source, node.source.value),
    ExportNamedDeclaration: (node) => {
      if (node.source) check(node.source, node.source.value);
    },
    ImportExpression: (node) => check(node.source, literal(node.source)),
    CallExpression: (node) => {
      if (
        node.callee.type === "Identifier" &&
        node.callee.name === "require" &&
        node.arguments.length === 1
      ) {
        check(node.arguments[0], literal(node.arguments[0]));
      }
    },
    TSImportEqualsDeclaration: (node) => {
      if (node.moduleReference.type === "TSExternalModuleReference") {
        check(node.moduleReference, literal(node.moduleReference.expression));
      }
    },
    TSImportType: (node) => {
      const argument = node.argument;
      const value =
        argument?.type === "TSLiteralType"
          ? literal(argument.literal)
          : undefined;
      check(node, value);
    },
  };
}

/** Workspace code an integration never imports, declared or not. */
const APP_CODE = /^@(apps|demo|test)\/|^@config\/shop$/;
const KIT = "@core/integration-kit";
/** `@types/<name>` for a package name (`@scope/name` → `@types/scope__name`). */
const typesOf = (name) => `@types/${name.replace(/^@/, "").replace("/", "__")}`;

/**
 * Keeps every integration package self-contained. Applies to files of a package that sits at
 * `integrations/<vendor>/<folder>`; elsewhere it does nothing. Such a file imports only:
 * - its own files (no relative path out of its package) and its own package,
 * - its vendor's shared core (`integrations/<vendor>/core`), never another integration,
 * - the kit's author API (`@core/integration-kit`, `@core/integration-kit/testing`), never its `/core`,
 * - Node builtins and the packages its own package.json declares (`@core/contracts`, `@core/i18n`,
 *   `@config/constants`, a shared `@core` package, a vendor SDK; for a type-only import its `@types` package),
 *   never app, demo or test code.
 * And it never reaches `process` (nor `globalThis.process`): an integration reads the environment through its options
 * (Nest's ConfigService, or what the host passes in). Outside that rule: the package's `scripts/` folder and a
 * vendor's tooling package (no `src/descriptor.ts` and not its `core`, e.g. content migrations), command-line tools.
 */
export const integrationBoundaries = {
  meta: {
    type: "problem",
    docs: {
      description:
        "An integration package imports only its own files, its vendor's core, the kit's author API, the shared packages and its declared dependencies, and never reaches process",
    },
    schema: [],
    messages: {
      otherIntegration:
        "'{{source}}' is another integration package. An integration imports no other integration: code one vendor's parts share goes into integrations/<vendor>/core, code two vendors need into a @core package.",
      kitCore:
        "'{{source}}' is the kit's core (setup, BFF, storefront). An integration imports @core/integration-kit or @core/integration-kit/testing only.",
      notAllowed:
        "'{{source}}' is not for this integration. It imports only its own files, its vendor's core, @core/integration-kit (and /testing) and the packages its package.json declares, never app, demo or test code.",
      process:
        "An integration does not reach process: it reads the environment through its options (Nest's ConfigService, or what the host passes in). Command-line tools go into the package's scripts/ folder.",
      scriptsImport:
        "'{{source}}' is in the package's scripts/, which may reach process. Runtime code does not import it: pass what it needs through its options.",
      relativeEscape:
        "'{{source}}' leaves this package ({{pkg}}). Import only files inside the package; use a package import for anything else.",
    },
  },
  create(context) {
    const filename = context.filename ?? context.getFilename();
    if (!filename || !path.isAbsolute(filename)) return {};
    const own = findIntegrationPackage(path.dirname(filename));
    if (!own) return {};
    const vendorCore = vendorCoreOf(own);
    const tooling =
      !fs.existsSync(path.join(own.dir, "src/descriptor.ts")) &&
      path.basename(own.dir) !== "core";
    // a test may read its environment (a contract test against a real platform); the shipped code may not
    const inPackage = path
      .relative(own.dir, filename)
      .split(path.sep)
      .join("/");
    const checksProcess =
      !tooling &&
      !filename.startsWith(path.join(own.dir, "scripts") + path.sep) &&
      !TEST_FILE.test(inPackage);

    function check(node, source) {
      if (typeof source !== "string") return;
      if (source.startsWith(".")) {
        const target = path.resolve(path.dirname(filename), source);
        if (target !== own.dir && !target.startsWith(own.dir + path.sep)) {
          context.report({
            node,
            messageId: "relativeEscape",
            data: { source, pkg: own.name ?? path.basename(own.dir) },
          });
        } else if (
          checksProcess &&
          `${target}${path.sep}`.startsWith(
            path.join(own.dir, "scripts") + path.sep,
          )
        ) {
          context.report({
            node,
            messageId: "scriptsImport",
            data: { source },
          });
        }
        return;
      }
      const name = packageNameOf(source);
      const builtin = source.startsWith("node:")
        ? source.slice(5)
        : builtinModules.includes(source) && source;
      if (builtin) {
        if (checksProcess && builtin === "process")
          context.report({ node, messageId: "process" });
        return;
      }
      if (name === own.name || name === vendorCore) return;
      if (name === KIT) {
        if (source !== KIT && source !== `${KIT}/testing`)
          context.report({ node, messageId: "kitCore", data: { source } });
      } else if (name.startsWith("@integrations/")) {
        context.report({
          node,
          messageId: "otherIntegration",
          data: { source },
        });
      } else if (
        APP_CODE.test(name) ||
        !(
          own.dependencies.has(name) ||
          (isTypeOnly(node) && own.dependencies.has(typesOf(name)))
        )
      ) {
        context.report({ node, messageId: "notAllowed", data: { source } });
      }
    }

    return {
      ...importVisitors(check),
      // globalThis.process, global.process
      MemberExpression(node) {
        if (
          checksProcess &&
          ["globalThis", "global"].includes(node.object.name) &&
          (node.property.name ?? node.property.value) === "process"
        )
          context.report({ node, messageId: "process" });
      },
      "Program:exit"(program) {
        if (!checksProcess) return;
        const scope = (context.sourceCode ?? context.getSourceCode()).getScope(
          program,
        );
        // an undeclared `process`, or one a config declares as a global
        for (const reference of [
          ...scope.through,
          ...(scope.set.get("process")?.references ?? []),
        ]) {
          if (reference.identifier.name === "process")
            context.report({
              node: reference.identifier,
              messageId: "process",
            });
        }
      },
    };
  },
};

/**
 * Every package under `integrations/` sits two folders deep (`integrations/<vendor>/<folder>`: a category, the
 * vendor's `core`, or a vendor's tooling such as its content migrations) and is named
 * `@integrations/<vendor>-<folder>` after them. Checked on each file under `integrations/`.
 */
export const integrationPackageLayout = {
  meta: {
    type: "problem",
    docs: {
      description:
        "A package under integrations/ sits at integrations/<vendor>/<folder> and is named @integrations/<vendor>-<folder>",
    },
    schema: [],
    messages: {
      misplaced:
        "The package {{pkg}} sits at {{dir}}. A package under integrations/ sits two folders deep: integrations/<vendor>/<folder>.",
      name: "The package at {{dir}} is named {{pkg}}; it must be named {{expected}}, after its two folders.",
    },
  },
  create(context) {
    const filename = context.filename ?? context.getFilename();
    if (!filename || !path.isAbsolute(filename)) return {};
    const dir = path.dirname(filename);
    const root = findRepoRoot(dir);
    const integrations = path.join(root, "integrations") + path.sep;
    if (!filename.startsWith(integrations)) return {};
    return {
      Program(node) {
        const own = findIntegrationPackage(dir);
        const nearest = findPackage(dir);
        // a file in no package under integrations/ is misplaced as well
        const pkg =
          own ??
          (nearest?.dir.startsWith(integrations)
            ? nearest
            : { dir, name: "(none)" });
        const relative = path.relative(root, pkg.dir).split(path.sep);
        const data = { pkg: pkg.name ?? "(unnamed)", dir: relative.join("/") };
        if (!own) {
          context.report({ node, messageId: "misplaced", data });
        } else if (own.name !== `@integrations/${relative[1]}-${relative[2]}`) {
          const expected = `@integrations/${relative[1]}-${relative[2]}`;
          context.report({
            node,
            messageId: "name",
            data: { ...data, expected },
          });
        }
      },
    };
  },
};

/** A file's package and path inside it; null for a file inside an integration package (or outside any package). */
function frameworkFile(context) {
  const filename = context.filename ?? context.getFilename();
  if (!filename || !path.isAbsolute(filename)) return null;
  const dir = path.dirname(filename);
  const own = findPackage(dir);
  if (!own || findIntegrationPackage(dir)) return null;
  const relativeFile = path
    .relative(own.dir, filename)
    .split(path.sep)
    .join("/");
  return { filename, own, relativeFile };
}

/** Packages that import no demo package: apps/, core/ and config/constants. */
const NO_DEMO = /^(apps|core)\/|^config\/constants\//;

/**
 * The other direction: code outside `integrations/` (apps, core, config, demo, test) imports no integration
 * package, no vendor SDK and no file inside an integration package; apps/, core/ and config/constants import no demo
 * package either. Options, all per package name and file (path relative to the package): `wiring`, the composition
 * roots setup writes, with the integration package entries each may import (export keys, "." the package itself);
 * `demo`, the files setup writes that may import demo packages; `vendorSdk`, a pattern of vendor SDK package names,
 * which are never allowed. There is no other exception.
 */
export const noIntegrationImports = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Framework code imports no integration package, no vendor SDK and no file inside an integration; apps, core and config/constants import no demo package",
    },
    schema: [
      {
        type: "object",
        properties: {
          wiring: {
            type: "object",
            additionalProperties: {
              type: "object",
              additionalProperties: {
                type: "array",
                items: { type: "string", pattern: "^\\.(/[a-z-]+)?$" },
              },
            },
          },
          demo: {
            type: "object",
            additionalProperties: { type: "array", items: { type: "string" } },
          },
          vendorSdk: { type: "string" },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      integration:
        "'{{source}}' is an integration package. Code outside integrations/ does not import integrations; only the composition roots setup writes do.",
      vendor:
        "'{{source}}' is a vendor SDK. It belongs inside an integration package under integrations/, never in {{pkg}}.",
      intoIntegration:
        "'{{source}}' reaches into the integration package {{target}}. Code outside integrations/ does not import integration files.",
      demo: "'{{source}}' is a demo package. apps/, core/ and config/constants import none; setup writes the demo's wiring.",
    },
  },
  create(context) {
    const scope = frameworkFile(context);
    if (!scope) return {};
    const { filename, own, relativeFile } = scope;
    const options = context.options[0] ?? {};
    const wiring = options.wiring?.[own.name]?.[relativeFile] ?? [];
    const vendorSdk = options.vendorSdk && new RegExp(options.vendorSdk);
    const checksDemo =
      NO_DEMO.test(repoPath(filename)) &&
      !options.demo?.[own.name]?.includes(relativeFile);

    function check(node, source) {
      if (typeof source !== "string") return;
      if (source.startsWith(".")) {
        // the resolved path itself first: an import of a package's root folder is that package
        const target = findIntegrationPackage(
          realPath(path.resolve(path.dirname(filename), source)),
        );
        if (target) {
          context.report({
            node,
            messageId: "intoIntegration",
            data: { source, target: target.name ?? path.basename(target.dir) },
          });
        }
        return;
      }
      const name = packageNameOf(source);
      if (vendorSdk?.test(name)) {
        context.report({
          node,
          messageId: "vendor",
          data: { source, pkg: own.name ?? path.basename(own.dir) },
        });
      } else if (
        name.startsWith("@integrations/") &&
        // a wiring file imports any integration package, through the entries it lists only
        !wiring.some((entry) => source === name + entry.slice(1))
      ) {
        context.report({ node, messageId: "integration", data: { source } });
      } else if (checksDemo && name.startsWith("@demo/")) {
        context.report({ node, messageId: "demo", data: { source } });
      }
    }

    return importVisitors(check);
  },
};

const TEST_FILE = /(^|\/)(__tests__|test)\/|\.(spec|test)\.[cm]?[jt]sx?$/;
const COMPARISON = new Set(["==", "===", "!=", "!=="]);
/** Provider ids that are ordinary words: never matched as a vendor name, still checked as a branch. */
const COMMON_WORDS = new Set(["mock", "example"]);

/**
 * apps/ and core/ stay vendor-neutral. A vendor's name (a folder under `integrations/`, except `mock` and `example`,
 * which are ordinary words) appears in no string, template, JSX text, identifier or comment; and outside tests no
 * code branches on a provider id (`=== 'mock'`, `case 'mock':`, for every folder under `integrations/`): what
 * differs per provider belongs in its integration. The `roots` option (per package, files) names the composition roots
 * setup writes from the shop config, which import the configured integrations by name.
 */
export const noVendorName = {
  meta: {
    type: "problem",
    docs: {
      description:
        "apps/ and core/ name no vendor in code or comments, and branch on no provider id",
    },
    schema: [
      {
        type: "object",
        properties: {
          roots: {
            type: "object",
            additionalProperties: { type: "array", items: { type: "string" } },
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      vendorName:
        "'{{text}}' names a vendor ({{vendor}}). apps/ and core/ stay vendor-neutral: vendor code and wording belong in its integration.",
      providerBranch:
        "This branches on the provider id '{{id}}'. What differs per provider belongs in its integration, behind the category's port.",
    },
  },
  create(context) {
    const filename = context.filename ?? context.getFilename();
    if (!filename || !path.isAbsolute(filename)) return {};
    const file = repoPath(filename);
    if (!/^(apps|core)\//.test(file)) return {};
    const own = findPackage(path.dirname(filename));
    const relativeFile = path
      .relative(own.dir, filename)
      .split(path.sep)
      .join("/");
    if (context.options[0]?.roots?.[own.name]?.includes(relativeFile))
      return {};
    const ids = integrationFolders(findRepoRoot(path.dirname(filename)));
    const vendors = ids.filter((id) => !COMMON_WORDS.has(id));
    const pattern =
      vendors.length &&
      new RegExp(
        vendors.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
        "gi",
      );
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    function name(node, text) {
      // a match starts a word (after no letter, after a lowercase letter when capitalised, or as `Acme` after a capital)
      // and runs on into no lowercase letter: `acmeClient`, `isAcme`, `IAcmeClient` and `ACME_URL` name it,
      // `acmeanything` and `anotherThing` (other) not
      const vendor =
        pattern &&
        [...(text ?? "").matchAll(pattern)].find(
          (m) =>
            !/[a-z]/.test(text[m.index + m[0].length] ?? "") &&
            (!/[a-z]/i.test(text[m.index - 1] ?? "") ||
              /[a-z][A-Z]/.test(text.slice(m.index - 1, m.index + 1)) ||
              /^[A-Z][a-z]/.test(m[0])),
        )?.[0];
      if (vendor) {
        const short = text.length > 60 ? `${text.slice(0, 57)}...` : text;
        context.report({
          node,
          messageId: "vendorName",
          data: { text: short.trim(), vendor },
        });
      }
    }
    /** The string an operand stands for: a literal (`'x'`, `` `x` ``, `'x' as const`), or the local `const` it
     * names. An imported constant or a member (`PSP.DEMO`) is not followed. */
    function stringOf(operand) {
      let node = operand;
      while (
        /^TS(As|Satisfies|NonNull)Expression$|^TSTypeAssertion$/.test(
          node?.type,
        )
      )
        node = node.expression;
      if (node?.type === "Literal") return node.value;
      if (node?.type === "TemplateLiteral" && !node.expressions.length)
        return node.quasis[0].value.cooked;
      if (node?.type !== "Identifier") return undefined;
      for (let scope = sourceCode.getScope(node); scope; scope = scope.upper) {
        const variable = scope.set.get(node.name);
        if (variable) {
          const def = variable.defs.find((d) => d.type === "Variable");
          return def?.parent.kind === "const"
            ? stringOf(def.node.init)
            : undefined;
        }
      }
    }
    function branch(node, operand) {
      const id = stringOf(operand);
      if (!TEST_FILE.test(file) && ids.includes(id))
        context.report({ node, messageId: "providerBranch", data: { id } });
    }

    return {
      Program() {
        for (const comment of sourceCode.getAllComments())
          name(comment, comment.value);
      },
      Literal: (node) =>
        name(
          node,
          typeof node.value === "string" ? node.value : node.regex?.pattern,
        ),
      TemplateElement: (node) => name(node, node.value.cooked),
      JSXText: (node) => name(node, node.value),
      Identifier: (node) => name(node, node.name),
      JSXIdentifier: (node) => name(node, node.name),
      PrivateIdentifier: (node) => name(node, node.name),
      // `['mock'].includes(id)`, `[P].indexOf(id)`
      CallExpression(node) {
        const callee = node.callee;
        if (
          callee.type === "MemberExpression" &&
          callee.object.type === "ArrayExpression" &&
          ["includes", "indexOf"].includes(callee.property.name)
        )
          for (const element of callee.object.elements) branch(node, element);
      },
      BinaryExpression(node) {
        if (COMPARISON.has(node.operator)) {
          branch(node, node.left);
          branch(node, node.right);
        }
      },
      SwitchCase: (node) => branch(node, node.test),
    };
  },
};

/**
 * No relative import path goes through an `integrations` folder (`../../integrations/...`, or the workspace links in
 * `node_modules/@integrations/...`), so code reaches an
 * integration only by its package name (and only where the other two rules allow that). A file merely named after
 * its job (`./define-integration`) is fine. Config files (`*.config.*`) are left out by the configuration that runs it.
 */
const INTEGRATIONS_SEGMENT = /(^|\/)@?integrations(\/|$)/i;

export const noRelativeIntegrationPath = {
  meta: {
    type: "problem",
    docs: {
      description:
        "A relative import path never goes through an integrations/ folder; integrations are reached by package name only",
    },
    schema: [],
    messages: {
      relativeIntegration:
        "'{{source}}' is a relative path into integrations/. Reach an integration only by its package name.",
    },
  },
  create(context) {
    return importVisitors((node, source) => {
      if (
        typeof source === "string" &&
        source.startsWith(".") &&
        INTEGRATIONS_SEGMENT.test(source)
      ) {
        context.report({
          node,
          messageId: "relativeIntegration",
          data: { source },
        });
      }
    });
  },
};

export const shopinPlugin = {
  meta: { name: "shopin" },
  rules: {
    "integration-boundaries": integrationBoundaries,
    "integration-package-layout": integrationPackageLayout,
    "no-integration-imports": noIntegrationImports,
    "no-vendor-name": noVendorName,
    "no-relative-integration-path": noRelativeIntegrationPath,
  },
};
