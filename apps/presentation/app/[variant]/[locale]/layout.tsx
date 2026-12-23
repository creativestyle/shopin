import type { ReactNode } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { NextIntlClientProvider } from 'next-intl'
import { getMessages } from 'next-intl/server'
import { DM_Sans } from 'next/font/google'
import { Toaster } from 'sonner'
import { AddToCartModalProvider } from '@/features/cart/cart-add-to-cart-modal-provider'
import { StoreConfigProvider } from '@/features/store-config/store-config-provider'
import { getStoreConfig } from '@/features/store-config/get-store-config-server'
import { SkipToContent } from '@/components/layout/skip-to-content'
import { QueryProvider } from '../../query-provider'
import { SignedOutNotice } from '../../signed-out-notice'
import { DemoDisclaimerModalWrapper } from './demo-disclaimer-modal-wrapper'
import { ConsentProvider } from '@/features/cookie-consent/consent-provider'
import { CookieConsent } from '@/features/cookie-consent/cookie-consent'
import { DemoTrackingTagsWrapper } from './demo-tracking-tags-wrapper'
import { listLocales, urlPrefixToRfc } from '@config/constants'
import { imageHosts } from '@/lib/image-loader'
import { initRouteContext } from '@/lib/request-context/route-context'
import { isVariantSegment, siteIndexOf } from '@/lib/variant/variant-key'
import { getSiteUrls } from '@/lib/site-url'
import { DRAFT_SESSION_SCRIPT } from '@/lib/draft-session-marker'
import {
  DEFAULT_OG_IMAGE,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TITLE,
} from '@/features/seo/site-metadata'

const dmSans = DM_Sans({
  subsets: ['latin'],
  variable: '--font-dm-sans',
  display: 'swap',
})

export const revalidate = 3600

/** Here, not in the root layout: relative Open Graph and Twitter URLs resolve against this request's site. */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ variant: string }>
}): Promise<Metadata> {
  const { variant } = await params
  return {
    metadataBase: new URL(
      getSiteUrls()[siteIndexOf(variant)] ?? 'https://localhost:3000'
    ),
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      images: [DEFAULT_OG_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      images: [DEFAULT_OG_IMAGE.url],
    },
  }
}

export default async function LocaleLayout({
  params,
  children,
}: {
  params: Promise<{ variant: string; locale: string }>
  children: ReactNode
}) {
  const { variant, locale } = await params

  const siteIndex = siteIndexOf(variant)
  if (
    !isVariantSegment(variant) ||
    !listLocales().some((l) => l.urlPrefix === locale) ||
    (siteIndex > 0 && siteIndex >= getSiteUrls().length)
  ) {
    notFound()
  }

  initRouteContext({ variant, locale })

  const [messages, storeConfig] = await Promise.all([
    getMessages(),
    getStoreConfig(),
  ])

  return (
    <html
      lang={urlPrefixToRfc(locale)}
      className={dmSans.variable}
      // The draft-session script sets an attribute here before hydration
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: DRAFT_SESSION_SCRIPT }} />
        {imageHosts.map((host) => (
          <link
            key={host}
            rel='preconnect'
            href={`https://${host}`}
          />
        ))}
      </head>
      <body>
        <SkipToContent />
        <QueryProvider>
          <NextIntlClientProvider
            locale={locale}
            messages={messages}
            key={locale}
          >
            <StoreConfigProvider storeConfig={storeConfig}>
              <AddToCartModalProvider>
                <ConsentProvider>
                  <div className='container-type-inline-size flex min-h-screen flex-col'>
                    {children}
                  </div>
                  <Toaster position='bottom-right' />
                  <SignedOutNotice />
                  <DemoDisclaimerModalWrapper />
                  <CookieConsent />
                  <DemoTrackingTagsWrapper />
                </ConsentProvider>
              </AddToCartModalProvider>
            </StoreConfigProvider>
          </NextIntlClientProvider>
        </QueryProvider>
      </body>
    </html>
  )
}
