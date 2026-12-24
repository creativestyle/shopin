import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { calledWith } from '@core/contracts/testing/mock-calls'
import {
  PageService,
  PageBySlugQuery,
  AssetsByIdQuery,
  EntriesByIdQuery,
} from '..'

type Node = Record<string, unknown>

function text(value: string): Node {
  return { nodeType: 'text', value, marks: [], data: {} }
}

function paragraph(...content: Node[]): Node {
  return { nodeType: 'paragraph', data: {}, content }
}

function doc(...content: Node[]): Node {
  return { nodeType: 'document', data: {}, content }
}

function entryLink(id: string, label: string): Node {
  return {
    nodeType: 'entry-hyperlink',
    data: { target: { sys: { id, type: 'Link', linkType: 'Entry' } } },
    content: [text(label)],
  }
}

function uriLink(uri: string, label: string): Node {
  return { nodeType: 'hyperlink', data: { uri }, content: [text(label)] }
}

function embeddedAsset(id: string): Node {
  return {
    nodeType: 'embedded-asset-block',
    data: { target: { sys: { id, type: 'Link', linkType: 'Asset' } } },
    content: [],
  }
}

function richTextTeaser(json: Node) {
  return { __typename: 'TeaserRichText', richText: { json } }
}

function accordionTeaser(json: Node) {
  return {
    __typename: 'TeaserAccordion',
    accordion: {
      mode: 'single',
      itemsCollection: {
        items: [{ title: 'Details', expanded: false, body: { json } }],
      },
    },
  }
}

const ENTRIES = [
  { __typename: 'Page', sys: { id: 'page-about' }, slug: 'about' },
  {
    __typename: 'Link',
    sys: { id: 'link-docs' },
    url: 'https://example.com/docs',
  },
  {
    __typename: 'Link',
    sys: { id: 'link-unsafe' },
    url: 'javascript:alert(1)',
  },
]

const ASSETS = [
  {
    sys: { id: 'asset-1' },
    url: 'https://images.ctfassets.net/space/asset-1/photo.jpg',
    title: 'Photo',
  },
]

function createService(
  components: unknown[],
  overrides: { entries?: () => Promise<unknown> } = {}
) {
  const page = {
    pageCollection: {
      items: [
        {
          slug: 'home',
          title: 'Home',
          componentsCollection: { items: components },
        },
      ],
    },
  }
  const request = mock.fn((query: unknown) => {
    if (query === PageBySlugQuery) {
      return Promise.resolve(page)
    }
    if (query === AssetsByIdQuery) {
      return Promise.resolve({ assetCollection: { items: ASSETS } })
    }
    if (query === EntriesByIdQuery) {
      return overrides.entries
        ? overrides.entries()
        : Promise.resolve({ entryCollection: { items: ENTRIES } })
    }
    return Promise.reject(new Error('Unexpected query'))
  })
  const logger = { setContext: mock.fn(), warn: mock.fn() }
  const service = new PageService({ request } as never, logger as never)
  return { service, request, logger }
}

// Inline nodes of the first paragraph of a rich text teaser
async function getInlineNodes(
  service: PageService,
  index = 0
): Promise<Node[]> {
  const page = await service.getPage('home', 'en-US')
  const teaser = page.components[index] as {
    richText?: { content?: Array<{ content?: Node[] }> }
  }
  return teaser.richText?.content?.[0]?.content ?? []
}

