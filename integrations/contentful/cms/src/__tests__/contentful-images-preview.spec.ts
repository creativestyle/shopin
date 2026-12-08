import { images } from '../images'
import { preview } from '../preview'

const ASSET = 'https://images.ctfassets.net/space/asset/photo.jpg'

const [api] = images

function load(src: string, width: number, quality?: number): string {
  if (!api?.loader) {
    throw new Error('the Images API source has no loader')
  }
  return api.loader({ src, width, quality })
}

describe('Contentful images', () => {
  it('serves the Contentful Images API host', () => {
    expect(images.map((s) => s.hosts)).toEqual([['images.ctfassets.net']])
  })

  it('asks the Images API for the width, quality 80 and WebP', () => {
    expect(load(ASSET, 640)).toBe(`${ASSET}?w=640&q=80&fm=webp`)
  })

  it('passes the requested quality and rounds the width', () => {
    expect(load(ASSET, 639.6, 50)).toBe(`${ASSET}?w=640&q=50&fm=webp`)
  })

  it('appends to an existing query string', () => {
    expect(load(`${ASSET}?fit=fill`, 320)).toBe(
      `${ASSET}?fit=fill&w=320&q=80&fm=webp`
    )
  })
})

describe('Contentful preview', () => {
  it('lets the Contentful web app frame the preview, read as ?secret=&slug=&locale=', () => {
    expect(preview({})).toEqual({ origins: ['https://app.contentful.com'] })
  })
})
