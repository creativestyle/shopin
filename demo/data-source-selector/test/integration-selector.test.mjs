import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
// Node strips types, not JSX: the package's test script builds dist first
import { IntegrationSelector } from '../dist/components/integration-selector.js'
import { build } from './build.mjs'

const labels = {
  title: 'Integrations',
  intro: 'Pick one per category',
  select: 'Select',
  selected: 'Selected',
  currentSelection: 'Current:',
  alsoSwitches: 'Also switches:',
  notAvailable: 'Not available',
  requires: 'requires',
  categories: {
    commerce: 'Commerce',
    search: 'Search',
    cms: 'Content',
    psp: 'Payment',
    auth: 'Sign-in',
  },
}

/** The markup of one option: from its name heading to the end of its button */
function option(html, name) {
  const start = html.indexOf(`>${name}</h4>`)
  assert.notEqual(start, -1, `no option named ${name}`)
  return html.slice(start, html.indexOf('</button>', start))
}

const html = renderToStaticMarkup(
  createElement(IntegrationSelector, {
    build,
    current: 'commercetools_algolia_none_none_commercetools',
    labels,
  })
)

test('an option no installed combination supports is a disabled button', () => {
  assert.match(option(html, 'Mock'), /<button[^>]* disabled=""/)
  assert.doesNotMatch(option(html, 'commercetools'), /<button[^>]* disabled=""/)
})

test('a disabled option says why: which integration requires which', () => {
  const mock = option(html, 'Mock')
  for (const part of [
    'Not available',
    'Algolia (Search)',
    'requires',
    'commercetools (Commerce)',
  ]) {
    assert.ok(mock.includes(part), `the Mock option does not say ${part}`)
  }
})
