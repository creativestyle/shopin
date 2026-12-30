/**
 * @jest-environment node
 */
import type { RichTextDocumentResponse } from '@core/contracts/content/rich-text-document'
import { buildMetaDescription } from '../plain-text'

const paragraph = (value: string): RichTextDocumentResponse => ({
  nodeType: 'document',
  content: [{ nodeType: 'paragraph', content: [{ nodeType: 'text', value }] }],
})

describe('buildMetaDescription', () => {
  it('returns undefined for a missing or blank description', () => {
    expect(buildMetaDescription(undefined)).toBeUndefined()
    expect(buildMetaDescription({ nodeType: 'document' })).toBeUndefined()
    expect(buildMetaDescription(paragraph(' '))).toBeUndefined()
  })

  it('sets blocks apart, joins inline text as written and collapses whitespace', () => {
    const item = (value: string) => ({
      nodeType: 'list-item' as const,
      content: paragraph(value).content,
    })
    expect(
      buildMetaDescription({
        nodeType: 'document',
        content: [
          {
            nodeType: 'paragraph',
            content: [
              { nodeType: 'text', value: 'Comfy, ' },
              { nodeType: 'text', value: 'red', marks: [{ type: 'bold' }] },
              { nodeType: 'text', value: ',   soft' },
            ],
          },
          { nodeType: 'hr' },
          {
            nodeType: 'unordered-list',
            content: [item('Slim fit'), item('Cotton')],
          },
        ],
      })
    ).toBe('Comfy, red, soft Slim fit Cotton')
  })

  it('returns text at or under the limit unchanged', () => {
    expect(buildMetaDescription(paragraph('one two'), 7)).toBe('one two')
  })

  it('truncates on a word boundary with an ellipsis', () => {
    const result = buildMetaDescription(paragraph('one two three four'), 10)
    expect(result).toBe('one two…')
    expect(result!.length).toBeLessThanOrEqual(10)
  })

  it('hard-cuts a single long word', () => {
    expect(buildMetaDescription(paragraph('a'.repeat(50)), 10)).toBe(
      `${'a'.repeat(9)}…`
    )
  })
})
