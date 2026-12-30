'use client'

import * as React from 'react'
import { useTranslations, useLocale } from 'next-intl'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { VisuallyHidden } from '@radix-ui/react-visually-hidden'
import { Link, useRouter } from '@/lib/navigation'
import { Logo } from '../ui/logo'
import { Button } from '../ui/button'
import { cn } from '@/lib/utils'
import {
  MAX_SEARCH_QUERY_LENGTH,
  MIN_SEARCH_QUERY_LENGTH,
  SEARCH_PARAM_QUERY,
} from '@config/constants'
import { useProductSearch } from '@/features/searchResults/use-product-search'
import { ProductCard } from '@/components/ui/product-card'
import SearchIcon from '@/public/icons/search.svg'
import CloseIcon from '@/public/icons/close.svg'
import ChevronLeftIcon from '@/public/icons/chevron-left.svg'

interface SearchPopupProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

function SuggestionItem({
  suggestion,
  query,
  onClick,
}: {
  suggestion: string
  query: string
  onClick: () => void
}) {
  const lowerSuggestion = suggestion.toLowerCase()
  const lowerQuery = query.toLowerCase()
  const matchIndex = lowerSuggestion.indexOf(lowerQuery)

  return (
    <li>
      <button
        type='button'
        onClick={onClick}
        data-search-option
        className='flex cursor-pointer items-center gap-2 lord-of-the-focus-ring text-left text-sm text-gray-700 hover:text-gray-950'
      >
        <SearchIcon className='size-4 flex-shrink-0 text-gray-400' />
        <span>
          {matchIndex >= 0 ? (
            <>
              {suggestion.slice(0, matchIndex)}
              <span className='font-bold'>
                {suggestion.slice(matchIndex, matchIndex + lowerQuery.length)}
              </span>
              {suggestion.slice(matchIndex + lowerQuery.length)}
            </>
          ) : (
            suggestion
          )}
        </span>
      </button>
    </li>
  )
}

const boldRenderer = (chunks: React.ReactNode) => (
  <span className='font-bold'>{chunks}</span>
)

// Arrow keys move focus through suggestions and product cards, and back up to the input
function moveFocus(
  event: React.KeyboardEvent,
  input: HTMLInputElement | null,
  results: HTMLElement | null,
  setQuery: React.Dispatch<React.SetStateAction<string>>
) {
  const options = Array.from(
    results?.querySelectorAll<HTMLElement>('[data-search-option]') ?? []
  )
  const index = options.indexOf(event.target as HTMLElement)
  if (index >= 0 && typeIntoInput(event, input, setQuery)) {
    return
  }
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  if (!step || options.length === 0) {
    return
  }
  if (index < 0 && (event.target !== input || step < 0)) {
    return
  }
  event.preventDefault()
  const next = index + step
  if (next < 0) {
    input?.focus()
  } else {
    options[Math.min(next, options.length - 1)]?.focus()
  }
}

// Typing on a focused option keeps editing the search term
function typeIntoInput(
  event: React.KeyboardEvent,
  input: HTMLInputElement | null,
  setQuery: React.Dispatch<React.SetStateAction<string>>
) {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return false
  }
  const printable = event.key.length === 1 && event.key !== ' '
  if (!printable && event.key !== 'Backspace') {
    return false
  }
  event.preventDefault()
  setQuery((query) => (printable ? query + event.key : query.slice(0, -1)))
  input?.focus()
  return true
}

