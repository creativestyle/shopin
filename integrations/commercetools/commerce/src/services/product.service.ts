import { Injectable, Inject, NotFoundException, Scope } from '@nestjs/common'
import type { Client } from '@integrations/commercetools-core'
import { COMMERCETOOLS_CLIENT } from '../client/client.module'
import { LANGUAGE_TOKEN } from '@core/i18n'
import type { LanguageProvider } from '@core/contracts/core/request-providers'
import type { ProductResponse } from '@core/contracts/product/product'
import type {
  VariantReference,
  VariantSaleStatus,
} from '@core/contracts/product/variant-sale-status'
import type { LocalizedStringApiResponse } from '../schemas/localized-string'
import { getLocalizedString as mapLocalized } from '../helpers/get-localized-string'
import { descriptionToRichText } from '../helpers/description-to-rich-text'
import { mapVariantPriceToShopin } from '../mappers/price'
import { CommercetoolsStores, type PriceSelection } from '../config/stores'
import { TailoredSlugs } from '../config/tailored-slugs'
import { fetchAttributeGroups } from '../helpers/fetch-attribute-groups'
import { fetchPublishedTailorings } from '../helpers/fetch-tailorings'
import { applyTailoring } from '../mappers/product-tailoring'
import type { ProductTailoringDataApiResponse } from '../schemas/product-tailoring'
import { offeredVariants } from '../helpers/assortment'
import { mapBadges } from '../mappers/badges'
import { mapConfigurableOptions } from '../mappers/configurable-options'
import { mapVariantToGallery } from '../mappers/gallery'
import { mapProductAttributes } from '../mappers/product-attributes'
import { mapMetaSeo } from '../mappers/seo'
import { mapVariantsToShopin, mapVariantsToResponse } from '../mappers/variants'
import { buildInClause } from '../helpers/build-in-clause'
import { withVariants } from '../helpers/standalone-variants'
import { toMaxQuantity, variantStock } from '../helpers/variant-stock'
import {
  ProductProjectionPagedQueryApiResponseSchema,
  type ProductProjectionApiResponse,
} from '../schemas/product-projection'
import type { Category, LocalizedString } from '@commercetools/platform-sdk'
import { buildCategoryPath, buildProductPath } from '@config/constants'

@Injectable({ scope: Scope.REQUEST })
export class ProductService {
  constructor(
    @Inject(COMMERCETOOLS_CLIENT) private readonly client: Client,
    @Inject(LANGUAGE_TOKEN) private readonly languageProvider: LanguageProvider,
    private readonly stores: CommercetoolsStores,
    private readonly tailoredSlugs: TailoredSlugs
  ) {}

