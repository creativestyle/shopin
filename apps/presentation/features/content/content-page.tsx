import type { ContentPageResponse } from '@core/contracts/content/page'
import type { TeaserResponse } from '@core/contracts/content/teaser'
import { markDegraded } from '@core/logger-config/request-record'
import { getContentPage } from './get-content-page'
import { isHomepageSlug } from './homepage-slug'
import { Breadcrumbs } from '@/components/ui/breadcrumbs'
import { StandardContainer } from '@/components/ui/standard-container'
import { PageErrorState } from '@/components/page-error-state'
import { getTranslations } from 'next-intl/server'
import { getPageError } from '@/lib/error-translation-keys'
import { TeaserBlock } from './teasers/teaser-block'
import { TeaserHeroBlock } from './teasers/teaser-hero-block'

interface ContentPageProps {
  slug: string
  isDraft?: boolean
}

function resolvePageTitle(page: ContentPageResponse, slug: string): string {
  return (
    page.pageTitle ?? page.breadcrumb[page.breadcrumb.length - 1]?.label ?? slug
  )
}

/**
 * Server component: fetches content page from BFF and renders breadcrumb,
 * page title (h1), and teaser components. Homepage hides h1 (sr-only);
 * other pages respect pageTitleVisibility from API.
 */
export async function ContentPage({ slug, isDraft = false }: ContentPageProps) {
  const t = await getTranslations('common')
  let pageData: ContentPageResponse
  try {
    pageData = await getContentPage(slug, isDraft)
  } catch (error) {
    // The preview route relies on this: an editor sees why the draft failed
    if (isDraft) {
      const { message, retryable } = await getPageError(error, async () => t)
      return (
        <StandardContainer className='p-4'>
          <PageErrorState retryable={retryable}>{message}</PageErrorState>
        </StandardContainer>
      )
    }
    markDegraded()
    // The CMS is down: fallback content in the page's frame, never the error page
    return (
      <StandardContainer className='flex flex-col items-center gap-2 p-8 text-center'>
        <h1 className='text-2xl font-bold md:text-3xl'>
          {t('contentFallbackTitle')}
        </h1>
        <p>{t('contentFallbackText')}</p>
      </StandardContainer>
    )
  }

  const isHomepage = isHomepageSlug(slug)
  const pageTitle = resolvePageTitle(pageData, slug)
  const isTitleSrOnly = isHomepage || pageData.pageTitleVisibility === 'srOnly'
  const components = pageData.components ?? []
  const firstNonHeroIndex = components.findIndex(
    (t: TeaserResponse) => t.type !== 'hero'
  )

  return (
    <>
      {!isHomepage && (
        <StandardContainer className='py-4 pb-4'>
          <Breadcrumbs crumbs={pageData.breadcrumb} />
        </StandardContainer>
      )}
      {pageTitle && (
        <StandardContainer className={isTitleSrOnly ? 'sr-only' : 'pt-4'}>
          <h1 className='text-2xl font-bold md:text-3xl'>{pageTitle}</h1>
        </StandardContainer>
      )}
      {components.map((teaser, i) =>
        teaser.type === 'hero' ? (
          <div
            key={i}
            className='ui-container'
          >
            <div className='ui-fullbleed-width'>
              <TeaserHeroBlock
                teaser={teaser}
                imagePreload={i === 0}
              />
            </div>
          </div>
        ) : (
          <StandardContainer
            key={i}
            className={
              i === firstNonHeroIndex
                ? 'flex flex-col gap-8 pb-2 sm:pb-4'
                : 'flex flex-col gap-8 py-2 sm:py-4'
            }
          >
            <TeaserBlock
              teaser={teaser}
              index={i}
              imagePreload={i === 0}
              // Carousels in the second block usually still show on first paint
              imageEager={i === 1}
            />
          </StandardContainer>
        )
      )}
    </>
  )
}
