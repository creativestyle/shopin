import { imageHosts, imageLoaderFor } from '../image-loader'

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

describe('imageLoaderFor', () => {
  it('picks the loader of the integration that hosts the image', () => {
    expect(imageLoaderFor('https://cdn.example.com/a.jpg')).toBe(mockCdn)
    expect(imageLoaderFor('https://assets.example/b.png')).toBe(mockCms)
  })

  it('matches a subdomain and a protocol-relative URL', () => {
    expect(imageLoaderFor('https://eu.cdn.example.com/a.jpg')).toBe(mockCdn)
    expect(imageLoaderFor('//images.cms.example/a.jpg')).toBe(mockCms)
  })

  it('loads an image on an undeclared or look-alike host as given', () => {
    for (const src of [
      'https://other.example/a.jpg?v=2',
      'https://evilcdn.example.com/a.jpg',
    ]) {
      expect(imageLoaderFor(src)?.({ src, width: 640 })).toBe(src)
    }
  })

  it("leaves a local path or nothing to Next's optimizer", () => {
    expect(imageLoaderFor('/images/placeholder.svg')).toBeUndefined()
    expect(imageLoaderFor('')).toBeUndefined()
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
