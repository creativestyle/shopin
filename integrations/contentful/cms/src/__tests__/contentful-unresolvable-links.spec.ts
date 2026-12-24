import assert from 'node:assert/strict'
import { afterEach, describe, it, mock } from 'node:test'
import { Logger, ServiceUnavailableException } from '@nestjs/common'
import { ClientError } from 'graphql-request'
import { createGraphQLClient } from '../client/graphql-client.module'
import { ContentfulGraphQLClientService } from '../client/contentful-graphql-client.service'
import type { ContentfulTokens } from '../client/graphql-client.tokens'
import { LayoutService, PageService } from '..'

const tokens: ContentfulTokens = {
  space: 'space',
  environment: 'master',
  accessToken: 'token',
  previewAccessToken: 'preview-token',
}

/** An error for a link to an entry that is unpublished or gone, as Contentful sends it next to the rest of the data. */
function unresolvable(path: (string | number)[], linkId: string) {
  return {
    message: `Query execution error. Link from entry 'source' to entry '${linkId}' cannot be resolved`,
    extensions: {
      contentful: {
        code: 'UNRESOLVABLE_LINK',
        details: { linkType: 'Entry', linkId, linkingEntryId: 'source' },
      },
    },
    locations: [{ line: 1, column: 1 }],
    path,
  }
}

/** Contentful answers 200 with `body`; returns the fetch mock. */
function answer(body: unknown) {
  return mock.method(globalThis, 'fetch', async () => Response.json(body))
}

const contentful = (withTokens = tokens) =>
  new ContentfulGraphQLClientService(
    createGraphQLClient(withTokens),
    withTokens
  )

describe('the Contentful client with links it cannot resolve', () => {
  afterEach(() => mock.restoreAll())

  it('keeps the data of an answer whose only errors are unresolvable links, and logs them', async () => {
    const warn = mock.method(Logger.prototype, 'warn', () => {})
    answer({
      errors: [unresolvable(['entry', 'link'], 'gone')],
      data: { entry: { title: 'Kept', link: null } },
    })

    const data = await contentful().request('{ entry { title } }')

    assert.deepEqual(data, { entry: { title: 'Kept', link: null } })
    assert.deepEqual(warn.mock.calls[0]?.arguments[0], {
      links: [{ linkType: 'Entry', linkId: 'gone', linkingEntryId: 'source' }],
    })
  })

  it('fails when any other error comes with them', async () => {
    mock.method(Logger.prototype, 'warn', () => {})
    answer({
      errors: [
        unresolvable(['entry', 'link'], 'gone'),
        {
          message:
            'Query cannot be executed. The maximum allowed complexity for a query is 11000',
        },
      ],
      data: { entry: { title: 'Kept', link: null } },
    })

    await assert.rejects(
      contentful().request('{ entry { title } }'),
      ClientError
    )
  })

  it('fails on an unresolvable link without data', async () => {
    answer({ errors: [unresolvable(['entry'], 'gone')], data: null })

    await assert.rejects(
      contentful().request('{ entry { title } }'),
      ClientError
    )
  })

  it('still sends the preview token for a preview, and refuses one without it', async () => {
    mock.method(Logger.prototype, 'warn', () => {})
    const fetch = answer({
      errors: [unresolvable(['entry', 'link'], 'gone')],
      data: { entry: { link: null } },
    })

    await contentful().request('{ entry { title } }', {}, { preview: true })

    const headers = new Headers(fetch.mock.calls[0]?.arguments[1]?.headers)
    assert.equal(headers.get('authorization'), 'Bearer preview-token')
    await assert.rejects(
      contentful({ ...tokens, previewAccessToken: undefined }).request(
        '{ entry { title } }',
        {},
        { preview: true }
      ),
      ServiceUnavailableException
    )
  })
})