  async getProduct(
    productSlug: string,
    variantId?: string
  ): Promise<ProductResponse> {
    const currentLanguage = this.languageProvider.getCurrentLanguage()
    const [prices, assortment, attributeGroups] = await Promise.all([
      this.stores.priceSelection(currentLanguage),
      this.stores.assortment(currentLanguage),
      fetchAttributeGroups(this.client),
    ])
    const storeKey = this.stores.storeKey(currentLanguage)

    const byOriginalSlug = await this.findProduct(
      `slug(${currentLanguage}="${productSlug}")`,
      prices
    )
    // A tailored slug wins over another product's original one; that check waits for no index read
    const tailoredId = byOriginalSlug
      ? this.tailoredSlugs.builtProductId(
          storeKey,
          currentLanguage,
          productSlug
        )
      : await this.tailoredSlugs.productId(
          storeKey,
          currentLanguage,
          productSlug
        )
    const found =
      (tailoredId && tailoredId !== byOriginalSlug?.id
        ? await this.findByTailoredSlug(
            tailoredId,
            storeKey,
            currentLanguage,
            productSlug,
            prices
          )
        : undefined) ??
      (byOriginalSlug && {
        original: byOriginalSlug,
        tailoring: (
          await fetchPublishedTailorings(this.client, storeKey, [
            byOriginalSlug.id,
          ])
        )?.get(byOriginalSlug.id),
      })
    if (!found) {
      throw new NotFoundException(`Product not found for slug: ${productSlug}`)
    }
    const { original } = found
    const product = applyTailoring(original, found.tailoring)

    // Only the variants the store's assortment offers; a product it does not offer is not found
    const offered = await offeredVariants(this.client, assortment, product.id)
    const allVariants = [
      product.masterVariant,
      ...(product.variants || []),
    ].filter((v) => offered?.(v.sku))
    const [firstVariant] = allVariants
    if (!firstVariant) {
      throw new NotFoundException(
        `Product not in the store's assortment for slug: ${productSlug}`
      )
    }
    const selectedVariant =
      (variantId && allVariants.find((v) => String(v.id) === variantId)) ||
      firstVariant

    const name =
      mapLocalized(
        product.name as LocalizedStringApiResponse | undefined,
        currentLanguage
      ) || 'Unnamed Product'
    const slug = mapLocalized(product.slug, currentLanguage) || product.id
    // Languages of this store take its tailored slugs; the others keep the original ones
    const slugByLocale = Object.fromEntries(
      Object.entries(product.slug)
        .map(([language, value]) => [
          language,
          this.stores.storeKey(language) === storeKey
            ? value
            : original.slug[language],
        ])
        .filter(([, value]) => typeof value === 'string' && value.length > 0)
    ) as Record<string, string>
    // One price for the price box and the badges, so they can never disagree.
    const price = mapVariantPriceToShopin(selectedVariant)
    const badges = mapBadges(
      price?.regularPriceInCents,
      price?.discountedPriceInCents,
      product.createdAt
    )

    const defs = product.productType?.obj?.attributes
    const defsByName = defs
      ? Object.fromEntries(defs.map((d) => [d.name, d]))
      : undefined
    const shopinVariants = mapVariantsToShopin(
      allVariants,
      currentLanguage,
      defsByName
    )

    const variantIdToImage: Record<string, string> = Object.fromEntries(
      allVariants
        .map(
          (v) =>
            [String(v.id), v.images?.[0]?.url as string | undefined] as const
        )
        .filter(([, url]) => Boolean(url)) as Array<[string, string]>
    )
    const stockById = new Map(
      allVariants.map((v) => [String(v.id), variantStock(v)])
    )
    const configurableOptions = mapConfigurableOptions(
      shopinVariants,
      variantIdToImage,
      defsByName,
      currentLanguage
    )

    return {
      product: {
        id: product.id,
        name,
        slug,
        slugByLocale,
        variantId: String(selectedVariant.id),
        description: descriptionToRichText(
          mapLocalized(
            product.description as LocalizedStringApiResponse | undefined,
            currentLanguage
          )
        ),
        ...mapProductAttributes(
          attributeGroups,
          product,
          selectedVariant,
          found.tailoring,
          currentLanguage
        ),
        seoText:
          mapLocalized(
            product.metaDescription as LocalizedStringApiResponse | undefined,
            currentLanguage
          ) || undefined,
        price,
        gallery: mapVariantToGallery(selectedVariant, name),
        badges,
        // deliveryEstimate is not available from commercetools by default
        configurableOptions,
        variants: mapVariantsToResponse(
          shopinVariants,
          defsByName,
          currentLanguage
        ).map((variant) => {
          const availableQuantity = stockById.get(variant.id)
          return availableQuantity === undefined
            ? variant
            : {
                ...variant,
                availableQuantity: toMaxQuantity(availableQuantity),
              }
        }),
      },
      breadcrumb: [
        ...this.resolveCategoryBreadcrumb(
          (
            product.categories?.[0] as
              | { id: string; obj?: Category }
              | undefined
          )?.obj,
          currentLanguage
        ),
        { label: name, path: buildProductPath(slug) },
      ],
      seo: mapMetaSeo(product, currentLanguage),
    }
  }

