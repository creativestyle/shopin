import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { RichTextDocumentResponseSchema } from '@core/contracts/content/rich-text-document'
import { mapTeaserRichText } from '../mappers/teaser/map-teaser-rich-text'

type Node = Record<string, unknown>

const text = (value: string, ...marks: string[]): Node => ({
  nodeType: 'text',
  value,
  marks: marks.map((type) => ({ type })),
  data: {},
})
const node = (nodeType: string, ...content: Node[]): Node => ({
  nodeType,
  data: {},
  content,
})
const entryRef = (id: string) => ({
  target: { sys: { id, type: 'Link', linkType: 'Entry' } },
})

/** The neutral document a Contentful rich text field maps to. */
function map(...content: Node[]) {
  return mapTeaserRichText({
    __typename: 'TeaserRichText',
    richText: {
      json: node('document', ...content),
      links: {
        assets: {
          block: [
            {
              sys: { id: 'asset-1' },
              url: 'https://images.ctfassets.net/s/a/photo.jpg',
              title: 'Photo',
            },
          ],
        },
      },
    },
  } as never).richText
}

describe('Contentful rich text maps into the neutral format', () => {
  it('keeps headings, paragraphs, lists and the known marks', () => {
    assert.deepEqual(
      map(
        node('heading-2', text('Title')),
        node('paragraph', text('Bold', 'bold'), text(' and code', 'code')),
        node(
          'unordered-list',
          node('list-item', node('paragraph', text('One')))
        )
      ),
      node(
        'document',
        node('heading-2', text('Title')),
        node('paragraph', text('Bold', 'bold'), text(' and code', 'code')),
        node(
          'unordered-list',
          node('list-item', node('paragraph', text('One')))
        )
      )
    )
  })

  it('drops an embedded entry block, and unwraps an unknown inline node to its children', () => {
    assert.deepEqual(
      map(
        { nodeType: 'embedded-entry-block', data: entryRef('e1'), content: [] },
        node('paragraph', text('Before '), {
          nodeType: 'embedded-entry-inline',
          data: entryRef('e2'),
          content: [text('inner')],
        })
      ),
      node('document', node('paragraph', text('Before '), text('inner')))
    )
  })

  it('unwraps an unknown block that has children to those children', () => {
    assert.deepEqual(
      map({
        nodeType: 'embedded-entry-block',
        data: entryRef('e1'),
        content: [node('paragraph', text('kept'))],
      }),
      node('document', node('paragraph', text('kept')))
    )
  })

  it('drops a mark the neutral format does not know', () => {
    assert.deepEqual(
      map(node('paragraph', text('x', 'superscript', 'italic'))),
      node('document', node('paragraph', text('x', 'italic')))
    )
  })

  it('gives an embedded asset its url and alt, without the Contentful reference', () => {
    const [asset] = map({
      nodeType: 'embedded-asset-block',
      data: {
        target: { sys: { id: 'asset-1', type: 'Link', linkType: 'Asset' } },
      },
      content: [],
    })!.content!
    assert.deepEqual(asset, {
      nodeType: 'embedded-asset-block',
      data: { url: 'https://images.ctfassets.net/s/a/photo.jpg', alt: 'Photo' },
      content: [],
    })
  })
})

describe('what is not a resolvable rich text document', () => {
  it('gives an embedded asset that is not in the links an empty url and alt', () => {
    const [asset] = map({
      nodeType: 'embedded-asset-block',
      data: {
        target: { sys: { id: 'unpublished', type: 'Link', linkType: 'Asset' } },
      },
      content: [],
    })!.content!
    assert.deepEqual(asset, {
      nodeType: 'embedded-asset-block',
      data: { url: '', alt: '' },
      content: [],
    })
  })

  it('maps a root that is not a document to nothing', () => {
    assert.equal(
      mapTeaserRichText({
        __typename: 'TeaserRichText',
        richText: { json: node('paragraph', text('loose')) },
      } as never).richText,
      undefined
    )
  })
})

describe('the neutral rich text contract', () => {
  it('rejects a node type or a mark it does not define', () => {
    assert.equal(
      RichTextDocumentResponseSchema.safeParse(
        node('document', { nodeType: 'embedded-entry-block', content: [] })
      ).success,
      false
    )
    assert.equal(
      RichTextDocumentResponseSchema.safeParse(
        node('document', node('paragraph', text('x', 'superscript')))
      ).success,
      false
    )
  })
})
