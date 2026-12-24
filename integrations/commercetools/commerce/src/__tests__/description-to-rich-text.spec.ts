import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { RichTextDocumentNode } from '@core/contracts/content/rich-text-document'
import { RichTextDocumentResponseSchema } from '@core/contracts/content/rich-text-document'
import { descriptionToRichText } from '../helpers/description-to-rich-text'

/** A document in short: `type(children)`, text as written, with its marks as `[bold]text` */
function outline({ nodeType, value, marks, content }: RichTextDocumentNode) {
  if (nodeType === 'text') {
    return `${(marks ?? []).map((m) => `[${m.type}]`).join('')}${value}`
  }
  const children: string = (content ?? []).map(outline).join('|')
  return children ? `${nodeType}(${children})` : nodeType
}
function shown(source?: string): string {
  const document = descriptionToRichText(source)
  RichTextDocumentResponseSchema.parse(document)
  return document.content!.map(outline).join(' ')
}

const cases = (table: [name: string, source: string, expected: string][]) => {
  for (const [name, source, expected] of table) {
    it(name, () => assert.equal(shown(source), expected))
  }
}

describe('a description as rich text', () => {
  it('is an empty document without a description, or with a blank one', () => {
    for (const source of [undefined, '', ' \n ', '<ul><li>&nbsp;']) {
      assert.equal(shown(source), '')
    }
  })

  describe('from plain text', () => {
    cases([
      ['is one paragraph', 'A shirt', 'paragraph(A shirt)'],
      [
        'has a paragraph per line, blank lines left out',
        'One\r\nTwo\n\nThree',
        'paragraph(One) paragraph(Two) paragraph(Three)',
      ],
      [
        'has a list for lines with a leading bullet',
        'Care:\n- Wash cold\n* Hang dry\n•No bleach\nEnjoy',
        'paragraph(Care:) unordered-list(list-item(paragraph(Wash cold))|list-item(paragraph(Hang dry))|list-item(paragraph(No bleach))) paragraph(Enjoy)',
      ],
      [
        'takes a leading minus or star without a space as text',
        '-5 °C\n*new*',
        'paragraph(-5 °C) paragraph(*new*)',
      ],
      [
        'keeps its line breaks around inline tags',
        'Soft <b>cotton</b>\n- <i>Slim</i> fit',
        'paragraph(Soft |[bold]cotton) unordered-list(list-item(paragraph([italic]Slim| fit)))',
      ],
      ['keeps a lone < and >', 'a < b and c > d', 'paragraph(a < b and c > d)'],
    ])
  })

  describe('from HTML', () => {
    cases([
      [
        'keeps paragraphs, line breaks as paragraphs',
        '<p>One</p>\n<div>Two<br/>Three</div>Four',
        'paragraph(One) paragraph(Two) paragraph(Three) paragraph(Four)',
      ],
      [
        'keeps both lists, nested ones, quotes and rules',
        '<ul><li>A<ol><li>B</li></ol></li><li>C</li></ul><hr><blockquote>D</blockquote>',
        'unordered-list(list-item(paragraph(A)|ordered-list(list-item(paragraph(B))))|list-item(paragraph(C))) hr blockquote(paragraph(D))',
      ],
      [
        "puts headings below the page section's h2",
        '<h1>A</h1><h2>B</h2><h3>C</h3><h4>D</h4><h6>E</h6>',
        'heading-3(A) heading-3(B) heading-3(C) heading-4(D) heading-6(E)',
      ],
      [
        'keeps bold, italic, underline and code, nested too',
        '<p><strong>a</strong><b>b</b><em>c</em><i>d</i><u>e</u><code>f</code> <b>g<b>h</b>i</b>j</p>',
        'paragraph([bold]a|[bold]b|[italic]c|[italic]d|[underline]e|[code]f| |[bold]g|[bold]h|[bold]i|j)',
      ],
      [
        'drops every other tag and keeps its text',
        '<p>10 m<sup>2</sup> <span style="x">wide</span><img src="a.png" alt="b"></p>',
        'paragraph(10 m|2| |wide)',
      ],
      [
        'sets table cells apart',
        '<table><tr><td>Fit</td><td>Slim</td></tr></table>',
        'paragraph(Fit) paragraph(Slim)',
      ],
    ])
  })

  describe('from entities', () => {
    cases([
      [
        'decodes named, decimal and hex ones',
        'Black &amp; White&nbsp;&#169; &#xA9; &QUOT;x&quot;',
        'paragraph(Black & White © © "x")',
      ],
      [
        'decodes letters in their case, and typographic ones',
        '&Uuml;ber &uuml;ber Stra&szlig;e caf&eacute; &yuml; 5&nbsp;&euro; &ndash; 180 g/m&sup2; &bdquo;x&ldquo;',
        'paragraph(Über über Straße café ÿ 5 € – 180 g/m² „x“)',
      ],
      [
        'keeps unknown ones and numeric ones out of range',
        '&bogus; &constructor; &#99999999; &#x110000;',
        'paragraph(&bogus; &constructor; &#99999999; &#x110000;)',
      ],
    ])
  })

  describe('from hostile or broken HTML', () => {
    cases([
      [
        'drops scripts, styles and comments with their content, an unclosed one to the end',
        '<p>a</p><script>alert(1)</script ><STYLE>p{}</STYLE><!-- <p>x</p> --><p>b</p><!-- c',
        'paragraph(a) paragraph(b)',
      ],
      [
        'drops an unclosed script to the end',
        '<p>a</p><script>alert(1)<p>b</p>',
        'paragraph(a)',
      ],
      [
        'reads no attribute: neither handlers nor links survive',
        '<p onclick="alert(1)">a <a href="javascript:alert(2)">b</a></p><img src=x onerror=alert(3)>',
        'paragraph(a |b)',
      ],
      [
        'keeps encoded markup as text',
        '&lt;script&gt;alert(1)&lt;/script&gt;',
        'paragraph(<script>alert(1)</script>)',
      ],
      [
        'does not build a tag from what is left of a dropped one',
        '<p><scr<script>x</script>ipt>alert(1)</p>',
        'paragraph(<scr|ipt>alert(1))',
      ],
      [
        'takes a tag that never ends as text, one never closed as open',
        '<p>a <b>b <p onclick="alert(1)',
        'paragraph(a |[bold]b <p onclick="alert(1))',
      ],
      [
        'puts text and lists directly in a list into items',
        '<ul>a<ul><li>b</ul><p>c</ul></li></ol>d',
        'unordered-list(list-item(paragraph(a)|unordered-list(list-item(paragraph(b)))|paragraph(c))) paragraph(d)',
      ],
      [
        'puts an item without a list into one',
        '<li>a</li><li>b</li>',
        'unordered-list(list-item(paragraph(a))|list-item(paragraph(b)))',
      ],
      [
        'takes a tag named like an object property as any other',
        '<p><constructor>a</constructor></p>',
        'paragraph(a)',
      ],
    ])

    for (const [name, html] of Object.entries({
      'lists': '<ul><li>'.repeat(20_000) + 'a',
      'items without a list': '<blockquote>'.repeat(11) + '<li>a'.repeat(5_000),
    })) {
      it(`limits the nesting: ${name}`, () => {
        const document = descriptionToRichText(html)
        const depth = (node: RichTextDocumentNode): number =>
          1 + Math.max(0, ...(node.content ?? []).map(depth))
        assert.ok(depth(document) < 20, String(depth(document)))
        assert.match(JSON.stringify(document), /"value":"a"/)
      })
    }

    // Quadratic reading takes minutes at this size, a linear one well under a second
    for (const [name, part] of Object.entries({
      'open tags': '<b',
      'one long tag name': 'a',
      'open comments': '<!-',
      'open scripts': '<script></script',
      'attributes': '<p a="',
      'marks': '<b>a',
      'entities': '&#',
      'spaces': ' ',
      'lines': '- a\n',
    })) {
      it(`reads very long broken input fast: ${name}`, () => {
        const start = performance.now()
        descriptionToRichText('<' + part.repeat(300_000))
        const ms = performance.now() - start
        assert.ok(ms < 5_000, `${Math.round(ms)} ms`)
      })
    }
  })
})
