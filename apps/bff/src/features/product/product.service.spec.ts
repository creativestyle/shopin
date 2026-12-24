import { Logger } from '@nestjs/common'
import { ProductService } from '../product/product.service'

class MockDataSourceFactory {
  getServices = jest.fn()
}

const image = { type: 'image', src: '/a.jpg', alt: 'Front' }
const video = {
  type: 'video',
  src: '/clip.webm',
  poster: '/clip.svg',
  alt: 'The bike in motion',
}
const spin = { type: 'spin', frames: ['/1.svg', '/2.svg'], alt: 'The bike' }
const cmsImage = { type: 'image', src: '/cms.jpg', alt: 'On the street' }

describe('ProductService', () => {
  let service: ProductService
  let factory: MockDataSourceFactory
  let getProduct: jest.Mock
  let getProductMedia: jest.Mock

  beforeEach(() => {
    factory = new MockDataSourceFactory()
    service = new ProductService(factory as unknown as never, {
      getCurrentLanguage: () => 'de-DE',
    })
    getProduct = jest.fn().mockResolvedValue({
      product: { id: 'p1', gallery: { media: [image, video, spin] } },
      breadcrumb: [{ label: 'Home', path: '/' }],
      seo: { metaTitle: 'Product title' },
    })
    getProductMedia = jest.fn().mockResolvedValue([])
    factory.getServices.mockReturnValue({
      productService: { getProduct },
      productMediaService: { getProductMedia },
    })
  })

  it('getProductPage composes page response from product', async () => {
    const r = await service.getProductPage('p1')
    expect(getProduct).toHaveBeenCalledWith('p1', undefined)
    expect(r).toStrictEqual({
      product: { id: 'p1', gallery: { media: [image, video, spin] } },
      breadcrumb: [{ label: 'Home', path: '/' }],
      seo: { metaTitle: 'Product title' },
    })
  })

  it("adds the media the CMS links to the product after the commerce's, in the CMS's order", async () => {
    getProductMedia.mockResolvedValue([cmsImage, video])

    const { product } = await service.getProductPage('p1', '2')

    expect(getProductMedia).toHaveBeenCalledWith('p1', 'de-DE')
    expect(product.gallery.media).toStrictEqual([
      image,
      video,
      spin,
      cmsImage,
      video,
    ])
  })

  it('leaves out an item of an unknown type, from the commerce or the CMS, and logs it with the product', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    getProduct.mockResolvedValue({
      product: {
        id: 'p1',
        gallery: { media: [image, { type: 'model', src: '/bike.glb' }] },
      },
      breadcrumb: [],
    })
    getProductMedia.mockResolvedValue([
      { type: 'document', src: '/care.pdf' },
      cmsImage,
    ])

    const { product } = await service.getProductPage('p1')

    expect(product.gallery.media).toStrictEqual([image, cmsImage])
    expect(warn).toHaveBeenCalledWith(
      { productId: 'p1', type: 'model' },
      'Gallery item left out: not a valid image, video or 360° view'
    )
    warn.mockRestore()
  })

  it('leaves out an invalid item of a known type, such as a 360° view of one frame', async () => {
    getProductMedia.mockResolvedValue([
      { type: 'spin', frames: ['/1.svg'], alt: 'The bike' },
    ])

    const { product } = await service.getProductPage('p1')

    expect(product.gallery.media).toStrictEqual([image, video, spin])
  })

  it('shows the commerce media when the CMS fails', async () => {
    getProductMedia.mockRejectedValue(new Error('CMS down'))

    const { product } = await service.getProductPage('p1')

    expect(product.gallery.media).toStrictEqual([image, video, spin])
  })
})
