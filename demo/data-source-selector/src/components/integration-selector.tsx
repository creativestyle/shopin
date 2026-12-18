'use client'

import { useId } from 'react'
import { INTEGRATIONS_COOKIE } from '@config/constants'
import type { Category } from '@core/integration-kit'
import { buildRows, type LeftOut, type SwitcherBuild } from '../rows'

export interface IntegrationSelectorLabels {
  title: string
  intro: string
  select: string
  selected: string
  currentSelection: string
  /** e.g. "Also switches: auth" */
  alsoSwitches: string
  /** e.g. "Not available: Algolia (Search) requires commercetools (Commerce)" */
  notAvailable: string
  requires: string
  /** e.g. "Not available: not configured in this demo" */
  notConfigured: string
  categories: Record<Category, string>
}

export interface IntegrationSelectorProps {
  build: SwitcherBuild
  /** The visitor's selection, encoded */
  current: string
  /** What the BFF left out of this demo */
  leftOut?: LeftOut
  labels: IntegrationSelectorLabels
}

/** Switches this visitor's integrations at once: a cookie the next request uses, no rebuild or restart. */
function choose(selection: string) {
  const expires = new Date()
  expires.setFullYear(expires.getFullYear() + 1)
  document.cookie = `${INTEGRATIONS_COOKIE}=${selection}; expires=${expires.toUTCString()}; path=/; SameSite=Lax`
  window.location.reload()
}

export function IntegrationSelector({
  build,
  current,
  leftOut,
  labels,
}: IntegrationSelectorProps) {
  const id = useId()
  const rows = buildRows(build, current, leftOut)

  return (
    <div className='bg-white rounded-lg shadow p-6'>
      <h2 className='text-xl font-semibold mb-4'>{labels.title}</h2>
      <p className='text-gray-600 mb-4'>{labels.intro}</p>

      {rows.map(({ category, options }) => {
        const headingId = `${id}-${category}`
        return (
          <section
            key={category}
            className='mb-6'
          >
            <h3
              id={headingId}
              className='font-semibold mb-2'
            >
              {labels.categories[category]}
            </h3>
            <div
              role='group'
              aria-labelledby={headingId}
              className='space-y-3'
            >
              {options.map((option) => {
                const nameId = `${headingId}-${option.id}-name`
                const buttonId = `${headingId}-${option.id}-button`
                const descriptionId = `${headingId}-${option.id}-description`
                const named = ({
                  name,
                  category: c,
                }: {
                  name: string
                  category: Category
                }) => `${name} (${labels.categories[c]})`
                const { unavailable } = option
                const note = !option.selection
                  ? unavailable === 'not-configured'
                    ? labels.notConfigured
                    : unavailable
                      ? `${labels.notAvailable}: ${named(unavailable)} ${labels.requires} ${named(unavailable.requires)}`
                      : labels.notAvailable
                  : option.alsoSwitches.length
                    ? `${labels.alsoSwitches} ${option.alsoSwitches.map((c) => labels.categories[c]).join(', ')}`
                    : undefined
                return (
                  <div
                    key={option.id}
                    className='flex items-center justify-between p-3 border border-gray-300 rounded-lg'
                  >
                    <div>
                      <h4
                        id={nameId}
                        className='font-medium'
                      >
                        {option.name}
                      </h4>
                      <p
                        id={descriptionId}
                        className='text-sm text-gray-500'
                      >
                        {option.description}
                        {note && <span className='block'>{note}</span>}
                      </p>
                    </div>
                    <button
                      id={buttonId}
                      type='button'
                      aria-pressed={option.selected}
                      aria-labelledby={`${nameId} ${buttonId}`}
                      aria-describedby={descriptionId}
                      // not `disabled`: an unavailable option stays reachable by keyboard, so its reason is read out
                      aria-disabled={!option.selection || undefined}
                      className={`inline-flex items-center justify-center transition-all duration-200 box-border cursor-pointer px-6 py-3 text-sm font-bold leading-tight rounded-full aria-disabled:cursor-not-allowed aria-disabled:bg-gray-300 aria-disabled:text-gray-700 ${
                        option.selected
                          ? 'bg-gray-200 text-gray-900 border-2 border-gray-700'
                          : `bg-primary text-white shadow-sm ${option.selection ? 'hover:bg-secondary active:bg-primary' : ''}`
                      }`}
                      onClick={() =>
                        option.selection &&
                        !option.selected &&
                        choose(option.selection)
                      }
                    >
                      {option.selected ? labels.selected : labels.select}
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}

      <div className='mt-4 p-3 bg-blue-50 border border-blue-200 rounded-lg'>
        <p className='text-sm text-blue-700'>
          <strong>{labels.currentSelection}</strong>{' '}
          {rows
            .map(
              ({ category, options }) =>
                `${labels.categories[category]}: ${options.find((o) => o.selected)?.name ?? '-'}`
            )
            .join(' · ')}
        </p>
      </div>
    </div>
  )
}