describe('the footer with links Contentful cannot resolve', () => {
  afterEach(() => mock.restoreAll())

  const footer = (fields: Record<string, unknown>) => ({
    footerCollection: {
      items: [{ newsletterTitle: 'Newsletter', ...fields }],
    },
  })
  const at = (...path: (string | number)[]) => [
    'footerCollection',
    'items',
    0,
    ...path,
  ]

  it('keeps the footer without the newsletter sign-up when its link entry is unpublished', async () => {
    mock.method(Logger.prototype, 'warn', () => {})
    answer({
      errors: [unresolvable(at('newsletterSignUpLink'), 'link')],
      data: footer({
        newsletterSignUpLink: null,
        legalLinksCollection: {
          items: [{ label: 'Imprint', url: '/imprint' }],
        },
      }),
    })

    const result = await new LayoutService(contentful()).getFooter('en-US')

    assert.equal(result?.newsletter?.title, 'Newsletter')
    assert.equal(result?.newsletter?.signUp, undefined)
    assert.equal(result?.legalLinks[0]?.label, 'Imprint')
  })

  it('keeps the footer without the newsletter sign-up when its linked page is unpublished, as the shipped link entry has no url', async () => {
    mock.method(Logger.prototype, 'warn', () => {})
    answer({
      errors: [unresolvable(at('newsletterSignUpLink', 'linkedPage'), 'page')],
      data: footer({
        newsletterSignUpLink: { label: 'Sign up', url: null, linkedPage: null },
      }),
    })

    const result = await new LayoutService(contentful()).getFooter('en-US')

    assert.equal(result?.newsletter?.title, 'Newsletter')
    assert.equal(result?.newsletter?.signUp, undefined)
  })

  it('leaves out a column, legal or contact link whose linked page is unpublished, and a column left without links', async () => {
    mock.method(Logger.prototype, 'warn', () => {})
    const page = (...path: (string | number)[]) =>
      unresolvable(at(...path, 'linkedPage'), 'page')
    answer({
      errors: [
        page(
          'footerLinksCollection',
          'items',
          0,
          'linksCollection',
          'items',
          0
        ),
        page('legalLinksCollection', 'items', 0),
        page('customerServiceContactUs'),
      ],
      data: footer({
        footerLinksCollection: {
          items: [
            {
              title: 'Company',
              linksCollection: {
                items: [{ label: 'About us', url: null, linkedPage: null }],
              },
            },
            {
              title: 'Help',
              linksCollection: {
                items: [
                  {
                    label: 'Support',
                    url: null,
                    linkedPage: { slug: 'support' },
                  },
                ],
              },
            },
          ],
        },
        legalLinksCollection: {
          items: [
            { label: 'Imprint', url: null, linkedPage: null },
            { label: 'Terms', url: '/terms', linkedPage: null },
          ],
        },
        customerServiceHours: 'Mon–Fri',
        customerServiceContactUs: {
          label: 'Contact us',
          url: null,
          linkedPage: null,
        },
      }),
    })

    const result = await new LayoutService(contentful()).getFooter('en-US')

    assert.deepEqual(
      result?.sections.map((section) => ({
        title: section.title,
        links: section.links.map((link) => [link.label, link.url]),
      })),
      [{ title: 'Help', links: [['Support', '/support']] }]
    )
    assert.deepEqual(
      result?.legalLinks.map((link) => [link.label, link.url]),
      [['Terms', '/terms']]
    )
    assert.equal(result?.customerService?.hours, 'Mon–Fri')
    assert.equal(result?.customerService?.contactUs, undefined)
  })

  it('leaves out an unpublished link of a link column or the legal links, keeping the others', async () => {
    mock.method(Logger.prototype, 'warn', () => {})
    answer({
      errors: [
        unresolvable(
          at(
            'footerLinksCollection',
            'items',
            0,
            'linksCollection',
            'items',
            0
          ),
          'about'
        ),
        unresolvable(at('footerLinksCollection', 'items', 1), 'section'),
        unresolvable(at('legalLinksCollection', 'items', 1), 'terms'),
      ],
      data: footer({
        footerLinksCollection: {
          items: [
            {
              title: 'Company',
              linksCollection: {
                items: [null, { label: 'Support', url: '/support' }],
              },
            },
            null,
          ],
        },
        legalLinksCollection: {
          items: [{ label: 'Imprint', url: '/imprint' }, null],
        },
      }),
    })

    const result = await new LayoutService(contentful()).getFooter('en-US')

    assert.deepEqual(
      result?.sections.map((section) => ({
        title: section.title,
        links: section.links.map((link) => link.label),
      })),
      [{ title: 'Company', links: ['Support'] }]
    )
    assert.deepEqual(
      result?.legalLinks.map((link) => link.label),
      ['Imprint']
    )
  })
})

