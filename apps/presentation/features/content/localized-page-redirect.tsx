'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { StandardContainer } from '@/components/ui/standard-container'

/**
 * Moves to `href`, this locale's path of the page, keeping the query and hash, on a client navigation (a document load
 * has moved on already, by localizedRedirectScript). Without JavaScript the link stays.
 */
export function LocalizedPageRedirect({ href }: { href: string }) {
  const t = useTranslations('common')
  const router = useRouter()

  useEffect(() => {
    router.replace(`${href}${window.location.search}${window.location.hash}`)
  }, [href, router])

  return (
    <StandardContainer className='flex flex-col items-center gap-2 p-8 text-center'>
      <h1 className='text-2xl font-bold md:text-3xl'>{t('pageMovedTitle')}</h1>
      <Link
        href={href}
        className='underline underline-offset-2'
      >
        {t('pageMovedLink')}
      </Link>
    </StandardContainer>
  )
}
