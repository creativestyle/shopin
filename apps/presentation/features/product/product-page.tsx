import type { ProductDetailsResponse } from '@core/contracts/product/product-details'
import type { ReactNode } from 'react'
import { markDegraded } from '@core/logger-config/request-record'
import { getProductPage } from './get-product-page'
import { Breadcrumbs } from '@/components/ui/breadcrumbs'
import { ProductGallery } from '@/components/ui/product-gallery'
import { BuyBox } from './components/buy-box'
import { ProductAttributes } from './components/product-attributes'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { SEOTextSection } from '@/components/ui/seo-text-section'
import { StandardContainer } from '@/components/ui/standard-container'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { getPageError } from '@/lib/error-translation-keys'
import { PageErrorState } from '@/components/page-error-state'
import { HttpError } from '@/lib/error-utils'
import { RichText } from '@/features/content/rich-text'
import { JsonLd } from '@/features/seo/json-ld'
import { buildProductJsonLd } from '@/features/seo/build-product-json-ld'
import { buildBreadcrumbJsonLd } from '@/features/seo/build-breadcrumb-json-ld'
import { tryGetSiteBaseUrl } from '@/lib/request-context/site'
import { resolveProductCanonicalUrl } from './build-product-page-metadata'

interface ProductPageProps {
  slug: string
  locale: string
  variantId?: string
  isDraft?: boolean
  /** Callback to render CTA buttons (e.g. Add to cart, Add to wishlist). Receives product so callers can pass product.id. */
  renderCtas?: (product: ProductDetailsResponse) => ReactNode
}

/**
 * Server component: fetches product page data and renders product gallery, buy box, details, and SEO section.
 */
export async function ProductPage({
  slug,
  locale,
  variantId,
  isDraft = false,
  renderCtas,
}: ProductPageProps) {
  const t = await getTranslations('product')
  let productData = null
  let error: Awaited<ReturnType<typeof getPageError>> | null = null

  try {
    productData = await getProductPage(slug, variantId, isDraft)
  } catch (err) {
    if (HttpError.hasStatusCode(err, 404)) {
      notFound()
    }
    error = await getPageError(err, () => getTranslations('common'))
    if (error.retryable) {
      markDegraded()
    }
  }

  if (error) {
    return (
      <StandardContainer className='p-4'>
        <PageErrorState retryable={error.retryable}>
          {error.message}
        </PageErrorState>
      </StandardContainer>
    )
  }

  if (!productData) {
    notFound()
  }

  const { attributeGroups, contentSections } = productData.product
  const baseUrl = tryGetSiteBaseUrl()
  const canonicalUrl = resolveProductCanonicalUrl(productData, locale, baseUrl)
  const tCommon = await getTranslations('common')
  const breadcrumbJsonLd = buildBreadcrumbJsonLd({
    crumbs: productData.breadcrumb,
    baseUrl,
    localePrefix: locale,
    homeLabel: tCommon('homepage'),
  })

  return (
    <div className='py-4'>
      <JsonLd
        data={[
          buildProductJsonLd({
            product: productData.product,
            url: canonicalUrl,
            baseUrl,
          }),
          ...(breadcrumbJsonLd ? [breadcrumbJsonLd] : []),
        ]}
      />
      <StandardContainer className='pb-4'>
        <Breadcrumbs crumbs={productData.breadcrumb} />
      </StandardContainer>

      <StandardContainer className='grid grid-cols-1 gap-6 lg:[grid-template-columns:minmax(0,1fr)_minmax(0,30rem)]'>
        <div className='min-w-0'>
          <ProductGallery images={productData.product.gallery.images} />
        </div>
        <div className='h-fit w-full min-w-0 lg:sticky lg:top-[calc(var(--top-bar-height,0px)+1rem)]'>
          <BuyBox
            product={productData.product}
            locale={locale}
            ctas={renderCtas?.(productData.product)}
          />
        </div>

        {/* Left column content below gallery and buy box; forceMount keeps closed sections in the server's HTML */}
        <div className='lg:col-start-1 lg:col-end-2'>
          <Accordion
            type='multiple'
            defaultValue={['details', 'attributes']}
          >
            <AccordionItem value='details'>
              <AccordionTrigger level={2}>{t('details')}</AccordionTrigger>
              <AccordionContent forceMount>
                <RichText document={productData.product.description} />
              </AccordionContent>
            </AccordionItem>
            {!!attributeGroups?.length && (
              <AccordionItem value='attributes'>
                <AccordionTrigger level={2}>{t('attributes')}</AccordionTrigger>
                <AccordionContent forceMount>
                  <ProductAttributes groups={attributeGroups} />
                </AccordionContent>
              </AccordionItem>
            )}
            {contentSections?.map(({ title, content }, i) => (
              <AccordionItem
                key={`${title}-${i}`}
                value={`content-${title}-${i}`}
              >
                <AccordionTrigger level={2}>{title}</AccordionTrigger>
                <AccordionContent forceMount>
                  <RichText document={content} />
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </StandardContainer>

      {productData.product.seoText && (
        <div className='mt-12'>
          <SEOTextSection
            title={t('seo.about')}
            content={productData.product.seoText}
          />
        </div>
      )}
    </div>
  )
}
