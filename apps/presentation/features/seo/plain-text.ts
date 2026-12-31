import type {
  RichTextDocumentNode,
  RichTextDocumentResponse,
} from '@core/contracts/content/rich-text-document'
import { META_DESCRIPTION_MAX_LENGTH } from '@config/constants'

const isInline = ({ nodeType }: RichTextDocumentNode) =>
  nodeType === 'text' || nodeType === 'hyperlink'

/** The node's text; blocks are set apart by a space, inline text is joined as written. */
function toPlainText({ value, content = [] }: RichTextDocumentNode): string {
  return (
    value ?? content.map(toPlainText).join(content.every(isInline) ? '' : ' ')
  )
}

/**
 * Plain-text description capped at `maxLength`, cut on a word boundary and
 * suffixed with an ellipsis. Returns undefined for empty input so callers can
 * fall back to the inherited site description instead of emitting an empty tag.
 */
export function buildMetaDescription(
  document: RichTextDocumentResponse | undefined,
  maxLength: number = META_DESCRIPTION_MAX_LENGTH
): string | undefined {
  const text = document ? toPlainText(document).replace(/\s+/g, ' ').trim() : ''
  if (!text) {
    return undefined
  }
  if (text.length <= maxLength) {
    return text
  }
  const truncated = text.slice(0, Math.max(maxLength - 1, 1))
  const lastSpace = truncated.lastIndexOf(' ')
  return `${(lastSpace > 0 ? truncated.slice(0, lastSpace) : truncated).trimEnd()}…`
}
