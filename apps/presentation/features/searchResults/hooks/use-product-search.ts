'use client'

import { useState, useEffect, useRef } from 'react'
import { useBffFetchClient } from '@/lib/bff/core/bff-fetch-client'
import {
  ProductSearchBffService,
  type ProductSearchParams,
} from '../lib/product-search-service'
import type { ProductSearchResponse } from '@core/contracts/product-search/product-search'
import { MIN_SEARCH_QUERY_LENGTH } from '@config/constants'

const SEARCH_DEBOUNCE_MS = 300

type SearchOptions = Omit<ProductSearchParams, 'query'>

interface UseProductSearchResult {
  /**
   * The latest results; while a new query loads, those of the one before.
   * Null when the request failed.
   */
  results: ProductSearchResponse | null
  /** The query `results` answer. */
  resultsQuery: string | null
  /** Whether `results` answer this query and these options, not earlier ones. */
  isCurrent: boolean
  isLoading: boolean
  /** Whether the last request for this query and these options failed. */
  isError: boolean
  /** Sends the failed request again. */
  retry: () => void
}

interface SearchAnswer {
  query: string
  key: string
  results: ProductSearchResponse
}

const requestKey = (query: string, params?: SearchOptions) =>
  JSON.stringify([query, params ?? null])

export function useProductSearch(
  query: string,
  params?: SearchOptions
): UseProductSearchResult {
  const bffFetch = useBffFetchClient()
  const [answer, setAnswer] = useState<SearchAnswer | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [failedKey, setFailedKey] = useState<string | null>(null)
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
        .searchProducts({
          query,
          ...params,
        })
        .then((data) => {
          if (!controller.signal.aborted) {
            setAnswer({ query, key: requestKey(query, params), results: data })
            setFailedKey(null)
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setFailedKey(requestKey(query, params))
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setIsLoading(false)
          }
        })
    }, SEARCH_DEBOUNCE_MS)

    return () => clearTimeout(timeoutId)
  }, [query, params, attempt])

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort()
    }
  }, [])

  const shouldSearch = query.length >= MIN_SEARCH_QUERY_LENGTH
  const isError = shouldSearch && failedKey === requestKey(query, params)
  const shownAnswer = shouldSearch && !isError ? answer : null

  return {
    results: shownAnswer?.results ?? null,
    resultsQuery: shownAnswer?.query ?? null,
    isCurrent: shownAnswer?.key === requestKey(query, params),
    isLoading: shouldSearch ? isLoading : false,
    isError,
    retry: () => {
      setFailedKey(null)
      setAttempt((count) => count + 1)
    },
  }
}
