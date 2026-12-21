import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { CATEGORIES } from '@core/integration-kit'
import { encodeSelection } from '@core/integration-kit/core'
import { CapabilitiesResponseSchema } from '@core/contracts/capabilities/capabilities'
import { createBffFetchServer } from '@/lib/bff/core/bff-fetch-server'
import { initRouteContext } from '@/lib/request-context/route-context'
import { demo } from '@/lib/demo.generated'
import { StandardContainer } from '@/components/ui/standard-container'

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
  // What the BFF serves this visitor, and what it left out: a choice it refuses is never shown as selected
  const response = await (
    await createBffFetchServer()
  ).fetch('/capabilities', { cache: 'no-store' })
  if (!response.ok) {
    throw new Error(`BFF /capabilities answered ${response.status}`)
  }
  const { integrations, leftOut } = CapabilitiesResponseSchema.parse(
    await response.json()
  )
  const t = await getTranslations('integrationSelector')
  const { Selector } = demo.components

  return (
    <StandardContainer className='py-8'>
      <Selector
        build={demo}
        current={encodeSelection(
          Object.fromEntries(
            CATEGORIES.map((c) => [c, integrations[c] ?? undefined])
          )
        )}
        leftOut={leftOut}
        labels={{
          title: t('title'),
          intro: t('intro'),
          select: t('select'),
          selected: t('selected'),
          currentSelection: t('currentSelection'),
          alsoSwitches: t('alsoSwitches'),
          notAvailable: t('notAvailable'),
          requires: t('requires'),
          notConfigured: t('notConfigured'),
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
