import {
  RICH_TEXT_MARK_TYPES,
  RICH_TEXT_NODE_TYPES,
  RichTextDocumentResponseSchema,
  type RichTextDocumentResponse,
} from '@core/contracts/content/rich-text-document'
import {
  ContentfulRefSchema,
  LinkNodeDataSchema,
  RichTextNodeSchema,
  type RichTextNode,
  type RichTextLinks,
} from '../../schemas/rich-text'
import { toSafeUrl } from '../../helpers/to-safe-url'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LINK_NODE_TYPES = [
  'hyperlink',
  'entry-hyperlink',
  'asset-hyperlink',
] as const
const LINK_NODE_TYPE_SET = new Set<string>(LINK_NODE_TYPES)

const ASSET_NODE_TYPES = ['embedded-asset-block', 'asset-hyperlink'] as const
const ASSET_NODE_TYPE_SET = new Set<string>(ASSET_NODE_TYPES)

// ---------------------------------------------------------------------------
// Recursion
// ---------------------------------------------------------------------------

function mapNodes(
  node: RichTextNode,
  transform: (node: RichTextNode) => RichTextNode
): RichTextNode {
  const out = transform(node)
  if (out.content?.length) {
    return {
      ...out,
      content: out.content.map((child) => mapNodes(child, transform)),
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Asset and entry resolution
// ---------------------------------------------------------------------------

function buildAssetIdToUrlMap(
  links: RichTextLinks | undefined
): Map<string, { url: string; alt: string }> {
  const map = new Map<string, { url: string; alt: string }>()
  const blocks = links?.assets?.block ?? []
  const hyperlinks = links?.assets?.hyperlink ?? []

  for (const asset of blocks) {
    const id = asset.sys?.id
    if (id && asset.url) {
      const alt = (asset.title ?? asset.description ?? '').trim() || ''
      map.set(id, { url: asset.url, alt })
    }
  }
  for (const asset of hyperlinks) {
    const id = asset.sys?.id
    if (id && asset.url && !map.has(id)) {
      const alt = (asset.title ?? asset.description ?? '').trim() || ''
      map.set(id, { url: asset.url, alt })
    }
  }
  return map
}

function buildEntryIdToUrlMap(
  links: RichTextLinks | undefined
): Map<string, string> {
  const map = new Map<string, string>()
  for (const entry of links?.entries?.hyperlink ?? []) {
    const id = entry.sys?.id
    if (id && entry.url) {
      map.set(id, entry.url)
    }
  }
  return map
}

function getTargetId(node: RichTextNode): string | undefined {
  const result = ContentfulRefSchema.safeParse(node.data?.target)
  return result.success ? result.data?.sys?.id : undefined
}

function getNormalizedNodeType(node: RichTextNode): string {
  return (node.nodeType ?? '').toString().toLowerCase()
}

function injectAssetUrls(
  node: RichTextNode,
  idToAsset: Map<string, { url: string; alt: string }>
): RichTextNode {
  const nodeType = getNormalizedNodeType(node)
  if (!ASSET_NODE_TYPE_SET.has(nodeType)) {
    return node
  }
  const assetId = getTargetId(node)
  const asset = assetId ? idToAsset.get(assetId) : undefined
  if (nodeType === 'embedded-asset-block') {
    const url = asset?.url ?? ''
    const alt = asset?.alt ?? ''
    return {
      ...node,
      data: { ...node.data, url, alt },
    }
  }
  if (!asset) {
    return node
  }
  return {
    ...node,
    data: { ...node.data, url: asset.url, alt: asset.alt },
  }
}

function injectEntryUrls(
  node: RichTextNode,
  idToUrl: Map<string, string>
): RichTextNode {
  if (getNormalizedNodeType(node) !== 'entry-hyperlink') {
    return node
  }
  const entryId = getTargetId(node)
  const url = entryId ? idToUrl.get(entryId) : undefined
  if (!url) {
    return node
  }
  return { ...node, data: { ...node.data, url } }
}

// ---------------------------------------------------------------------------
// Link normalization
// ---------------------------------------------------------------------------

function getNodeTextContent(node: RichTextNode): string {
  if (node.nodeType === 'text' && node.value) {
    return node.value
  }
  return (node.content ?? []).map(getNodeTextContent).join('')
}

const LINK_SOURCE_KEYS = new Set(['target', 'uri', 'url'])

function dataWithoutLinkSource<T extends Record<string, unknown>>(
  data: T
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(data).filter(([key]) => !LINK_SOURCE_KEYS.has(key))
  )
}

// Unresolved or unsafe links become a hyperlink without url
function normalizeLinkNode(node: RichTextNode): RichTextNode {
  const nodeType = getNormalizedNodeType(node)
  if (!LINK_NODE_TYPE_SET.has(nodeType)) {
    return node
  }
  const data = LinkNodeDataSchema.parse(node.data ?? {})
  const url = toSafeUrl(data.url ?? data.uri)
  const label =
    getNodeTextContent(node) ||
    (nodeType === 'asset-hyperlink' ? (data.alt ?? '') : '')
  return {
    ...node,
    nodeType: 'hyperlink',
    data: {
      ...dataWithoutLinkSource(data),
      label,
      ...(url && { url }),
    },
  }
}

// ---------------------------------------------------------------------------
// Into the neutral format
// ---------------------------------------------------------------------------

const NODE_TYPES = new Set<string>(RICH_TEXT_NODE_TYPES)
const MARK_TYPES = new Set<string>(RICH_TEXT_MARK_TYPES)

// A node without a neutral equivalent (embedded entries, …) is unwrapped to its children; an unknown mark is
// dropped; an embedded asset keeps only its url and alt
function toNeutral(node: RichTextNode): RichTextNode[] {
  const nodeType = getNormalizedNodeType(node)
  const content = node.content?.flatMap(toNeutral)
  if (!NODE_TYPES.has(nodeType)) {
    return content ?? []
  }
  const marks = node.marks?.filter((m) =>
    MARK_TYPES.has(String((m as { type?: unknown })?.type))
  )
  const data =
    nodeType === 'embedded-asset-block'
      ? { url: node.data?.url ?? '', alt: node.data?.alt ?? '' }
      : node.data
  return [
    {
      ...node,
      nodeType,
      ...(content && { content }),
      ...(marks && { marks }),
      ...(data && { data }),
    },
  ]
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Maps a Contentful rich text field (its `json` and resolved `links`) into SHOPin's neutral rich text: entry and
 * asset references resolved to urls, links normalized, Contentful-only nodes and marks removed. Undefined when the
 * field is not a rich text document.
 */
export function mapRichText(
  json: unknown,
  links: RichTextLinks | undefined
): RichTextDocumentResponse | undefined {
  const parsed = RichTextNodeSchema.safeParse(json)
  if (!parsed.success) {
    return undefined
  }
  const idToAsset = buildAssetIdToUrlMap(links)
  const idToEntryUrl = buildEntryIdToUrlMap(links)
  const resolved = mapNodes(parsed.data, (node) =>
    normalizeLinkNode(
      injectEntryUrls(injectAssetUrls(node, idToAsset), idToEntryUrl)
    )
  )
  const [root] = toNeutral(resolved)
  return root?.nodeType === 'document'
    ? RichTextDocumentResponseSchema.safeParse(root).data
    : undefined
}