describe('ContentfulPageService rich text links', () => {
  it('links a Page entry to its slug', async () => {
    const { service } = createService([
      richTextTeaser(doc(paragraph(entryLink('page-about', 'About us')))),
    ])

    const [link] = await getInlineNodes(service)

    assert.partialDeepStrictEqual(link, {
      nodeType: 'hyperlink',
      data: { label: 'About us', url: '/about' },
    })
    assert.ok(!('target' in (link?.data as object)))
  })

  it('links a Link entry to its url', async () => {
    const { service } = createService([
      richTextTeaser(doc(paragraph(entryLink('link-docs', 'Docs')))),
    ])

    const [link] = await getInlineNodes(service)

    assert.partialDeepStrictEqual(link, {
      nodeType: 'hyperlink',
      data: { label: 'Docs', url: 'https://example.com/docs' },
    })
  })

  it('turns an unresolved entry link into a hyperlink without url', async () => {
    const { service } = createService([
      richTextTeaser(doc(paragraph(entryLink('unpublished', 'Gone')))),
    ])

    const [link] = await getInlineNodes(service)

    assert.deepEqual(link, {
      nodeType: 'hyperlink',
      data: { label: 'Gone' },
      content: [text('Gone')],
    })
  })

  it('maps a uri hyperlink to url', async () => {
    const { service } = createService([
      richTextTeaser(
        doc(paragraph(uriLink('mailto:shop@example.com', 'Mail us')))
      ),
    ])

    const [link] = await getInlineNodes(service)

    assert.deepEqual(link, {
      nodeType: 'hyperlink',
      data: { label: 'Mail us', url: 'mailto:shop@example.com' },
      content: [text('Mail us')],
    })
  })

  for (const [name, node] of [
    ['javascript: uri', uriLink('javascript:alert(1)', 'Click')],
    ['data: uri', uriLink('data:text/html,<script>1</script>', 'Click')],
    ['backslash path', uriLink('/\\evil.example', 'Click')],
    ['unsafe Link entry url', entryLink('link-unsafe', 'Click')],
  ] as const) {
    it(`drops the url of a ${name}`, async () => {
      const { service } = createService([richTextTeaser(doc(paragraph(node)))])

      const [link] = await getInlineNodes(service)

      assert.partialDeepStrictEqual(link, {
        nodeType: 'hyperlink',
        data: { label: 'Click' },
      })
      assert.ok(!('url' in (link?.data as object)))
    })
  }

  it('resolves an embedded asset and an entry link in an accordion body', async () => {
    const { service } = createService([
      accordionTeaser(
        doc(
          embeddedAsset('asset-1'),
          paragraph(entryLink('page-about', 'About'))
        )
      ),
    ])

    const page = await service.getPage('home', 'en-US')

    assert.equal(page.components.length, 1)
    const accordion = page.components[0] as {
      items: Array<{ body?: { content?: Node[] } }>
    }
    const [asset, para] = accordion.items[0]?.body?.content ?? []
    assert.partialDeepStrictEqual(asset, {
      nodeType: 'embedded-asset-block',
      data: { url: ASSETS[0]?.url, alt: 'Photo' },
    })
    assert.partialDeepStrictEqual((para?.content as Node[])[0], {
      nodeType: 'hyperlink',
      data: { label: 'About', url: '/about' },
    })
  })

  it('still resolves assets when the entries query fails, counted as degraded', async () => {
    // What the kit's markDegraded calls while metrics are on
    const degraded = mock.fn()
    Object.assign(globalThis, { [Symbol.for('shopin.markDegraded')]: degraded })
    const { service, logger } = createService(
      [
        richTextTeaser(
          doc(
            embeddedAsset('asset-1'),
            paragraph(entryLink('page-about', 'About'))
          )
        ),
      ],
      { entries: () => Promise.reject(new Error('entries down')) }
    )

    const page = await service.getPage('home', 'en-US')

    const teaser = page.components[0] as { richText?: { content?: Node[] } }
    const [asset, para] = teaser.richText?.content ?? []
    assert.partialDeepStrictEqual(asset, { data: { url: ASSETS[0]?.url } })
    assert.deepEqual((para?.content as Node[])[0], {
      nodeType: 'hyperlink',
      data: { label: 'About' },
      content: [text('About')],
    })
    assert.ok(
      calledWith(
        logger.warn,
        (context?: { collection?: unknown }) =>
          context?.collection === 'entryCollection',
        (message: unknown) => typeof message === 'string'
      )
    )
    assert.equal(degraded.mock.callCount(), 1)
  })

  it('makes no link queries when the rich text has no links', async () => {
    const { service, request } = createService([
      richTextTeaser(doc(paragraph(text('Plain')))),
    ])

    await service.getPage('home', 'en-US')

    assert.equal(request.mock.callCount(), 1)
  })
})