  /** Sold: published, the variant still there, priced for the store like a cart line; stock from its availability. */
  async getSaleStatus(
    variants: VariantReference[]
  ): Promise<VariantSaleStatus[]> {
    const ids = [...new Set(variants.map(({ productId }) => productId))]
    if (ids.length === 0) {
      return []
    }
    // A cart line takes the store's channel price, so an unreadable store fails like the add would
    const language = this.languageProvider.getCurrentLanguage()
    const [prices, assortment] = await Promise.all([
      this.stores.priceSelection(language, { required: true }),
      this.stores.assortment(language),
    ])
    const response = await this.client
      .productProjections()
      .get({
        queryArgs: {
          where: buildInClause('id', ids),
          staged: false,
          limit: ids.length,
          ...prices,
        },
      })
      .execute()
    const found = await withVariants(
      this.client,
      ProductProjectionPagedQueryApiResponseSchema.parse(response.body).results,
      {
        // Without a variant number the master variant or a SKU is asked for: any of them
        read: variants.every(({ variantId }) => /^\d+$/.test(variantId ?? ''))
          ? variants.map(({ variantId }) => Number(variantId))
          : 'all',
        prices,
        stock: true,
      }
    )
    const products = new Map(found.map((product) => [product.id, product]))
    // Outside the store's assortment a product or variant is not sold
    const offered = new Map(
      await Promise.all(
        [...products.keys()].map(
          async (id) =>
            [id, await offeredVariants(this.client, assortment, id)] as const
        )
      )
    )

    return variants.map(({ productId, variantId, sku }) => {
      const product = products.get(productId)
      const all = product
        ? [product.masterVariant, ...(product.variants ?? [])]
        : []
      const variant = variantId
        ? all.find((v) => String(v.id) === variantId)
        : sku
          ? all.find((v) => v.sku === sku)
          : product?.masterVariant
      if (!variant?.price || !offered.get(productId)?.(variant.sku)) {
        return { sold: false }
      }
      const availableQuantity = variantStock(variant)
      return availableQuantity === undefined
        ? { sold: true }
        : { sold: true, availableQuantity }
    })
  }

  private async findProduct(
    where: string,
    prices: PriceSelection
  ): Promise<ProductProjectionApiResponse | undefined> {
    const response = await this.client
      .productProjections()
      .get({
        queryArgs: {
          where,
          staged: false,
          expand: [
            'productType',
            'categories[*]',
            'categories[*].ancestors[*]',
          ],
          limit: 1,
          ...prices,
        },
      })
      .execute()

    const [product] = await withVariants(
      this.client,
      ProductProjectionPagedQueryApiResponseSchema.parse(response.body).results,
      { read: 'all', prices, stock: true }
    )
    return product
  }

  /** The product and its tailoring, while the tailoring still has this slug; on a failed tailoring read the index is trusted */
  private async findByTailoredSlug(
    productId: string,
    storeKey: string,
    language: string,
    slug: string,
    prices: PriceSelection
  ): Promise<
    | {
        original: ProductProjectionApiResponse
        tailoring?: ProductTailoringDataApiResponse
      }
    | undefined
  > {
    const [original, tailorings] = await Promise.all([
      this.findProduct(`id="${productId}"`, prices),
      fetchPublishedTailorings(this.client, storeKey, [productId]),
    ])
    if (!original) {
      return undefined
    }
    if (!tailorings) {
      return { original }
    }
    const tailoring = tailorings.get(productId)
    return tailoring?.slug?.[language] === slug
      ? { original, tailoring }
      : undefined
  }

  private resolveCategoryBreadcrumb(
    category: Category | undefined,
    language: string
  ): { label: string; path: string }[] {
    if (!category) {
      return []
    }

    const ancestors = (category.ancestors ?? []) as Array<{
      id: string
      obj?: Category
    }>

    return [
      ...ancestors.flatMap((ref) => (ref.obj ? [ref.obj] : [])),
      category,
    ].flatMap((cat) => {
      const slug = mapLocalized(cat.slug as LocalizedString, language)
      if (!slug) {
        return []
      }
      return [
        {
          label: mapLocalized(cat.name as LocalizedString, language) || slug,
          path: buildCategoryPath(slug),
        },
      ]
    })
  }
}
