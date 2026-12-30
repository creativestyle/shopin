import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mapVariantToGallery } from '../mappers/gallery'
import type { AssetApiResponse } from '../schemas/asset'

const CDN = 'https://media.example.com'

const asset = (
  name: string,
  sources: [file: string, contentType?: string][],
  tags?: string[]
): AssetApiResponse => ({
  name: { 'en-US': name, 'de-DE': `${name} (de)` },
  sources: sources.map(([file, contentType]) => ({
    uri: `${CDN}/${file}`,
    ...(contentType && { contentType }),
  })),
  ...(tags && { tags }),
})

const gallery = (assets: AssetApiResponse[], language = 'en-US') =>
  mapVariantToGallery(
    {
      id: 1,
      images: [{ url: `${CDN}/front.jpg`, label: 'Front' }],
      assets,
    },
    language,
    'Bike'
  ).media

describe('commercetools gallery', () => {
  it("shows the variant's images, then its video and 360° view in their order", () => {
    assert.deepEqual(
      gallery([
        asset('Bike in motion', [
          ['ride.mp4', 'video/mp4'],
          ['ride.jpg', 'image/jpeg'],
          ['ride.vtt', 'text/vtt'],
        ]),
        asset(
          'Bike all around',
          [
            ['spin-1.jpg', 'image/jpeg'],
            ['spin-2.jpg', 'image/jpeg'],
            ['spin-3.jpg', 'image/jpeg'],
          ],
          ['360']
        ),
        asset('Bike detail', [['detail.png', 'image/png']]),
      ]),
      [
        { type: 'image', src: `${CDN}/front.jpg`, alt: 'Front' },
        {
          type: 'video',
          src: `${CDN}/ride.mp4`,
          alt: 'Bike in motion',
          poster: `${CDN}/ride.jpg`,
          captionsUrl: `${CDN}/ride.vtt`,
        },
        {
          type: 'spin',
          frames: [
            `${CDN}/spin-1.jpg`,
            `${CDN}/spin-2.jpg`,
            `${CDN}/spin-3.jpg`,
          ],
          alt: 'Bike all around',
        },
        { type: 'image', src: `${CDN}/detail.png`, alt: 'Bike detail' },
      ]
    )
  })

  it('names an asset in the language asked for', () => {
    const [, video] = gallery(
      [asset('Bike in motion', [['ride.mp4', 'video/mp4']])],
      'de-DE'
    )
    assert.equal(video?.alt, 'Bike in motion (de)')
  })

  it('leaves out an asset of an unknown type, and a 360° view of one frame', () => {
    assert.deepEqual(
      gallery([
        asset('Manual', [['manual.pdf', 'application/pdf']]),
        asset('Untyped', [['file.bin']]),
        asset('Too short', [['spin-1.jpg', 'image/jpeg']], ['360']),
      ]),
      [{ type: 'image', src: `${CDN}/front.jpg`, alt: 'Front' }]
    )
  })
})
