/**
 * @jest-environment node
 */
import { renderToReadableStream } from 'react-dom/server'
import type { RichTextDocumentNode } from '@core/contracts/content/rich-text-document'
import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import { getProductPage } from '../get-product-page'
import { ProductPage } from '../product-page'

jest.mock('next-intl/server', () => ({
  getTranslations: async (ns: string) => (key: string) => `${ns}.${key}`,
}))
jest.mock('../get-product-page', () => ({ getProductPage: jest.fn() }))
jest.mock('../components/buy-box', () => ({ BuyBox: () => null }))

const text = (value: string) => ({ nodeType: 'text' as const, value })
const document = (...content: RichTextDocumentNode[]) => ({
  nodeType: 'document' as const,
  content: [{ nodeType: 'paragraph' as const, content }],
})

/** The page as the server sends it, without class names */
async function html(product: Partial<ProductDetailsResponse>) {
  jest.mocked(getProductPage).mockResolvedValue({
    product: {
      id: 'p',
      variantId: '1',
      name: 'Shirt',
      slug: 'shirt',
      gallery: { images: [] },
      description: document(text('Soft')),
      ...product,
    },
    breadcrumb: [],
  })
  const page = await ProductPage({ slug: 'shirt', locale: 'en' })
  const stream = await renderToReadableStream(page)
  await stream.allReady
  const sent = await new Response(stream).text()
  return sent.replace(/ class="[^"]*"/g, '')
}

describe('ProductPage on the server', () => {
  it('draws the description as semantic HTML and its markup characters as text', async () => {
    const bold = { ...text('<script>'), marks: [{ type: 'bold' as const }] }
    const item = { ...document(text('Cotton')), nodeType: 'list-item' as const }
    const { nodeType, content } = document(text('A '), bold)
    const list = { nodeType: 'unordered-list' as const, content: [item] }

    expect(
      await html({ description: { nodeType, content: [...content, list] } })
    ).toContain(
      '<p>A <strong>&lt;script&gt;</strong></p><ul><li><p>Cotton</p></li></ul>'
    )
  })

  it('lists the attributes under their group headings, a boolean in words', async () => {
    const attributes = [
      { name: 'fit', label: 'Fit', value: 'Slim' },
      { name: 'organic', label: 'Organic', value: false },
    ]

    expect(
      await html({
        attributeGroups: [{ key: 'm', label: 'Material', attributes }],
      })
    ).toContain(
      '<h3>Material</h3><dl><div><dt>Fit</dt><dd>Slim</dd></div><div><dt>Organic</dt><dd>common.no</dd></div></dl>'
    )
  })

  it('holds the text of a closed section', async () => {
    const page = await html({
      contentSections: [
        { title: 'Care', content: document(text('Wash cold')) },
      ],
    })

    expect(page).toMatch(/aria-expanded="false"[^>]*>Care</)
    expect(page).toContain('<p>Wash cold</p>')
  })

  it('has only the details section without attributes and content', async () => {
    const page = await html({ attributeGroups: [], contentSections: [] })

    expect(page.match(/data-slot="accordion-item"/g)).toHaveLength(1)
  })
})
