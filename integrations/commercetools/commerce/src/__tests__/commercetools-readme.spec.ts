import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

/**
 * The README's guide for service staff: offline, reads the file only. markdown-it parses the whole README, so a
 * reference defined anywhere in it resolves, and every link in the section (inline, reference, autolink, linkified
 * bare URL) is a `link_open` token; code, images and footnotes are not.
 */
const HEADING = 'Customer search for service staff'
const DOCS_PAGE = /^https:\/\/docs\.commercetools\.com\/[^\s/]/

// markdown-it ships no types; this is the part of its token the test reads.
type Token = {
  type: string
  tag: string
  content: string
  markup: string
  children: Token[] | null
  attrGet(name: string): string | null
}
const MarkdownIt = createRequire(__filename)('markdown-it') as new (options: {
  html: boolean
  linkify: boolean
}) => { parse(src: string, env: object): Token[] }

// The section's block tokens and their inline children, in order.
function sectionTokens(): Token[] | undefined {
  const tokens = new MarkdownIt({ html: true, linkify: true }).parse(
    readFileSync(join(__dirname, '../../README.md'), 'utf8'),
    {}
  )
  const start = tokens.findIndex(
    (t, i) => t.type === 'heading_open' && tokens[i + 1]?.content === HEADING
  )
  if (start === -1) {
    return undefined
  }
  const end = tokens.findIndex(
    (t, i) => i > start && t.type === 'heading_open' && t.tag === 'h2'
  )
  return tokens
    .slice(start, end === -1 ? undefined : end)
    .flatMap((t) => [t, ...(t.children ?? [])])
}

describe('README: customer search for service staff', () => {
  it('has the section', () => {
    assert.ok(sectionTokens(), `README.md has no "## ${HEADING}" section`)
  })

  it('holds no raw HTML', () => {
    const html = (sectionTokens() ?? []).filter(
      (t) => t.type.startsWith('html_') && /\bhref\s*=/i.test(t.content)
    )
    assert.deepEqual(
      html.map((t) => t.content),
      [],
      'a raw HTML link is not allowed in the section'
    )
  })

  it('links only to full https pages on docs.commercetools.com', () => {
    // markdown-it also links bare names like README.md; GitHub links only a scheme, www. or an e-mail.
    const tokens = sectionTokens() ?? []
    const targets = tokens
      .filter(
        (t, i) =>
          t.type === 'link_open' &&
          (t.markup !== 'linkify' ||
            /^(?:[a-z][a-z\d+.-]*:|www\.|[^\s@]+@)/i.test(
              tokens[i + 1]?.content ?? ''
            ))
      )
      .map((t) => t.attrGet('href') ?? '')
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
