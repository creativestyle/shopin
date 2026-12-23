import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (file: string) =>
  JSON.parse(readFileSync(join(__dirname, '../..', file), 'utf8')) as {
    scripts: Record<string, string>
    include?: string[]
    compilerOptions?: { outDir?: string }
  }

describe('the reconciliation script', () => {
  it('is compiled by the package build, so a read-only deploy runs it as built', () => {
    const { scripts } = read('package.json')
    const { include, compilerOptions } = read('tsconfig.scripts.json')

    assert.match(scripts.build!, /\btsconfig\.scripts\.json\b/)
    assert.deepEqual(include, ['scripts'])
    assert.equal(compilerOptions?.outDir, 'dist')
  })

  it('runs with plain node, compiling nothing', () => {
    const { scripts } = read('package.json')

    assert.match(
      scripts['sales:reconcile']!,
      /^node (--env-file-if-exists=\S+ )?dist\/scripts\/sales-reconcile\.js$/
    )
  })
})
