import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The README's guide for service staff: offline, reads the file only. A link is the target of an inline link
 * (`](target "title")`), a reference definition (`[ref]: target`) or an HTML `href`, and any bare http(s) URL.
 */
const HEADING = '## Customer search for service staff'
const DOCS_PAGE = /^https:\/\/docs\.commercetools\.com\/[^\s/]/

function section(): string | undefined {
  const readme = readFileSync(
    join(__dirname, '../../README.md'),
    'utf8'
  ).replace(/\r\n/g, '\n')
  const start = readme.indexOf(`\n${HEADING}\n`)
  if (start === -1) {
    return undefined
  }
  const end = readme.indexOf('\n## ', start + 1)
  return readme.slice(start, end === -1 ? undefined : end)
}

function links(text: string): string[] {
  const targets =
    /(?:\]\(\s*<?|^\s*\[[^\]]+\]:\s*<?|href\s*=\s*["']?)([^\s)>"']+)/gim
  const bare = /\bhttps?:\/\/[^\s)>"']+/gi
  return [
    ...[...text.matchAll(targets)].map((m) => m[1]),
    ...[...text.matchAll(bare)].map((m) => m[0]),
  ]
}

describe('README: customer search for service staff', () => {
  it('has the section', () => {
    assert.ok(section(), `README.md has no "${HEADING}" section`)
  })

  it('links only to full https pages on docs.commercetools.com', () => {
    const targets = links(section() ?? '')
    assert.ok(targets.length > 0, 'the section links to no commercetools docs')
    for (const target of targets) {
      assert.match(
        target,
        DOCS_PAGE,
        `${target} is not a full https://docs.commercetools.com/ page link`
      )
    }
  })
})
