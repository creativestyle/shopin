import type {
  RichTextDocumentNode,
  RichTextEmbeddedAssetBlockNode,
  RichTextHyperlinkNode,
} from '@core/contracts/content/rich-text-document'

export function isEmbeddedAssetBlock(
  node: RichTextDocumentNode
): node is RichTextEmbeddedAssetBlockNode {
  return node.nodeType === 'embedded-asset-block'
}

export function isHyperlink(
  node: RichTextDocumentNode
): node is RichTextHyperlinkNode {
  return node.nodeType === 'hyperlink'
}

export function getTextContent(node: RichTextDocumentNode): string {
  if (node.nodeType === 'text' && node.value) {
    return node.value
  }
  if (node.content) {
    return node.content.map(getTextContent).join('')
  }
  return ''
}

export function getLinkHref(node: RichTextDocumentNode): string | undefined {
  return isHyperlink(node) ? node.data?.url : undefined
}
