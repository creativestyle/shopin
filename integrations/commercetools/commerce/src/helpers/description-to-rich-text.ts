import type {
  RichTextDocumentNode,
  RichTextDocumentResponse,
  RichTextMarkType,
  RichTextNodeType,
} from '@core/contracts/content/rich-text-document'

/** The names of the characters from U+00A0 to U+00FF, in order */
const LATIN_1 =
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr ' +
  'deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest ' +
  'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ' +
  'ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig ' +
  'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml ' +
  'eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'
/** More names, each with its character */
const OTHERS =
  `amp& lt< gt> quot" apos' ndash– mdash— lsquo‘ rsquo’ sbquo‚ ldquo“ rdquo” bdquo„ lsaquo‹ rsaquo› ` +
  'hellip… bull• permil‰ euro€ trade™ OEligŒ oeligœ ScaronŠ scaronš YumlŸ'
/** Named entities common in catalog copy; any other one stays as written. */
const NAMED_ENTITIES = new Map<string, string>([
  ...LATIN_1.split(' ').map(
    (n, i) => [n, String.fromCodePoint(0xa0 + i)] as const
  ),
  ...OTHERS.split(' ').map((n) => [n.slice(0, -1), n.slice(-1)] as const),
  ...['ensp', 'emsp', 'thinsp'].map((n) => [n, ' '] as const),
])
const MAX_CODE_POINT = 0x10ffff

const MARKS = new Map<string, RichTextMarkType>([
  ['strong', 'bold'],
  ['b', 'bold'],
  ['em', 'italic'],
  ['i', 'italic'],
  ['u', 'underline'],
  ['code', 'code'],
])
const CONTAINERS = new Map<string, RichTextNodeType>([
  ['ul', 'unordered-list'],
  ['ol', 'ordered-list'],
  ['li', 'list-item'],
  ['blockquote', 'blockquote'],
])
const LISTS: RichTextNodeType[] = ['unordered-list', 'ordered-list']
/** Deeper lists and quotes are flattened: whoever reads the document recurses into it. */
const MAX_DEPTH = 12

/** Tags that end the paragraph before them; without any, line breaks and leading bullets carry the structure. */
const BLOCKS =
  'p|div|br|pre|section|article|table|tr|td|th|dl|dt|dd|h[1-6]|ul|ol|li|blockquote|hr'
const BLOCK_NAME = new RegExp(`^(?:${BLOCKS})$`)
const BLOCK_TAG = new RegExp(`</?(?:${BLOCKS})(?![\\w:-])[^<>]*>`, 'i')
/**
 * Comments, scripts and styles with their content, then any tag (group 2: `/` of a closing one, group 3: its name).
 * An unclosed one stops at the next `<` or takes the rest, so any input is read in linear time.
 */
const MARKUP =
  /<!--[\s\S]*?(?:-->|$)|<(script|style)(?![\w:-])[^<>]*>[\s\S]*?(?:<\/\1(?![\w:-])[^<>]*>|$)|<(\/?)([a-z][\w:-]*)(?![\w:-])[^<>]*>|<[!?][^<>]*>/gi

