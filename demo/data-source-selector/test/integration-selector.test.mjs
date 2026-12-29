import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { JSDOM } from 'jsdom'
import { getByRole } from '@testing-library/dom'
// Node strips types, not JSX: the package's test script compiles into .test first
import { IntegrationSelector } from '../.test/components/integration-selector.js'
import { build, withoutCommercetools } from './build.mjs'

const labels = {
  title: 'Integrations',
  intro: 'Pick one per category',
  select: 'Select',
  selected: 'Selected',
  currentSelection: 'Current:',
  alsoSwitches: 'Also switches:',
  notAvailable: 'Not available',
  requires: 'requires',
  notConfigured: 'Not configured here',
  categories: {
    commerce: 'Commerce',
    search: 'Search',
    cms: 'Content',
    psp: 'Payment',
    auth: 'Sign-in',
  },
}

/** The rendered switcher, as a document to query the way assistive tech reads it */
const render = (build, current, leftOut) =>
  new JSDOM(
    renderToStaticMarkup(
      createElement(IntegrationSelector, { build, current, leftOut, labels })
    )
  ).window.document.body

/** A commerce option's button: its accessible name is the integration's name and the button's text */
const button = (container, name) =>
  getByRole(getByRole(container, 'group', { name: 'Commerce' }), 'button', {
    name: new RegExp(`^${name} (Select|Selected)$`),
  })

/** The text of what a button's aria-describedby names */
const description = (el) =>
  el.ownerDocument.getElementById(el.getAttribute('aria-describedby'))
    ?.textContent ?? ''

const page = render(build, 'commercetools_algolia_none_none_commercetools_none')

test('an option no installed combination supports is marked disabled, its reason as its description', () => {
  const mock = button(page, 'Mock')
  assert.equal(mock.getAttribute('aria-disabled'), 'true')
  assert.ok(
    description(mock).includes(
      'Not available: Algolia (Search) requires commercetools (Commerce)'
    )
  )
})

test('an option that can be chosen is not disabled, chosen or not', () => {
  // no search: mock and commercetools commerce both work, each with its own sign-in
  const both = render(
    {
      integrations: { ...build.integrations, search: [] },
      selections: [
        'mock_none_none_none_mock_none',
        'commercetools_none_none_none_commercetools_none',
      ],
    },
    'commercetools_none_none_none_commercetools_none'
  )
  for (const name of ['Mock', 'commercetools']) {
    assert.notEqual(button(both, name).getAttribute('aria-disabled'), 'true')
  }
})

test("an option shows its integration's description", () => {
  assert.ok(description(button(page, 'Mock')).includes('Sample catalog'))
})

test('an option the demo started without is marked disabled, not configured as its description', () => {
  const { build, current, leftOut } = withoutCommercetools
  const commercetools = button(render(build, current, leftOut), 'commercetools')
  assert.equal(commercetools.getAttribute('aria-disabled'), 'true')
  assert.ok(description(commercetools).includes(labels.notConfigured))
})
