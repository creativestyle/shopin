import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { LayoutService, LayoutFooterQuery } from '..'

type FooterEntry = Record<string, unknown>

function createService(footer: FooterEntry | null) {
  const request = mock.fn((query: unknown) =>
    query === LayoutFooterQuery
      ? Promise.resolve({ footerCollection: { items: footer ? [footer] : [] } })
      : Promise.reject(new Error('Unexpected query'))
  )
  return new LayoutService({ request } as never)
}

async function getFooter(footer: FooterEntry | null) {
  return createService(footer).getFooter('en-US')
}

/** The value without its undefined properties, which the mapper leaves on optional fields: the comparison Jest's toEqual made. */
function defined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function section(title: string | null, links: FooterEntry[]) {
  return { title, linksCollection: { items: links } }
}

function sections(...items: ReturnType<typeof section>[]) {
  return { footerLinksCollection: { items } }
}

describe('ContentfulLayoutService footer', () => {
  it('returns null when there is no footer entry', async () => {
    assert.equal(await getFooter(null), null)
  })

  it('maps a linked page slug to an unprefixed path', async () => {
    const footer = await getFooter(
      sections(
        section('Shop', [{ label: 'About', linkedPage: { slug: 'about' } }])
      )
    )
    assert.equal(footer?.sections[0]?.links[0]?.url, '/about')
  })

  it('strips leading slashes from a linked page slug', async () => {
    const footer = await getFooter(
      sections(
        section('Shop', [{ label: 'About', linkedPage: { slug: '//about' } }])
      )
    )
    assert.equal(footer?.sections[0]?.links[0]?.url, '/about')
  })

  it('uses the url as label and drops links with neither', async () => {
    const footer = await getFooter(
      sections(
        section('Shop', [
          { url: 'https://example.com' },
          { label: '  ', url: null },
        ])
      )
    )
    assert.deepEqual(defined(footer?.sections[0]?.links), [
      { label: 'https://example.com', url: 'https://example.com' },
    ])
  })

  it('keeps an empty section title empty', async () => {
    const footer = await getFooter(
      sections(section(null, [{ label: 'About', url: '/about' }]))
    )
    assert.equal(footer?.sections[0]?.title, '')
  })

  it('drops sections with neither a title nor a link', async () => {
    const footer = await getFooter(
      sections(
        section(null, [{ label: null, url: null }]),
        section('', []),
        section('Shop', [])
      )
    )
    assert.deepEqual(footer?.sections, [{ title: 'Shop', links: [] }])
  })

  it('leaves out the fallback titles', async () => {
    const footer = await getFooter({
      paymentMethodsList: 'Visa\nPayPal',
      customerServicePhone: '+49 30 123456789',
    })
    assert.deepEqual(footer?.paymentMethods, {
      title: '',
      methods: ['Visa', 'PayPal'],
    })
    assert.equal(footer?.customerService?.title, '')
  })

  it('leaves contactUs undefined when the contact link has no label or url', async () => {
    const footer = await getFooter({
      customerServiceTitle: 'Customer service',
      customerServiceHours: 'Mon–Fri',
      customerServiceContactUs: { label: null, url: null },
    })
    assert.deepEqual(defined(footer?.customerService), {
      title: 'Customer service',
      hours: 'Mon–Fri',
    })
  })

  it('omits customer service when it has only a title', async () => {
    const footer = await getFooter({ customerServiceTitle: 'Customer service' })
    assert.equal(footer?.customerService, undefined)
  })

  it('maps the newsletter sign-up to its linked page as an unprefixed path', async () => {
    const footer = await getFooter({
      newsletterTitle: 'Newsletter',
      newsletterSignUpLink: {
        label: 'Sign up',
        url: '/newsletter-fallback',
        linkedPage: { slug: 'newsletter' },
      },
    })
    assert.deepEqual(defined(footer?.newsletter?.signUp), {
      label: 'Sign up',
      url: '/newsletter',
    })
  })

  it('keeps the url, target and aria label of an external newsletter sign-up', async () => {
    const footer = await getFooter({
      newsletterTitle: 'Newsletter',
      newsletterSignUpLink: {
        label: 'Sign up',
        url: 'https://example.com/newsletter',
        target: '_blank',
        ariaLabel: 'Sign up for the newsletter',
      },
    })
    assert.deepEqual(defined(footer?.newsletter?.signUp), {
      label: 'Sign up',
      url: 'https://example.com/newsletter',
      target: '_blank',
      ariaLabel: 'Sign up for the newsletter',
    })
  })

  it('leaves out a newsletter sign-up without a destination', async () => {
    for (const newsletterSignUpLink of [
      { label: 'Sign up' },
      { label: 'Sign up', url: '#' },
      { label: 'Sign up', url: '  ', linkedPage: { slug: null } },
      null,
    ]) {
      const footer = await getFooter({
        newsletterTitle: 'Newsletter',
        newsletterSignUpLink,
      })
      assert.equal(footer?.newsletter?.title, 'Newsletter')
      assert.equal(footer?.newsletter?.signUp, undefined)
    }
  })

  it('keeps customer service without a title when it has a phone and hours', async () => {
    const footer = await getFooter({
      customerServicePhone: '+49 30 123456789',
      customerServiceHours: 'Mon–Fri',
    })
    assert.deepEqual(defined(footer?.customerService), {
      title: '',
      phone: '+49 30 123456789',
      hours: 'Mon–Fri',
    })
  })
})
