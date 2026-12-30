import type { RichTextDocumentResponse } from '@core/contracts/content/rich-text-document'
import type { RichTextTeaser } from '@core/contracts/content/teaser-rich-text'
import { Card } from '@/components/ui/card'
import { RichText } from '../rich-text'

export function TeaserRichTextBlock({
  teaser,
  richText,
  imagePreload,
}: {
  teaser?: RichTextTeaser
  richText?: RichTextDocumentResponse | null
  imagePreload?: boolean
}) {
  const doc = teaser?.richText ?? richText ?? null
  const title = teaser?.title

  if (!doc?.content?.length) {
    return null
  }

  return (
    <Card
      scheme='gray'
      className='p-4'
    >
      {title && (
        <h2 className='mb-3 text-xl font-semibold text-gray-900'>{title}</h2>
      )}
      <RichText
        document={doc}
        imagePreload={imagePreload}
      />
    </Card>
  )
}
