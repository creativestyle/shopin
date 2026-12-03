import type { RichTextTeaser } from '@core/contracts/content/teaser-rich-text'
import type { TeaserRichTextApiResponse } from '../../schemas/teaser/teaser-rich-text'
import { mapRichText } from './rich-text'

/** Maps Contentful TeaserRichText entry to contract RichTextTeaser. */
export function mapTeaserRichText(
  entry: TeaserRichTextApiResponse
): RichTextTeaser {
  return {
    type: 'richText',
    title: entry.title ?? undefined,
    richText:
      entry.richText?.json != null
        ? mapRichText(entry.richText.json, entry.richText.links ?? undefined)
        : undefined,
  }
}
