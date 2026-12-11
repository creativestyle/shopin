import type { MockApi } from '../client/client.module'
import type {
  ColorOptionItemResponse,
  ImageOptionItemResponse,
  ValueOptionItemResponse,
} from '@core/contracts/product/option-item'

type Faker = ReturnType<MockApi['getFaker']>

// Most colours (5) × sizes (6) × styles (3) the option generators make: no mock product has a higher variant id
export const MAX_MOCK_VARIANT_ID = 5 * 6 * 3

/** Whether some mock product could have this variant id: a whole number from 1 to MAX_MOCK_VARIANT_ID. */
export const isMockVariantId = (id: string) =>
  /^[1-9]\d*$/.test(id) && Number(id) <= MAX_MOCK_VARIANT_ID

type AttributeDetail = { name: string; label: string; value: string }
type Variant = { id: string; attributes: AttributeDetail[] }

function buildAllVariantCombinations(
  colors: ColorOptionItemResponse[],
  sizes: ValueOptionItemResponse[],
  styles: ImageOptionItemResponse[]
): Variant[] {
  return colors.flatMap((color, colorIndex) =>
    sizes.flatMap((size, sizeIndex) =>
      styles.map((style, styleIndex) => ({
        id: String(
          colorIndex * sizes.length * styles.length +
            sizeIndex * styles.length +
            styleIndex +
            1
        ),
        attributes: [
          { name: 'color', label: 'Color', value: color.label },
          { name: 'size', label: 'Size', value: size.label },
          { name: 'style', label: 'Style', value: style.label },
        ],
      }))
    )
  )
}

function groupByColor(variants: Variant[]): Map<string, Variant[]> {
  const byColor = new Map<string, Variant[]>()
  variants.forEach((variant) => {
    const key = variant.attributes.find((a) => a.name === 'color')?.value ?? ''
    const arr = byColor.get(key) || []
    arr.push(variant)
    byColor.set(key, arr)
  })
  return byColor
}

function chooseVariantsPerColor(
  faker: Faker,
  grouped: Map<string, Variant[]>
): Variant[] {
  // Keep at least one variant per color so every color remains available
  // in the mock data. Then randomly keep some additional variants to
  // simulate that not all size/style combinations exist for each color.
  // This produces realistic, sparse variant availability while preserving
  // coverage across colors.
  return Array.from(grouped.values()).flatMap((arr) => {
    const keep: Variant[] = [arr[0]]
    for (let i = 1; i < arr.length; i++) {
      if (faker.number.int({ min: 0, max: 1 }) === 1) {
        keep.push(arr[i])
      }
    }
    return keep
  })
}

export function createShopinProductVariants(
  faker: Faker,
  colors: ColorOptionItemResponse[],
  sizes: ValueOptionItemResponse[],
  styles: ImageOptionItemResponse[]
): Variant[] {
  const all = buildAllVariantCombinations(colors, sizes, styles)
  const grouped = groupByColor(all)
  return chooseVariantsPerColor(faker, grouped)
}
