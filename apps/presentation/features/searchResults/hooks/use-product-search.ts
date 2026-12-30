'use client'

import { useState, useEffect, useRef } from 'react'
import { useBffFetchClient } from '@/lib/bff/core/bff-fetch-client'
import { ProductSearchBffService } from '../lib/product-search-service'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import { MIN_SEARCH_QUERY_LENGTH } from '@config/constants'

const SEARCH_DEBOUNCE_MS = 300

interface UseProductSearchResult {
  /**
   * The latest results; while a new query loads, those of the one before.
   * Null when the request failed.
   */
  results: ProductSearchResponse | null
  /** The query `results` answer. */
  resultsQuery: string | null
  isLoading: boolean
  /** Whether the last request for this query failed. */
  isError: boolean
  /** Sends the failed request again. */
  retry: () => void
}

interface SearchAnswer {
  query: string
  results: ProductSearchResponse
}

/** The header search's products and suggestions for a term, debounced; the results page reads on the server. */
export function useProductSearch(query: string): UseProductSearchResult {
  const bffFetch = useBffFetchClient()
  const [answer, setAnswer] = useState<SearchAnswer | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [failedQuery, setFailedQuery] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const abortControllerRef = useRef<AbortController | null>(null)
  const serviceRef = useRef(new ProductSearchBffService(bffFetch))

  useEffect(() => {
    if (query.length < MIN_SEARCH_QUERY_LENGTH) {
      abortControllerRef.current?.abort()
      return
    }

    const timeoutId = setTimeout(() => {
      abortControllerRef.current?.abort()
      const controller = new AbortController()
      abortControllerRef.current = controller

      setIsLoading(true)
      serviceRef.current
        .searchProducts({ query })
        .then((data) => {
          if (!controller.signal.aborted) {
            setAnswer({ query, results: data })
            setFailedQuery(null)
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setFailedQuery(query)
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setIsLoading(false)
          }
        })
    }, SEARCH_DEBOUNCE_MS)

    return () => clearTimeout(timeoutId)
  }, [query, attempt])

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort()
    }
  }, [])

  const shouldSearch = query.length >= MIN_SEARCH_QUERY_LENGTH
  const isError = shouldSearch && failedQuery === query
  const shownAnswer = shouldSearch && !isError ? answer : null

  return {
    results: shownAnswer?.results ?? null,
    resultsQuery: shownAnswer?.query ?? null,
    isLoading: shouldSearch ? isLoading : false,
    isError,
    retry: () => {
      setFailedQuery(null)
      setAttempt((count) => count + 1)
    },
  }
}
