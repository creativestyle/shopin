'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'

// After the region is in the page: text a region mounts with is not announced
const SAY_AFTER_MS = 300

interface ResultCountStatusProps {
  total: number
  /** Changes with each new answer (term, sort, filters), so an unchanged count is said again */
  resultsKey: string
}

/**
 * Says how many products the search found, once on arrival and again after each refinement. aria-live as well as
 * the role: the filter drawer and the toolbar dropdowns hide the rest of the page, live regions excepted.
 */
export function ResultCountStatus({
  total,
  resultsKey,
}: ResultCountStatusProps) {
  const t = useTranslations('searchResults')
  const [said, setSaid] = useState<{ total: number; key: string } | null>(null)

  useEffect(() => {
    const timer = setTimeout(
      () => setSaid({ total, key: resultsKey }),
      SAY_AFTER_MS
    )
    return () => clearTimeout(timer)
  }, [total, resultsKey])

  return (
    <p
      role='status'
      aria-live='polite'
      className='sr-only'
    >
      {said && (
        <span key={said.key}>{t('productsFound', { count: said.total })}</span>
      )}
    </p>
  )
}
