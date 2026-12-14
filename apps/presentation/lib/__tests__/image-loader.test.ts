import type * as ImageLoaderModule from '../image-loader'

// function declarations: hoisted above the jest.mock factory that uses them
function mockShop() {
  return 'shop'
}
function mockCms() {
  return 'cms'
}

// Stands in for what setup writes from the shop config: the integrations that serve images
jest.mock('@/lib/images.generated', () => ({
  imageSources: [
    { hosts: ['img.shop.example'], loader: mockShop },
    { hosts: ['images.cms.example', 'assets.cms.example'], loader: mockCms },
    // declares a host another integration already serves: listed once, the first one's loader wins
    { hosts: ['img.shop.example'], loader: () => 'other' },
    // a bare domain: its subdomains are the image hosts
    { hosts: ['vendor.example'], loader: mockCms },
  ],
}))

const CLOUDINARY = 'https://res.cloudinary.com/demo/image/fetch/w_{width}/{url}'
const CLOUDFLARE = 'https://img.example/cdn-cgi/image/width={width}/{url}'
const ALLOWED = 'storage.googleapis.com, Media.Example'

/** image-loader as loaded with these image CDN variables (it reads them once, at load). */
function load(cdnUrl?: string, cdnHosts?: string): typeof ImageLoaderModule {
  const saved = { ...process.env }
  process.env.NEXT_PUBLIC_IMAGE_CDN_URL = cdnUrl ?? ''
  process.env.NEXT_PUBLIC_IMAGE_CDN_HOSTS = cdnHosts ?? ''
  try {
    let loaded: typeof ImageLoaderModule | undefined
    jest.isolateModules(() => {
      loaded = require('../image-loader') as typeof ImageLoaderModule
    })
    return loaded!
  } finally {
    process.env = saved
  }
}

/** The URL next/image asks for: the loader's at `width`, or `src` itself. */
function urlAt(
  props: ReturnType<typeof ImageLoaderModule.imageProps>,
  src: string,
  width: number
) {
  return 'loader' in props ? props.loader({ src, width }) : src
}

describe('imageProps', () => {
  const { imageProps } = load()

  it('gives the loader of the integration that hosts the image', () => {
    expect(imageProps('https://img.shop.example/a.jpg')).toEqual({
      loader: mockShop,
    })
    expect(imageProps('https://assets.cms.example/b.png')).toEqual({
      loader: mockCms,
    })
  })

  it('matches a subdomain and a protocol-relative URL', () => {
    expect(imageProps('https://eu.img.shop.example/a.jpg')).toEqual({
      loader: mockShop,
    })
    expect(imageProps('//images.cms.example/a.jpg')).toEqual({
      loader: mockCms,
    })
    expect(imageProps('https://images.eu.vendor.example/a.jpg')).toEqual({
      loader: mockCms,
    })
  })

  it('without an image CDN, loads an image on any other host unoptimised', () => {
    for (const src of [
      'https://other.example/a.jpg?v=2',
      'https://evilimg.shop.example/a.jpg',
      'https://storage.googleapis.com/merchant-center-europe/sample-data/a.jpg',
    ]) {
      expect(imageProps(src)).toEqual({ unoptimized: true })
    }
  })

  it("leaves a local path or nothing to Next's optimizer", () => {
    expect(imageProps('/images/placeholder.svg')).toEqual({})
    expect(imageProps('')).toEqual({})
  })
})