function decodeEntities(value: string): string {
  return value.replace(
    /&(#\d+|#x[0-9a-f]+|[a-z][a-z\d]*);/gi,
    (match, entity) => {
      const name = String(entity).toLowerCase()
      if (!name.startsWith('#')) {
        return NAMED_ENTITIES.get(entity) ?? NAMED_ENTITIES.get(name) ?? match
      }
      const codePoint = Number(name.replace(/^#x/, '0x').replace('#', ''))
      // String.fromCodePoint would throw out of range
      return codePoint > MAX_CODE_POINT
        ? match
        : String.fromCodePoint(codePoint)
    }
  )
}

/** The node with its paragraphs and headings trimmed; none when it holds no text. */
function clean(node: RichTextDocumentNode): RichTextDocumentNode[] {
  if (!node.content) {
    return [node]
  }
  let content = node.content.flatMap(clean)
  if (content[0]?.nodeType === 'text') {
    const isFilled = (n: RichTextDocumentNode) => !!n.value?.trim()
    const last = content.findLastIndex(isFilled)
    content = content.slice(content.findIndex(isFilled), last + 1)
    content = content.map((n, i, { length }) => {
      const value = i === 0 ? n.value!.trimStart() : n.value!
      return { ...n, value: i === length - 1 ? value.trimEnd() : value }
    })
  }
  return content.length ? [{ ...node, content }] : []
}

/**
 * A commercetools description or long text attribute, plain text or HTML (the Merchant Center's rich text editor
 * writes HTML), as SHOPin's neutral rich text. The result holds only known nodes and text: no attribute is read, so no
 * link or handler survives, and scripts and styles go with their content. Any other tag goes, its text stays.
 */
export function descriptionToRichText(source = ''): RichTextDocumentResponse {
  const root: RichTextDocumentNode = { nodeType: 'document', content: [] }
  /** The open containers, the document first */
  const stack = [root]
  /** The open paragraph or heading */
  let block: RichTextDocumentNode | undefined
  const openMarks = new Map<RichTextMarkType, number>()

  const top = () => stack.at(-1)!
  const inList = () => LISTS.includes(top().nodeType)
  const append = (node: RichTextDocumentNode) => {
    // A list holds items only
    if (inList() && node.nodeType !== 'list-item') {
      open('list-item')
    }
    top().content!.push(node)
    return node
  }
  const open = (nodeType: RichTextNodeType) => {
    if (stack.length < MAX_DEPTH || nodeType === 'list-item') {
      stack.push(append({ nodeType, content: [] }))
    }
  }
  /** Closes the innermost open container of these types and all it holds, or only (`keep`) what it holds. */
  const close = (types: RichTextNodeType[], keep = false) => {
    const at = stack.findLastIndex((n) => types.includes(n.nodeType))
    stack.length = at < 0 ? stack.length : at + Number(keep)
  }
  const openItem = () => {
    close(LISTS, true)
    if (!inList()) {
      open('unordered-list')
    }
    // The limit may have refused the list
    if (inList()) {
      open('list-item')
    }
  }

  const addText = (raw: string) => {
    const value = decodeEntities(raw).replace(/\s+/g, ' ')
    if (value && (block || value.trim())) {
      block ??= append({ nodeType: 'paragraph', content: [] })
      const marks = [...openMarks].filter(([, n]) => n > 0)
      block.content!.push({
        nodeType: 'text',
        value,
        marks: marks.map(([type]) => ({ type })),
      })
    }
  }
  const addLines = (raw: string) =>
    raw.split(/\r\n?|\n/).forEach((line, i) => {
      block = i > 0 ? undefined : block
      const bullet = block ? null : /^\s*(?:[-*]\s|•)/.exec(line)
      if (bullet) {
        openItem()
        block = append({ nodeType: 'paragraph', content: [] })
      } else if (!block && line.trim()) {
        close(LISTS)
      }
      addText(line.slice(bullet?.[0].length ?? 0))
    })
  const addTag = (name: string, closing: boolean) => {
    const mark = MARKS.get(name)
    const container = CONTAINERS.get(name)
    if (mark) {
      const count = (openMarks.get(mark) ?? 0) + (closing ? -1 : 1)
      openMarks.set(mark, Math.max(count, 0))
    }
    if (!BLOCK_NAME.test(name)) {
      return
    }
    block = undefined
    if (container && closing) {
      close([container])
    } else if (container === 'list-item') {
      openItem()
    } else if (container) {
      open(container)
    } else if (name === 'hr') {
      append({ nodeType: 'hr' })
    } else if (/^h\d$/.test(name) && !closing) {
      // Below the product page's section heading, an h2
      const level = Math.max(Number(name[1]), 3) as 3 | 4 | 5 | 6
      block = append({ nodeType: `heading-${level}`, content: [] })
    }
  }

  const add = BLOCK_TAG.test(source) ? addText : addLines
  let from = 0
  for (const match of source.matchAll(MARKUP)) {
    add(source.slice(from, match.index))
    from = match.index + match[0].length
    if (match[3]) {
      addTag(match[3].toLowerCase(), match[2] === '/')
    }
  }
  add(source.slice(from))
  return clean(root)[0] ?? { ...root, content: [] }
}
