/**
 * @jest-environment node
 *
 * What keeps server code out of the browser: `'use server'` marks only the actions listed here, and a module that
 * reads server data imports `server-only`, which makes Next's build refuse it in a client component.
 */
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import { builtinModules } from 'node:module'
import { join } from 'node:path'

const APP = join(__dirname, '..')
const REPO = join(APP, '../..')

/** Every Server Action module, and for whom it acts. One that acts for a shopper must check the session itself. */
const SERVER_ACTIONS = {
  'features/locale-routing/resolve-localized-path.ts':
    'no shopper: finds a public page in the other language',
}

/** Next loads these itself; no module imports them. */
const ENTRY_FILE =
  /^(proxy|instrumentation|next\.config|app\/(.*\/)?(page|layout|route|sitemap))\.tsx?$/
/** Read server data without the guard, and why. */
const UNGUARDED = {
  'lib/bff/core/bff-utils-client.ts':
    'client components rendered on the server use the internal URL; Next leaves it out of the browser bundle',
}

const code = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')
const isAction = (source: string) => /(['"])use server\1/.test(code(source))
const isGuarded = (source: string) =>
  /^import ['"]server-only['"]/m.test(code(source))
const SERVER_MODULE = new RegExp(
  `(from|import\\(|require\\()\\s*['"](next/headers|pino|node:[^'"]+|${builtinModules.join('|')})['"]`
)
const readsServerData = (source: string) =>
  SERVER_MODULE.test(code(source)) ||
  /process\.env(?!\s*\.\s*(NODE_ENV|NEXT_RUNTIME|NEXT_PUBLIC_\w+)\b)/.test(
    code(source)
  )

const sources = new Map(
  fs
    .readdirSync(APP, { recursive: true, encoding: 'utf8' })
    .filter(
      (path) =>
        /\.tsx?$/.test(path) &&
        !/\.d\.ts$|^jest\.|(^|\/)(node_modules|\.next|__tests__|__mocks__|test-utils)\//.test(
          path
        )
    )
    .map((path) => [path, fs.readFileSync(join(APP, path), 'utf8')])
)
const filesWhere = (test: (source: string) => boolean) =>
  [...sources].filter(([, source]) => test(source)).map(([path]) => path)

it("marks only the listed Server Actions 'use server'", () => {
  expect(filesWhere(isAction)).toEqual(Object.keys(SERVER_ACTIONS))
})

// Setup puts these packages into the storefront too. No `server-only` rule: integrations also run in the BFF
it("marks nothing 'use server' in the demo packages and integrations", () => {
  const paths = fs.globSync('{demo/*,integrations/*/*}/src/**/*.{ts,tsx}', {
    cwd: REPO,
  })
  expect(paths).toContain('demo/data-source-selector/src/index.ts')
  expect(
    paths.filter((path) => isAction(fs.readFileSync(join(REPO, path), 'utf8')))
  ).toEqual([])
})

it('guards every module that reads server data with server-only', () => {
  const unguarded = filesWhere(
    (source) =>
      readsServerData(source) && !isGuarded(source) && !isAction(source)
  ).filter((path) => !ENTRY_FILE.test(path))
  expect(unguarded).toEqual(Object.keys(UNGUARDED))
})

it('tells server data and actions from the rest', () => {
  const server = [
    'process.env.BFF_INTERNAL_SECRET',
    'const { BFF_INTERNAL_SECRET } = process.env',
    "process.env['BFF_INTERNAL_SECRET']",
    'process.env\n  .BFF_INTERNAL_SECRET',
    "import { cookies } from 'next/headers'",
    'const { headers } = await import("next/headers")',
    "import { createHmac } from 'crypto'",
  ]
  const either = [
    'process.env.NODE_ENV',
    'process.env.NEXT_PUBLIC_IMAGE_CDN_URL',
    '// process.env.BFF_INTERNAL_SECRET',
    "import { useLocale } from 'next-intl'",
  ]
  expect([...server, ...either].filter(readsServerData)).toEqual(server)
  expect(isAction('const save = async () => { "use server"; }')).toBe(true)
  expect(isAction("// 'use server' marks an action")).toBe(false)
})

describe('next build', () => {
  let dir: string

  beforeEach(() => {
    // Inside the repository: Turbopack resolves nothing outside its root
    fs.mkdirSync(join(APP, '.next'), { recursive: true })
    dir = fs.mkdtempSync(join(APP, '.next/server-only-'))
    fs.mkdirSync(join(dir, 'app'))
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  /** Builds an app whose one page is a client component importing `modules`. */
  function buildClientPage(modules: string[]) {
    const imports = modules.map(
      (path, i) => `import * as m${i} from '@/${path.replace(/\.tsx?$/, '')}'`
    )
    const files = {
      // Next's own .next/package.json above says CommonJS
      'package.json': '{}',
      'tsconfig.json': JSON.stringify({
        compilerOptions: { paths: { '@/*': ['../../*'] } },
      }),
      'next.config.mjs': `export default { turbopack: { root: ${JSON.stringify(REPO)} }, typescript: { ignoreBuildErrors: true } }`,
      'app/layout.tsx':
        'export default function Layout({ children }) { return <html><body>{children}</body></html> }',
      'app/page.tsx': `'use client'\n${imports.join('\n')}\nexport default function Page() { return <p>{[${modules.map((_, i) => `m${i}`)}].length}</p> }`,
    }
    for (const [path, text] of Object.entries(files)) {
      fs.writeFileSync(join(dir, path), text)
    }
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [join(REPO, 'node_modules/next/dist/bin/next'), 'build', dir],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          NODE_ENV: 'production',
          NEXT_TELEMETRY_DISABLED: '1',
        },
      }
    )
    return { status, output: stdout + stderr }
  }

  it('fails when a client component imports a guarded module, naming each', () => {
    const guarded = filesWhere(isGuarded)
    expect(guarded).toContain('lib/bff/core/bff-utils-server.ts')
    const { status, output } = buildClientPage(guarded)
    expect(status).toBe(1)
    expect(output).toContain(
      "'server-only' cannot be imported from a Client Component module"
    )
    const refused = [...output.matchAll(/^\.\/apps\/presentation\/(\S+?):\d/gm)]
    expect(new Set(refused.map(([, path]) => path))).toEqual(new Set(guarded))
  }, 60_000)

  it('passes when it imports a module both sides may use', () => {
    const { status, output } = buildClientPage(['lib/safe-relative-path.ts'])
    expect({ status, output }).toMatchObject({ status: 0 })
  }, 60_000)
})
