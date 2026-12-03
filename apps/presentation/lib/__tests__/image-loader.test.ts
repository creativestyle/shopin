import { hasRemoteMatch } from 'next/dist/shared/lib/match-remote-pattern'
import { imageHosts, imageProps, optimizerPatterns } from '../image-loader'

// function declarations: hoisted above the jest.mock factory that uses them
function mockCdn() {
  return 'cdn'
}
function mockCms() {
  return 'cms'
}

// Stands in for what setup writes from the shop config: the integrations that serve images
jest.mock('@/lib/images.generated', () => ({
  imageSources: [
    { hosts: ['cdn.example.com'], loader: mockCdn },
    { hosts: ['images.cms.example', 'assets.example'], loader: mockCms },
    // declares a host another integration already serves: listed once, the first one's loader wins
    { hosts: ['cdn.example.com'], loader: () => 'other' },
    // plain storage without a loader: Next's optimizer sizes its images
    {
      hosts: ['storage.googleapis.com'],
      pathname: '/merchant-center-europe/sample-data/**',
    },
    { hosts: ['plain.example'] },
  ],
}))

const SAMPLE =
  'https://storage.googleapis.com/merchant-center-europe/sample-data/b2c-lifestyle/Glam_Armchair-1.1.jpeg'

describe('imageProps', () => {
  it('gives the loader of the integration that hosts the image', () => {
    expect(imageProps('https://cdn.example.com/a.jpg')).toEqual({
      loader: mockCdn,
    })
    expect(imageProps('https://assets.example/b.png')).toEqual({
      loader: mockCms,
    })
  })

  it('matches a subdomain and a protocol-relative URL', () => {
    expect(imageProps('https://eu.cdn.example.com/a.jpg')).toEqual({
      loader: mockCdn,
    })
    expect(imageProps('//images.cms.example/a.jpg')).toEqual({
      loader: mockCms,
    })
  })

  it('loads an image on an undeclared or look-alike host unoptimised', () => {
    for (const src of [
      'https://other.example/a.jpg?v=2',
      'https://evilcdn.example.com/a.jpg',
    ]) {
      expect(imageProps(src)).toEqual({ unoptimized: true })
    }
  })

  it("leaves a host without a loader to Next's optimizer", () => {
    expect(imageProps(SAMPLE)).toEqual({})
    expect(imageProps('https://plain.example/a.jpg')).toEqual({})
  })

  it('loads an image on a subdomain of a host without a loader unoptimised', () => {
    for (const src of [
      'https://eu.plain.example/a.jpg',
      'https://x.storage.googleapis.com/merchant-center-europe/sample-data/a.jpg',
    ]) {
      expect(imageProps(src)).toEqual({ unoptimized: true })
    }
  })

  it('loads an image outside the paths of a host without a loader unoptimised', () => {
    expect(
      imageProps('https://storage.googleapis.com/other-bucket/a.jpg')
    ).toEqual({ unoptimized: true })
    expect(imageProps('http://plain.example/a.jpg')).toEqual({
      unoptimized: true,
    })
  })

  it("leaves to Next's optimizer exactly the URLs its remotePatterns accept", () => {
    for (const src of [
      SAMPLE,
      'https://storage.googleapis.com/other-bucket/a.jpg',
      'https://storage.googleapis.com/merchant-center-other/sample-data/a.jpg',
      'https://x.storage.googleapis.com/merchant-center-europe/sample-data/a.jpg',
      'https://cdn.example.com/a.jpg',
      'https://plain.example/a.jpg',
      'https://eu.plain.example/a.jpg',
      'http://plain.example/a.jpg',
    ]) {
      expect([src, Object.keys(imageProps(src)).length === 0]).toEqual([
        src,
        hasRemoteMatch([], optimizerPatterns, new URL(src)),
      ])
    }
  })

  it("leaves a local path or nothing to Next's optimizer", () => {
    expect(imageProps('/images/placeholder.svg')).toEqual({})
    expect(imageProps('')).toEqual({})
  })
})

describe('optimizerPatterns', () => {
  it("allows Next's optimizer exactly the hosts without a loader, no subdomain, within their paths", () => {
    expect(optimizerPatterns).toEqual([
      {
        protocol: 'https',
        hostname: 'storage.googleapis.com',
        pathname: '/merchant-center-europe/sample-data/**',
      },
      { protocol: 'https', hostname: 'plain.example', pathname: '/**' },
    ])
    expect(optimizerPatterns.map((p) => p.hostname).join()).not.toContain('*')
  })
})

describe('imageHosts', () => {
  it('lists every host with a loader once (the browser never loads the others)', () => {
    expect(imageHosts).toEqual([
      'cdn.example.com',
      'images.cms.example',
      'assets.example',
    ])
  })
})
