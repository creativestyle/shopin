import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import type { RichTextDocumentResponse } from '@core/contracts/content/rich-text-document'

/** Plain text as SHOPin's neutral rich text: one paragraph. */
export function paragraphDocument(value: string): RichTextDocumentResponse {
  return {
    nodeType: 'document',
    content: [
      { nodeType: 'paragraph', content: [{ nodeType: 'text', value }] },
    ],
  }
}

type ProductContent = Required<
  Pick<ProductDetailsResponse, 'attributeGroups' | 'contentSections'>
>

function productContent(texts: {
  groups: [label: string, attribute: string, value: string][]
  organic: string
  care: [title: string, ...steps: string[]]
}): ProductContent {
  const [title, ...steps] = texts.care
  return {
    attributeGroups: texts.groups.map(([label, attribute, value], i) => ({
      key: `group-${i + 1}`,
      label,
      attributes: [
        { name: `attribute-${i + 1}`, label: attribute, value },
        // A yes/no attribute in the first group
        ...(i === 0
          ? [{ name: 'organic', label: texts.organic, value: true }]
          : []),
      ],
    })),
    contentSections: [
      {
        title,
        content: {
          nodeType: 'document',
          content: [
            {
              nodeType: 'unordered-list',
              content: steps.map((step) => ({
                nodeType: 'list-item',
                content: paragraphDocument(step).content,
              })),
            },
          ],
        },
      },
    ],
  }
}

const EN_US = productContent({
  groups: [
    ['Material', 'Outer material', '100% cotton'],
    ['Size and fit', 'Fit', 'Regular'],
  ],
  organic: 'Organic',
  care: ['Care instructions', 'Wash at 30 °C', 'Hang up to dry'],
})
const DE_DE = productContent({
  groups: [
    ['Material', 'Obermaterial', '100 % Baumwolle'],
    ['Größe und Passform', 'Passform', 'Normal'],
  ],
  organic: 'Bio',
  care: ['Pflegehinweise', 'Bei 30 °C waschen', 'Hängend trocknen'],
})

/** Every mock product's attribute groups and care instructions, in the language. */
export function getMockProductContent(language: string): ProductContent {
  return language === 'de-DE' ? DE_DE : EN_US
}