export function SearchPopup({ open, onOpenChange }: SearchPopupProps) {
  const t = useTranslations('common')
  const tResults = useTranslations('searchResults')
  const locale = useLocale()
  const router = useRouter()
  const [query, setQuery] = React.useState('')
  const inputRef = React.useRef<HTMLInputElement>(null)
  const resultsRef = React.useRef<HTMLDivElement>(null)
  const resultsId = React.useId()
  const hintId = React.useId()
  // Measured and searched as the results page reads it: without surrounding spaces
  const term = query.trim()
  // The search refuses a longer term: none is sent, and the status says why
  const isTooLong = term.length > MAX_SEARCH_QUERY_LENGTH
  const search = useProductSearch(isTooLong ? '' : term)
  const hasQuery = term.length >= MIN_SEARCH_QUERY_LENGTH && !isTooLong
  const isError = hasQuery && search.isError
  // The hook keeps its last answer until a new one lands: show it only for the term in the field
  const results =
    !isError && search.resultsQuery === term ? search.results : null
  // The results page loading: the dialog stays open with its loading status until it is in
  const [isOpening, startOpening] = React.useTransition()
  // Closed without fading out: while it fades, the rest of the page is hidden and the new page's announcements lost
  const [isLeaving, setIsLeaving] = React.useState(false)
  const isWaiting =
    isOpening || (hasQuery && (search.isLoading || (!results && !isError)))
  const resultsUrl = `/search?${SEARCH_PARAM_QUERY}=${encodeURIComponent(term)}`
  const openResults = (navigate: () => void) => {
    setIsLeaving(true)
    startOpening(() => {
      navigate()
      onOpenChange(false)
    })
  }
  const showResults = hasQuery && !isWaiting && !isError

  const suggestions = results?.suggestions ?? []
  const hasResults =
    results && (suggestions.length > 0 || results.products.length > 0)

  const handleOpenChange = (value: boolean) => {
    if (!value) {
      setQuery('')
    }
    onOpenChange(value)
  }

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={handleOpenChange}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className='fixed inset-0 z-(--z-modal) bg-black/50 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0' />
        <DialogPrimitive.Content
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            setIsLeaving(false)
            inputRef.current?.focus()
          }}
          // One handler for the input and the results: moveFocus acts only on those two
          onKeyDown={(e) =>
            moveFocus(e, inputRef.current, resultsRef.current, setQuery)
          }
          className={cn(
            'fixed inset-x-0 top-0 z-(--z-modal) max-h-dvh overflow-y-auto bg-white shadow-lg',
            !isLeaving &&
              'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-top',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top',
            'duration-200'
          )}
        >
          <VisuallyHidden>
            <DialogPrimitive.Title>
              {t('searchPlaceholder')}
            </DialogPrimitive.Title>
            <DialogPrimitive.Description>
              {t('searchPlaceholder')}
            </DialogPrimitive.Description>
          </VisuallyHidden>

          {/* Top bar - 136px */}
          <div className='flex h-auto w-full items-center justify-between gap-[15px] p-2 px-5 lg:h-[136px] lg:gap-6 lg:p-0 lg:px-[30px]'>
            {/* Logo (desktop) / Back chevron (mobile) */}
            <div className='flex flex-shrink-0 items-center'>
              <div className='hidden lg:block'>
                <Logo
                  src='/logo.svg'
                  href='/'
                  className='h-12 w-40'
                />
              </div>
              <DialogPrimitive.Close className='flex cursor-pointer items-center justify-center text-gray-950 lg:hidden'>
                <ChevronLeftIcon className='size-6' />
                <span className='sr-only'>{t('close')}</span>
              </DialogPrimitive.Close>
            </div>

            {/* Search Input */}
            <form
              className='relative mx-auto flex h-12 w-full max-w-[920px] flex-1 items-center gap-3 rounded-full bg-gray-100 px-4 lg:mx-[70px]'
              onSubmit={(e) => {
                e.preventDefault()
                if (term.length >= MIN_SEARCH_QUERY_LENGTH) {
                  openResults(() => router.push(resultsUrl))
                }
              }}
            >
              <button
                type='submit'
                aria-label={t('submitSearch')}
                className='size-6'
              >
                <SearchIcon />
              </button>
              <input
                type='text'
                placeholder={t('searchPlaceholder')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                ref={inputRef}
                aria-label={t('searchPlaceholder')}
                aria-describedby={hintId}
                aria-controls={showResults ? resultsId : undefined}
                className='w-full border-none bg-transparent text-sm leading-normal font-normal text-gray-900 outline-none placeholder:text-gray-500'
              />
              <span
                id={hintId}
                className='sr-only'
              >
                {t('searchKeyboardHint')}
              </span>
            </form>

            {/* Close Button - Desktop only */}
            <DialogPrimitive.Close className='hidden flex-shrink-0 cursor-pointer items-center gap-2 text-base text-gray-950 underline transition-colors hover:text-gray-700 lg:flex'>
              <span>{t('close')}</span>
              <CloseIcon className='size-6' />
            </DialogPrimitive.Close>
          </div>

          <div
            className={cn(
              (isWaiting || isError || isTooLong) &&
                'flex min-h-[400px] flex-col items-center justify-center gap-6 border-t border-gray-100 px-5 py-6 lg:px-[30px]'
            )}
          >
            {/* Mounted with the dialog, empty: the first term's loading and later changes are announced */}
            <p
              role='status'
              className='text-center text-sm text-gray-500'
            >
              {isTooLong
                ? tResults('errors.queryMaxLength', {
                    max: MAX_SEARCH_QUERY_LENGTH,
                  })
                : isWaiting
                  ? t('loading')
                  : isError
                    ? tResults('loadError')
                    : results && (
                        // The outcome is shown below already: only announced
                        <span className='sr-only'>
                          {hasResults
                            ? tResults('productsFound', {
                                count: results.total,
                              })
                            : t.rich('noSearchProducts', {
                                query,
                                bold: boldRenderer,
                              })}
                        </span>
                      )}
            </p>
            {!isWaiting && isError && (
              <Button
                variant='secondary'
                scheme='black'
                onClick={() => {
                  search.retry()
                  // The button goes away while the retry loads: keep focus in the field
                  inputRef.current?.focus()
                }}
              >
                {tResults('retry')}
              </Button>
            )}
          </div>

          {/* Search Results */}
          {showResults && (
            <div
              id={resultsId}
              ref={resultsRef}
              className='border-t border-gray-100 px-5 py-6 lg:px-[30px]'
            >
              {results && !hasResults && (
                <div className='mx-auto flex min-h-[400px] w-full max-w-[1640px] items-center justify-center'>
                  <p className='text-sm text-gray-500'>
                    {t.rich('noSearchProducts', {
                      query,
                      bold: boldRenderer,
                    })}
                  </p>
                </div>
              )}

              {hasResults && (
                <div className='relative'>
                  <div className='mx-auto flex w-full max-w-[1640px] flex-col gap-4 lg:flex-row lg:justify-center lg:gap-12'>
                    {/* Suggestions */}
                    <div className='flex shrink-0 flex-col items-start gap-3 lg:w-[250px]'>
                      <h3 className='text-xs font-bold tracking-wider text-gray-950 uppercase'>
                        {t('suggestions')}
                      </h3>
                      {suggestions.length > 0 ? (
                        <ul
                          aria-label={t('suggestions')}
                          className='flex flex-col gap-2'
                        >
                          {suggestions.map((suggestion) => (
                            <SuggestionItem
                              key={suggestion}
                              suggestion={suggestion}
                              query={query}
                              onClick={() => {
                                setQuery(suggestion)
                                inputRef.current?.focus()
                              }}
                            />
                          ))}
                        </ul>
                      ) : (
                        <p className='text-sm text-gray-500'>
                          {t.rich('noSuggestions', {
                            bold: boldRenderer,
                          })}
                        </p>
                      )}
                    </div>

                    {/* Product cards grid */}
                    <div className='flex max-w-[860px] min-w-0 flex-1 flex-col gap-4'>
                      <h3 className='text-xs font-bold tracking-wider text-gray-950 uppercase'>
                        {t('products')}
                      </h3>
                      {results.products.length > 0 ? (
                        <div className='grid grid-cols-2 gap-[15px] lg:grid-cols-4 lg:gap-[30px]'>
                          {results.products.map((product) => (
                            <ProductCard
                              key={product.id}
                              data={product}
                              locale={locale}
                              imageClassName='lg:h-60 lg:min-h-0 lg:grow-0 lg:basis-auto'
                              onClick={() => onOpenChange(false)}
                              data-search-option
                            />
                          ))}
                        </div>
                      ) : (
                        <p className='text-sm text-gray-500'>
                          {t.rich('noSearchProducts', {
                            query,
                            bold: boldRenderer,
                          })}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {hasResults && (
                <div className='mt-8 flex justify-center'>
                  <Button
                    variant='secondary'
                    scheme='red'
                    asChild
                    className='border-rose-700 text-gray-950 hover:text-gray-950'
                  >
                    <Link
                      href={resultsUrl}
                      onClick={(e) => {
                        // A new tab or window opens as a plain link would
                        if (
                          e.button !== 0 ||
                          e.metaKey ||
                          e.ctrlKey ||
                          e.shiftKey ||
                          e.altKey
                        ) {
                          return
                        }
                        e.preventDefault()
                        openResults(() => router.push(resultsUrl))
                      }}
                    >
                      {t('showAllResults')}
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
