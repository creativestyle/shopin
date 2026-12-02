import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { initRouteContext } from '@/lib/request-context/route-context'
import { decodeVariant } from '@/lib/variant/variant-key'
import { demo } from '@/lib/demo.generated'
import { StandardContainer } from '@/components/ui/standard-container'

const CATEGORIES = ['commerce', 'search', 'cms', 'psp', 'auth'] as const

/** The demo's provider switcher; a shop (demo off) has none: 404. */
export default async function Page({
  params,
}: {
  params: Promise<{ variant: string; locale: string }>
}) {
  const { variant, locale } = await params
  initRouteContext({ variant, locale })
  if (!demo) {
    notFound()
  }
  const t = await getTranslations('integrationSelector')
  const { Selector } = demo.components

  return (
    <StandardContainer className='py-8'>
      <Selector
        build={demo}
        current={decodeVariant(variant).integrations!}
        labels={{
          title: t('title'),
          intro: t('intro'),
          select: t('select'),
          selected: t('selected'),
          currentSelection: t('currentSelection'),
          alsoSwitches: t('alsoSwitches'),
          notAvailable: t('notAvailable'),
          requires: t('requires'),
          categories: Object.fromEntries(
            CATEGORIES.map((category) => [
              category,
              t(`categories.${category}`),
            ])
          ),
        }}
      />
    </StandardContainer>
  )
}
