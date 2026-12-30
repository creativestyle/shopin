'use client'

import {
  createContext,
  useContext,
  useOptimistic,
  useTransition,
  type ReactNode,
} from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { MIN_PAGE, SEARCH_PARAM_PAGE } from '@config/constants'
import { cn } from '@/lib/utils'

interface ListingNavigation {
  /** The query the shopper last asked for: the URL's, or the pending one while its page loads */
  query: string
  /** Whether a page the shopper asked for is still loading */
  isPending: boolean
  /** Changes the query the shopper last asked for and opens its first page */
  refine: (change: (params: URLSearchParams) => void) => void
  goToPage: (page: number) => void
}

const ListingNavigationContext = createContext<ListingNavigation | null>(null)

/**
 * Every change to a listing's query (sort, filters, chips, Clear all, Reset all, paging) starts from the query the
 * shopper last asked for, not the rendered one, so a second click before the first page is in keeps the first.
 */
export function ListingNavigationProvider({
  children,
}: {
  children: ReactNode
}) {
  const router = useRouter()
  const pathname = usePathname()
  const committed = useSearchParams()?.toString() ?? ''
  const [isPending, startTransition] = useTransition()
  const [query, setQuery] = useOptimistic(committed)

  const navigate = (change: (params: URLSearchParams) => void) => {
    const params = new URLSearchParams(query)
    params.delete(SEARCH_PARAM_PAGE)
    change(params)
    const next = params.toString()
    startTransition(() => {
      setQuery(next)
      router.push(next ? `${pathname}?${next}` : pathname)
    })
  }

  const goToPage = (page: number) =>
    navigate((params) => {
      if (page !== MIN_PAGE) {
        params.set(SEARCH_PARAM_PAGE, String(page))
      }
    })

  return (
    <ListingNavigationContext
      value={{ query, isPending, refine: navigate, goToPage }}
    >
      {children}
    </ListingNavigationContext>
  )
}

export function useListingNavigation(): ListingNavigation {
  const navigation = useContext(ListingNavigationContext)
  if (!navigation) {
    throw new Error('useListingNavigation needs a ListingNavigationProvider')
  }
  return navigation
}

/** A listing's results: busy, dimmed and out of the pointer's reach while the next ones load. */
export function ListingResults({ children }: { children: ReactNode }) {
  const { isPending } = useListingNavigation()
  return (
    <div
      aria-busy={isPending}
      className={cn(
        'transition-opacity duration-200 motion-reduce:transition-none',
        isPending && 'pointer-events-none opacity-50'
      )}
    >
      {children}
    </div>
  )
}
