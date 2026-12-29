import Link from 'next/link'
import { I18N_CONFIG, type SupportedLocale } from '@config/constants'
import enUS from '@core/i18n/en-US.json'
import deDE from '@core/i18n/de-DE.json'
import { RootFallbackShell } from './root-fallback-shell'

const TEXT: Record<SupportedLocale, { title: string; backHome: string }> = {
  'en-US': enUS.notFound,
  'de-DE': deDE.notFound,
}

/**
 * Root-level not-found boundary.
 *
 * The [variant]/[locale]/layout.tsx owns <html>/<body> for all real user-facing
 * routes — the middleware rewrites every browser request into that tree.
 * This component is a safety net for the rare cases where notFound() fires
 * above that layout (e.g. a misconfigured deployment or a build-time route
 * miss). It must render its own <html>/<body> because the root layout.tsx is
 * intentionally a bare fragment (<>{children}</>).
 *
 * Part of every cached page's render and prerendered at build: it reads neither the request nor the BFF.
 */
export default function NotFound() {
  const t = TEXT[I18N_CONFIG.defaultLocale]

  return (
    <RootFallbackShell lang={I18N_CONFIG.defaultLocale}>
      <h1>{t.title}</h1>
      <Link href='/'>{t.backHome}</Link>
    </RootFallbackShell>
  )
}
