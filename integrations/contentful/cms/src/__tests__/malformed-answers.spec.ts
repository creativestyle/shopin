import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import {
  malformedAnswerContract,
  type MalformedAnswerTarget,
} from '@core/integration-kit/testing'
import {
  AssetsByIdQuery,
  EntriesByIdQuery,
  LayoutFooterQuery,
  LayoutHeaderQuery,
  LayoutService,
  PageBySlugQuery,
  PageService,
} from '..'

type Change = Parameters<MalformedAnswerTarget['open']>[0]

const IMAGE = {
  url: 'https://images.ctfassets.net/space/photo.jpg',
  title: 'Photo',
  description: 'A photo',
  width: 800,
  height: 600,
}
const LINK = {
  label: 'About',
  url: 'https://example.com/about',
  ariaLabel: 'About us',
  rel: 'nofollow',
  title: 'About us',
  noFollow: true,
  noIndex: true,
  target: '_blank',
}
const RICH_TEXT = {
  nodeType: 'document',
  data: {},
  content: [
    {
      nodeType: 'embedded-asset-block',
      data: { target: { sys: { id: 'asset-1' } } },
      content: [],
    },
    {
      nodeType: 'paragraph',
      data: {},
      content: [
        {
          nodeType: 'entry-hyperlink',
          data: { target: { sys: { id: 'entry-1' } } },
          content: [{ nodeType: 'text', value: 'Shop', marks: [], data: {} }],
        },
      ],
    },
  ],
}
const PAGE = {
  slug: 'home',
  slug_en_US: 'home',
  slug_de_DE: 'startseite',
  pageTitle: 'Home',
  pageTitleVisibility: 'visible',
  parentPage: {
    slug: 'parent',
    pageTitle: 'Parent',
    parentPage: { slug: 'grandparent', pageTitle: 'Grandparent' },
  },
  metaTitle: 'Home',
  metaDescription: 'The home page',
  ogImage: IMAGE,
  noIndex: true,
  canonicalUrl: 'https://example.com/',
  componentsCollection: {
    items: [
      { __typename: 'TeaserHero', headline: 'Hello', backgroundImage: IMAGE },
      { __typename: 'TeaserRichText', richText: { json: RICH_TEXT } },
    ],
  },
}
const FOOTER = {
  copyright: '© Shop',
  footerLinksCollection: {
    items: [
      {
        title: 'Shop',
        linksCollection: {
          items: [{ ...LINK, linkedPage: { slug: 'about' } }],
        },
      },
    ],
  },
  legalLinksCollection: { items: [LINK] },
  paymentMethodsList: 'Visa\nPayPal',
  paymentMethodsTitle: 'Payment',
  languageTitle: 'Country',
  newsletterTitle: 'Newsletter',
  newsletterDescription: 'News',
  newsletterVoucherText: '10 %',
  newsletterDescriptionEnd: 'Bye',
  newsletterSignUpLabel: 'Sign up',
  customerServiceTitle: 'Service',
  customerServicePhone: '+49 30 123456',
  customerServiceHours: 'Mon–Fri',
  customerServiceContactUs: LINK,
}
const ANSWERS = new Map<unknown, [name: string, answer: unknown]>([
  [PageBySlugQuery, ['page', { pageCollection: { items: [PAGE] } }]],
  [
    AssetsByIdQuery,
    [
      'assets',
      { assetCollection: { items: [{ sys: { id: 'asset-1' }, ...IMAGE }] } },
    ],
  ],
  [
    EntriesByIdQuery,
    [
      'entries',
      {
        entryCollection: {
          items: [{ __typename: 'Page', sys: { id: 'entry-1' }, slug: 'shop' }],
        },
      },
    ],
  ],
  [
    LayoutHeaderQuery,
    ['header', { topBarCollection: { items: [{ topBarMessages: 'Hi' }] } }],
  ],
  [LayoutFooterQuery, ['footer', { footerCollection: { items: [FOOTER] } }]],
])

/** The services on a Contentful that gives ANSWERS, each passed through `change`. */
function open(change: Change, warn = mock.fn()) {
  const contentful = {
    request: async (query: unknown) => change(...ANSWERS.get(query)!),
  } as never
  const logger = { setContext: mock.fn(), warn } as never
  const layout = new LayoutService(contentful)
  return {
    getPage: () => new PageService(contentful, logger).getPage('home', 'en-US'),
    getHeader: () => layout.getHeader('en-US'),
    getFooter: () => layout.getFooter('en-US'),
  }
}

describe('a malformed Contentful answer', () => {
  it('is refused, never partly mapped; only a teaser or a linked asset or entry is left out', async () => {
    assert.deepEqual(
      await malformedAnswerContract({
        open,
        tolerated: [
          'page.pageCollection.items.0.componentsCollection.items.0',
          'page.pageCollection.items.0.componentsCollection.items.1',
          'assets',
          'entries',
        ],
      }),
      []
    )
  })

  it('is no missing page: only an empty list answers 404', async () => {
    const page = (answer: unknown) => open(() => answer).getPage()

    await assert.rejects(page({}), {
      code: 'contentful page.get pageCollection invalid_type',
    })
    await assert.rejects(page({ pageCollection: { items: [] } }), {
      status: 404,
    })
  })

  it('logs the linked assets it leaves out, naming the call and the field', async () => {
    const warn = mock.fn()
    await open(
      (name, answer) => (name === 'assets' ? {} : answer),
      warn
    ).getPage()

    const { err } = warn.mock.calls[0]?.arguments[0] as {
      err: { code: string }
    }
    assert.equal(err.code, 'contentful page.links assetCollection invalid_type')
  })

  it('without a header or footer entry stays an empty one', async () => {
    const none = open((name) =>
      name === 'header'
        ? { topBarCollection: { items: [] } }
        : { footerCollection: { items: [] } }
    )

    assert.deepEqual(
      [await none.getHeader(), await none.getFooter()],
      [null, null]
    )
  })
})