describe('a page with links Contentful cannot resolve', () => {
  afterEach(() => mock.restoreAll())

  const image = {
    url: 'https://images.ctfassets.net/space/brand.png',
    title: 'Brand',
    width: 200,
    height: 100,
  }

  /** A page whose one teaser links an unpublished item first, then a published one. */
  function pageWith(teaser: Record<string, unknown>, collection: string[]) {
    answer({
      errors: [
        unresolvable(
          [
            'pageCollection',
            'items',
            0,
            'componentsCollection',
            'items',
            0,
            ...collection,
            'items',
            0,
          ],
          'item'
        ),
      ],
      data: {
        pageCollection: {
          items: [{ slug: 'home', componentsCollection: { items: [teaser] } }],
        },
      },
    })
  }

  for (const { type, collection, teaser, kept } of [
    {
      type: 'TeaserAccordion',
      collection: ['accordion', 'itemsCollection'],
      teaser: (items: unknown[]) => ({
        accordion: {
          mode: 'single',
          itemsCollection: { items: [...items, { title: 'Shipping' }] },
        },
      }),
      kept: (mapped: { items?: unknown[] }) => mapped.items,
    },
    {
      type: 'TeaserBrand',
      collection: ['brandItemsCollection'],
      teaser: (items: unknown[]) => ({
        brandItemsCollection: {
          items: [...items, { image, caption: 'Brand' }],
        },
      }),
      kept: (mapped: { items?: unknown[] }) => mapped.items,
    },
    {
      type: 'TeaserSection',
      collection: ['subcategoryLinkEntriesCollection'],
      teaser: (items: unknown[]) => ({
        headline: 'Section',
        subcategoryLinkEntriesCollection: {
          items: [...items, { label: 'Shirts', url: '/c/shirts' }],
        },
      }),
      kept: (mapped: { subcategoryLinks?: unknown[] }) =>
        mapped.subcategoryLinks,
    },
    {
      type: 'TeaserSlider',
      collection: ['slidesCollection'],
      teaser: (items: unknown[]) => ({
        slidesCollection: { items: [...items, { headline: 'Slide' }] },
      }),
      kept: (mapped: { items?: unknown[] }) => mapped.items,
    },
  ]) {
    it(`keeps a ${type} without its unpublished item`, async () => {
      mock.method(Logger.prototype, 'warn', () => {})
      pageWith({ __typename: type, ...teaser([null]) }, collection)
      const logger = { setContext: mock.fn(), warn: mock.fn() }

      const page = await new PageService(contentful(), logger as never).getPage(
        'home',
        'en-US'
      )

      assert.equal(page.components.length, 1)
      assert.equal(kept(page.components[0] as never)?.length, 1)
    })
  }

  it('keeps the page, without an unpublished teaser or carousel item', async () => {
    mock.method(Logger.prototype, 'warn', () => {})
    const at = (...path: (string | number)[]) => [
      'pageCollection',
      'items',
      0,
      'componentsCollection',
      'items',
      ...path,
    ]
    answer({
      errors: [
        unresolvable(at(0, 'carouselItemsCollection', 'items', 0), 'item'),
        unresolvable(at(1), 'teaser'),
      ],
      data: {
        pageCollection: {
          items: [
            {
              slug: 'home',
              componentsCollection: {
                items: [
                  {
                    __typename: 'TeaserCarousel',
                    title: 'Highlights',
                    carouselItemsCollection: {
                      items: [null, { headline: 'Kept slide' }],
                    },
                  },
                  null,
                ],
              },
            },
          ],
        },
      },
    })
    const logger = { setContext: mock.fn(), warn: mock.fn() }

    const page = await new PageService(contentful(), logger as never).getPage(
      'home',
      'en-US'
    )

    assert.equal(page.components.length, 1)
    assert.equal(logger.warn.mock.callCount(), 0)
    const carousel = page.components[0] as {
      title?: string
      items: { headline?: string }[]
    }
    assert.equal(carousel.title, 'Highlights')
    assert.deepEqual(
      carousel.items.map((item) => item.headline),
      ['Kept slide']
    )
  })
})
