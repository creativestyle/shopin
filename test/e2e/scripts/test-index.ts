/**
 * `npm run test-index` writes INDEX.md: every test and every helper of this
 * workspace, read from the code. `--check` (part of `npm run lint`) fails when
 * the file is out of date.
 */

import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import * as prettier from 'prettier'
import ts from 'typescript'

const ROOT = join(__dirname, '..')
const INDEX = join(ROOT, 'INDEX.md')
const isTs = (path: string) => path.endsWith('.ts')
const isSpec = (path: string) => path.endsWith('.spec.ts')
/** The test functions specs call: Playwright's and the signed-in ones of the journey fixtures. */
const TEST_CALLS = new Set(['test', 'signedInTest', 'freshAccountTest'])

/** Each suite's tests and the shared code its tests use. */
const SUITES = [
  {
    title: 'Journeys and smoke',
    specs: ['journeys', 'smoke'],
    shared: ['journeys/support', 'console-errors.ts'],
  },
  {
    title: 'Platform',
    specs: ['specs'],
    shared: ['helpers', 'fixtures.ts', 'mock-bff/fixtures.ts'],
  },
]

/** The files under a workspace-relative folder, or the file itself. */
const collect = (path: string, keep: (path: string) => boolean) =>
  path.endsWith('.ts') ? [join(ROOT, path)] : filesIn(join(ROOT, path), keep)

const filesIn = (dir: string, keep: (path: string) => boolean): string[] =>
  readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? filesIn(join(dir, entry.name), keep)
        : [join(dir, entry.name)]
    )
    .filter(keep)
    .sort()

const parse = (path: string) =>
  ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true
  )

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The first paragraph of a node's doc comment, if any. */
function summary(node: ts.Node, file: ts.SourceFile): string {
  const ranges =
    ts.getLeadingCommentRanges(file.text, node.getFullStart()) ?? []
  const doc = ranges
    .map((range) => file.text.slice(range.pos, range.end))
    .filter((text) => text.startsWith('/**'))
    .pop()
  if (!doc) {
    return ''
  }
  const lines = doc
    .replace(/^\/\*\*|\*\/$/g, '')
    .split('\n')
    .map((line) => line.replace(/^\s*\* ?/, '').trim())
  const start = lines.findIndex(Boolean)
  const end = lines.indexOf('', start)
  return oneLine(lines.slice(start, end < 0 ? undefined : end).join(' '))
}

const isExported = (node: ts.Node) =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some(
    (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword
  )

const params = (fn: ts.SignatureDeclaration) =>
  `(${fn.parameters.map((param) => oneLine(param.name.getText())).join(', ')})`

const isFunction = (node?: ts.Node) =>
  !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node))

/** A file-private value worth reusing: a function, or a group of locators and steps. */
function isReusable(
  declaration: ts.VariableDeclaration | ts.FunctionDeclaration
) {
  if (ts.isFunctionDeclaration(declaration)) {
    return true
  }
  const value = declaration.initializer
  if (isFunction(value)) {
    return true
  }
  return (
    !!value &&
    ts.isObjectLiteralExpression(value) &&
    value.properties.every(
      (property) =>
        ts.isMethodDeclaration(property) ||
        (ts.isPropertyAssignment(property) && isFunction(property.initializer))
    )
  )
}

/** How a top-level value reads in the index: `name(params)` or `name` with its members. */
function describe(
  declaration: ts.VariableDeclaration | ts.FunctionDeclaration
) {
  const name = declaration.name?.getText() ?? ''
  if (ts.isFunctionDeclaration(declaration)) {
    return `\`${name}${params(declaration)}\``
  }
  const value = declaration.initializer
  if (value && isFunction(value)) {
    return `\`${name}${params(value as ts.ArrowFunction)}\``
  }
  if (value && ts.isObjectLiteralExpression(value)) {
    const members = value.properties
      .map((property) => property.name?.getText())
      .filter(Boolean)
    if (members.length) {
      return `\`${name}\`: ${members.map((member) => `\`${member}\``).join(', ')}`
    }
  }
  return `\`${name}\``
}

function helpers(path: string): string[] {
  const file = parse(path)
  return file.statements.flatMap((statement) => {
    const internal = isExported(statement) ? '' : ' _(this file only)_'
    const entries: [
      ts.Node,
      ts.VariableDeclaration | ts.FunctionDeclaration,
    ][] =
      ts.isFunctionDeclaration(statement) && statement.name
        ? [[statement, statement]]
        : ts.isVariableStatement(statement)
          ? statement.declarationList.declarations.map((declaration) => [
              statement,
              declaration,
            ])
          : []
    return entries
      .filter(([, declaration]) => !internal || isReusable(declaration))
      .map(([documented, declaration]) => {
        const what = summary(documented, file)
        return `- ${describe(declaration)}${internal}${what ? ` — ${what}` : ''}`
      })
  })
}

/** `test(...)` and `test.describe(...)` calls of a spec (any of `TEST_CALLS`), with their titles. */
function tests(path: string): string[] {
  const lines: string[] = []
  const visit = (node: ts.Node, depth: number) => {
    let next = depth
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText()
      const [title] = node.arguments
      const isTitle =
        title &&
        (ts.isStringLiteral(title) ||
          ts.isNoSubstitutionTemplateLiteral(title) ||
          ts.isTemplateExpression(title))
      const [fn, method] = callee.split('.')
      const isTest = TEST_CALLS.has(fn) && (!method || method === 'describe')
      if (isTitle && isTest) {
        const text = ts.isStringLiteral(title)
          ? title.text
          : title.getText().slice(1, -1)
        lines.push(`${'  '.repeat(depth)}- ${method ? `**${text}**` : text}`)
        next = depth + 1
      }
    }
    node.forEachChild((child) => visit(child, next))
  }
  visit(parse(path), 0)
  return lines
}

function suite({ title, specs, shared }: (typeof SUITES)[number]) {
  const specFiles = specs.flatMap((dir) => collect(dir, isSpec))
  const helperFiles = shared
    .flatMap((path) => collect(path, (file) => isTs(file) && !isSpec(file)))
    .map((path) => [path, helpers(path)] as const)
    .filter(([, entries]) => entries.length)
  return [
    `## ${title}`,
    '',
    '### Tests',
    '',
    ...specFiles.flatMap((path) => [
      `#### ${relative(ROOT, path)}`,
      '',
      ...tests(path),
      '',
    ]),
    '### Helpers',
    '',
    ...helperFiles.flatMap(([path, entries]) => [
      `#### ${relative(ROOT, path)}`,
      '',
      ...entries,
      '',
    ]),
  ]
}

async function render(): Promise<string> {
  const markdown = [
    '# Tests and helpers',
    '',
    'Generated from the code by `npm run test-index`; never edited by hand. Read it before writing or',
    'changing any test or helper here, and run `npm run test-index` in the same change (see',
    'AGENTS.md). `npm run lint` fails while it is out of date.',
    '',
    ...SUITES.flatMap(suite),
  ].join('\n')
  const options = await prettier.resolveConfig(INDEX)
  return prettier.format(markdown, { ...options, filepath: INDEX })
}

async function main() {
  const next = await render()
  if (!process.argv.includes('--check')) {
    writeFileSync(INDEX, next)
    return
  }
  let current = ''
  try {
    current = readFileSync(INDEX, 'utf8')
  } catch {
    // A missing index is out of date too
  }
  if (current !== next) {
    console.error(
      '[test-index] INDEX.md is out of date: run npm run test-index -w @test/e2e'
    )
    process.exit(1)
  }
}

void main()
