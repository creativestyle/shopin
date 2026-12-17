/**
 * Homepage migration: attach images to teaser entries and page ogImage.
 */
import type { PlainClientAPI } from 'contentful-management'
import type { EntryProps } from 'contentful-management'
import { LOCALES, DEFAULT_LOCALE } from '../../lib/constants'
import { getEntryLinkIds, getLocalizedStrings } from '../../lib/links'
import { attachImageToEntry } from '../../lib/page-teasers'

function getContentTypeId(entry: EntryProps): string | undefined {
  const sys = entry.sys?.contentType?.sys as { id?: string } | undefined
  return sys?.id
}

export async function attachImagesToMainTeasers(
  client: PlainClientAPI,
  components: EntryProps[],
  nextUrl: () => string
) {
  for (const entry of components) {
    const ct = getContentTypeId(entry)
    if (ct === 'teaserBanner') {
      await attachImageToEntry(
        client,
        entry.sys.id,
        'backgroundImage',
        [...LOCALES],
        {
          title: 'Banner hero',
          url: nextUrl(),
          fileName: `teaser-${entry.sys.id}.jpg`,
        }
      )
    } else if (ct === 'teaserHero') {
      await attachImageToEntry(
        client,
        entry.sys.id,
        'backgroundImage',
        [...LOCALES],
        {
          title: getLocalizedStrings(entry, 'headline', 'Hero'),
          url: nextUrl(),
          fileName: `teaser-${entry.sys.id}.jpg`,
        }
      )
    } else if (ct === 'teaserImage') {
      await attachImageToEntry(client, entry.sys.id, 'image', [...LOCALES], {
        title: getLocalizedStrings(entry, 'title', 'Teaser image'),
        url: nextUrl(),
        fileName: `teaser-${entry.sys.id}.jpg`,
      })
    } else if (ct === 'teaserSection') {
      await attachImageToEntry(client, entry.sys.id, 'image', [...LOCALES], {
        title: getLocalizedStrings(entry, 'headline', 'Section image'),
        url: nextUrl(),
        fileName: `teaser-${entry.sys.id}.jpg`,
      })
    } else if (ct === 'teaserRegular') {
      await attachImageToEntry(client, entry.sys.id, 'image', [...LOCALES], {
        title: getLocalizedStrings(entry, 'headline', 'Regular teaser'),
        url: nextUrl(),
        fileName: `teaser-${entry.sys.id}.jpg`,
      })
    }
  }
}

export async function attachImagesToCarouselAndSliderItems(
  client: PlainClientAPI,
  components: EntryProps[],
  nextUrl: () => string
) {
  const ids: string[] = []
  for (const entry of components) {
    const ct = getContentTypeId(entry)
    if (ct === 'teaserCarousel') {
      ids.push(...getEntryLinkIds(entry, 'carouselItems', DEFAULT_LOCALE))
    } else if (ct === 'teaserSlider') {
      ids.push(...getEntryLinkIds(entry, 'slides', DEFAULT_LOCALE))
    }
  }
  if (ids.length === 0) {
    return
  }
  const res = await client.entry.getMany({
    query: { 'sys.id[in]': ids.join(','), 'limit': 100 },
  })
  for (const item of res.items ?? []) {
    await attachImageToEntry(client, item.sys.id, 'image', [...LOCALES], {
      title: getLocalizedStrings(item, 'caption', 'Carousel image'),
      url: nextUrl(),
      fileName: `teaser-${item.sys.id}.jpg`,
    })
  }
}
