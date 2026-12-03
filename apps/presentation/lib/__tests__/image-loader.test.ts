import { imageHosts, imageProps } from '../image-loader'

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
  ],
}))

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

  it("leaves a local path or nothing to Next's optimizer", () => {
    expect(imageProps('/images/placeholder.svg')).toEqual({})
    expect(imageProps('')).toEqual({})
  })
})

describe('imageHosts', () => {
  it('lists every configured image host once', () => {
    expect(imageHosts).toEqual([
      'cdn.example.com',
      'images.cms.example',
      'assets.example',
    ])
  })
})
