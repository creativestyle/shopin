import { getTranslations } from 'next-intl/server'
import { getFooterLayout } from './get-layout'

/** The copyright every footer shows: the CMS footer's, else the translated default. */
export async function getCopyright(isDraft = false): Promise<string> {
  const [layout, t] = await Promise.all([
    getFooterLayout(isDraft),
    getTranslations('legalBar'),
  ])
  return layout?.copyright?.trim() || t('copyright')
}
