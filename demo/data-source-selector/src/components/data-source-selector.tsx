'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import {
  COMMERCE_SEARCH,
  type SwitcherCategory,
  type SwitcherOption,
} from '@demo/provider-switch/view'
import { writeProviderCookie } from '../cookies'

/**
 * The provider switch with its texts (`dataSourceSelector` in the storefront texts): per category the installed
 * integrations by their descriptors' names; choosing one writes that category's switch cookie.
 */
export function DataSourceSelector({
  rows,
}: {
  rows: readonly SwitcherCategory[]
}) {
  const t = useTranslations('dataSourceSelector')
  const id = useId()
  const headingId = `${id}-heading`

  // the commerce platform's own search has no descriptor: it is named in the page's language
  const name = (category: string, option: SwitcherOption) =>
    category === 'search' && option.id === COMMERCE_SEARCH
      ? t('commerceSearch')
      : option.label

  const choose = (cookie: string, provider: string) => {
    writeProviderCookie(cookie, provider)
    // Reload the page to apply the new provider
    window.location.reload()
  }

  return (
    <div className='bg-white rounded-lg shadow p-6'>
      <h2
        id={headingId}
        className='text-xl font-semibold mb-4'
      >
        {t('title')}
      </h2>
      <p className='text-gray-600 mb-4'>{t('intro')}</p>

      {rows.map((row) => {
        const rowId = `${id}-${row.category}`
        return (
          <section
            key={row.category}
            aria-labelledby={`${rowId}-heading`}
            className='mb-6'
          >
            <h3
              id={`${rowId}-heading`}
              className='text-lg font-semibold mb-2'
            >
              {t.has(`categories.${row.category}`)
                ? t(`categories.${row.category}`)
                : row.category}
            </h3>
            {row.unavailable && (
              <p className='text-sm text-red-700 mb-2'>
                {t('unavailable')} {row.unavailable}
              </p>
            )}
            <div
              role='group'
              aria-labelledby={`${rowId}-heading`}
              className='space-y-3'
            >
              {row.options.map((option) => {
                const nameId = `${rowId}-${option.id}-name`
                const buttonId = `${rowId}-${option.id}-button`
                const descriptionId = `${rowId}-${option.id}-description`
                const reasonId = `${rowId}-${option.id}-reason`
                const disabled = Boolean(option.disabledReason)
                return (
                  <div
                    key={option.id}
                    className='flex items-center justify-between gap-4 p-3 border border-gray-300 rounded-lg'
                  >
                    <div>
                      <h4
                        id={nameId}
                        className='font-medium'
                      >
                        {name(row.category, option)}
                      </h4>
                      {option.description && (
                        <p
                          id={descriptionId}
                          className='text-sm text-gray-500'
                        >
                          {option.description}
                        </p>
                      )}
                      {option.disabledReason && (
                        <p
                          id={reasonId}
                          className='text-sm text-gray-700'
                        >
                          {option.disabledReason}
                        </p>
                      )}
                    </div>
                    <button
                      id={buttonId}
                      type='button'
                      aria-pressed={option.selected}
                      disabled={disabled}
                      aria-labelledby={`${nameId} ${buttonId}`}
                      aria-describedby={
                        [
                          option.description ? descriptionId : '',
                          disabled ? reasonId : '',
                        ]
                          .filter(Boolean)
                          .join(' ') || undefined
                      }
                      className={`inline-flex items-center justify-center transition-all duration-200 box-border px-6 py-3 text-sm font-bold leading-tight rounded-full ${
                        option.selected
                          ? 'bg-gray-200 text-gray-900 border-2 border-gray-700'
                          : disabled
                            ? 'bg-gray-100 text-gray-500 cursor-not-allowed'
                            : 'cursor-pointer bg-primary text-white hover:bg-secondary active:bg-primary shadow-sm'
                      }`}
                      onClick={() =>
                        !option.selected && choose(row.cookie, option.id)
                      }
                    >
                      {option.selected ? t('selected') : t('select')}
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
