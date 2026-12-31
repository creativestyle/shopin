/**
 * @jest-environment node
 */
import { getBffCacheOptions } from '@/lib/bff/bff-cache-options'
import { HttpError } from '@/lib/error-utils'
import { ContentService } from '../lib/content-service'

describe('ContentService.getContentPage', () => {
  it("sends Next.js's encoded segment encoded once more", async () => {
    const fetch = jest.fn(async () =>
      Response.json({ slug: 'x', breadcrumb: [], components: [] })
    )
    const service = new ContentService({ fetch })
    await service.getContentPage('%C3%BCber-uns', getBffCacheOptions())
    expect(fetch).toHaveBeenCalledWith(
      '/content/page/%25C3%25BCber-uns',
      expect.anything()
    )
  })

  it('passes on the 404 the BFF answers for a malformed slug', async () => {
    const fetch = jest.fn(async () => new Response(null, { status: 404 }))
    const service = new ContentService({ fetch })
    const error = await service
      .getContentPage('%FF', getBffCacheOptions())
      .catch((e) => e)
    expect(HttpError.hasStatusCode(error, 404)).toBe(true)
  })
})