describe('imageProps with an image CDN', () => {
  const SRC = 'https://storage.googleapis.com/bucket/shirt.jpg?v=2'

  it.each([
    [CLOUDINARY, `https://res.cloudinary.com/demo/image/fetch/w_640/${SRC}`],
    [CLOUDFLARE, `https://img.example/cdn-cgi/image/width=640/${SRC}`],
  ])(
    'resizes an allowed host through %s at the requested width',
    (pattern, expected) => {
      expect(urlAt(load(pattern, ALLOWED).imageProps(SRC), SRC, 640)).toBe(
        expected
      )
    }
  )

  it('keeps the integration loader for the hosts an integration declares', () => {
    expect(
      load(CLOUDINARY, 'img.shop.example').imageProps(
        'https://img.shop.example/a.jpg'
      )
    ).toEqual({
      loader: mockShop,
    })
  })

  it('puts a source holding $& or $1 into the CDN URL as it is', () => {
    const src = 'https://media.example/a$&b$1.jpg'
    expect(urlAt(load(CLOUDINARY, ALLOWED).imageProps(src), src, 100)).toBe(
      `https://res.cloudinary.com/demo/image/fetch/w_100/${src}`
    )
  })

  it('gives no CDN URL for a source outside the allowed hosts', () => {
    const { imageProps } = load(CLOUDINARY, ALLOWED)
    for (const src of [
      'https://other.example/a.jpg',
      // a subdomain of an allowed host: on shared storage it belongs to anyone
      'https://evil.storage.googleapis.com/a.jpg',
      'https://media.example.evil.test/a.jpg',
      'http://media.example/a.jpg',
      '//media.example/a.jpg',
      'https://user@media.example/a.jpg',
      'https://:pw@media.example/a.jpg',
      'https://media.example:8443/a.jpg',
    ]) {
      expect([src, imageProps(src)]).toEqual([src, { unoptimized: true }])
    }
  })

  it('gives the CDN the source as the browser resolves it, so dot segments stay inside it', () => {
    for (const src of [
      'https://media.example/../../evil.example/x.jpg',
      'https://media.example/%2e%2e/%2e%2e/evil.example/x.jpg',
      'https://media.example\\../evil.example/x.jpg',
    ]) {
      const cdnUrl = urlAt(load(CLOUDINARY, ALLOWED).imageProps(src), src, 100)
      expect(new URL(cdnUrl).href).toBe(
        'https://res.cloudinary.com/demo/image/fetch/w_100/https://media.example/evil.example/x.jpg'
      )
    }
  })

  it.each([
    [
      'http://res.cloudinary.com/x/w_{width}/{url}',
      ALLOWED,
      'NEXT_PUBLIC_IMAGE_CDN_URL',
    ],
    [
      'https://res.cloudinary.com/x/{url}',
      ALLOWED,
      'NEXT_PUBLIC_IMAGE_CDN_URL',
    ],
    [
      'https://res.cloudinary.com/x/w_{width}/',
      ALLOWED,
      'NEXT_PUBLIC_IMAGE_CDN_URL',
    ],
    [
      'https://res.cloudinary.com/x/w_{width}/{url}/{url}',
      ALLOWED,
      'NEXT_PUBLIC_IMAGE_CDN_URL',
    ],
    [
      'https://res.cloudinary.com/x/w_{width}/h_{width}/{url}',
      ALLOWED,
      'NEXT_PUBLIC_IMAGE_CDN_URL',
    ],
    // not last, or in a query or fragment: a source's own `?…&w=` or `#` would override or cut the width
    [
      'https://cdn.example/{url}?w={width}',
      ALLOWED,
      'NEXT_PUBLIC_IMAGE_CDN_URL',
    ],
    [
      'https://cdn.example/?url={url}&w={width}',
      ALLOWED,
      'NEXT_PUBLIC_IMAGE_CDN_URL',
    ],
    [
      'https://cdn.example/w_{width}#{url}',
      ALLOWED,
      'NEXT_PUBLIC_IMAGE_CDN_URL',
    ],
    ['not a url {width} {url}', ALLOWED, 'NEXT_PUBLIC_IMAGE_CDN_URL'],
    ['', ALLOWED, 'NEXT_PUBLIC_IMAGE_CDN_URL'],
    [CLOUDINARY, '', 'NEXT_PUBLIC_IMAGE_CDN_HOSTS'],
    [CLOUDINARY, 'https://media.example', 'NEXT_PUBLIC_IMAGE_CDN_HOSTS'],
    [CLOUDINARY, 'media.example/images', 'NEXT_PUBLIC_IMAGE_CDN_HOSTS'],
    [CLOUDINARY, 'media.example:8080', 'NEXT_PUBLIC_IMAGE_CDN_HOSTS'],
    [CLOUDINARY, '*.media.example', 'NEXT_PUBLIC_IMAGE_CDN_HOSTS'],
  ])(
    'refuses the pattern %j with hosts %j, naming %s',
    (pattern, hosts, name) => {
      expect(() => load(pattern, hosts)).toThrow(name)
    }
  )
})

describe('imageHosts', () => {
  it('lists every image host once, without a bare domain (its subdomains are the hosts)', () => {
    expect(load().imageHosts).toEqual([
      'img.shop.example',
      'images.cms.example',
      'assets.cms.example',
    ])
  })

  it('adds the image CDN', () => {
    expect(load(CLOUDINARY, ALLOWED).imageHosts).toContain('res.cloudinary.com')
  })
})
