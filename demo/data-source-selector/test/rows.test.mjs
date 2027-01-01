import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildRows } from '../src/rows.ts'
import { build, withoutCommercetools } from './build.mjs'

test('lists each category with integrations by declared name and description, the current one selected', () => {
  const rows = buildRows(
    build,
    'commercetools_algolia_none_none_commercetools_none'
  )

  assert.deepEqual(
    rows.map(({ category, options }) => [
      category,
      options.map((o) => [o.name, o.description, o.selected]),
    ]),
    [
      [
        'commerce',
        [
          ['Mock', 'Sample catalog', false],
          ['commercetools', 'A commercetools project', true],
        ],
      ],
      ['search', [['Algolia', 'An Algolia index', true]]],
      [
        'auth',
        [
          ['Mock sign-in', 'Accounts in memory', false],
          ['commercetools', 'Own accounts', true],
        ],
      ],
    ]
  )
})

test('a choice no installed combination supports is disabled, with the facts of why (the page words them)', () => {
  const [commerce] = buildRows(
    build,
    'commercetools_algolia_none_none_commercetools_none'
  )
  const mock = commerce.options.find((o) => o.id === 'mock')

  // Algolia (the only search) requires commercetools: mock commerce can never work here
  assert.equal(mock.selection, undefined)
  assert.deepEqual(mock.unavailable, {
    category: 'search',
    name: 'Algolia',
    requires: { category: 'commerce', name: 'commercetools' },
  })
  // no developer text (setup commands, English) for a visitor
  assert.equal('reason' in mock, false)
})

test('a choice that works only with another category switched says so before it is chosen', () => {
  // mock and commercetools, no search: each sign-in requires its own commerce, so both switch together; the
  // visitor's other choices (Contentful) stay
  const cms = [
    { id: 'mock', name: 'Mock content', description: 'Sample pages' },
    { id: 'contentful', name: 'Contentful', description: 'A Contentful space' },
  ]
  const coupled = {
    integrations: { ...build.integrations, search: [], cms },
    selections: ['mock', 'commercetools'].flatMap((platform) =>
      cms.map(({ id }) => `${platform}_none_${id}_none_${platform}_none`)
    ),
  }
  const [commerce] = buildRows(coupled, 'mock_none_contentful_none_mock_none')
  const commercetools = commerce.options.find((o) => o.id === 'commercetools')

  assert.equal(
    commercetools.selection,
    'commercetools_none_contentful_none_commercetools_none'
  )
  assert.deepEqual(commercetools.alsoSwitches, ['auth'])
})

test('an integration the demo started without is not configured and cannot be chosen; the others still can', () => {
  const { build, current, leftOut } = withoutCommercetools
  const [commerce] = buildRows(build, current, leftOut)
  const option = (id) => commerce.options.find((o) => o.id === id)

  assert.equal(option('commercetools').unavailable, 'not-configured')
  assert.equal(option('commercetools').selection, undefined)
  assert.equal(option('mock').unavailable, undefined)
  assert.equal(option('mock').selection, current)
})

test('leaving an integration out removes only the selections that name it', () => {
  const { build, current, leftOut } = withoutCommercetools
  const [, search] = buildRows(build, current, leftOut)
  const mock = search.options.find((o) => o.id === 'mock')

  // the visitor is not on it, and it names no left-out integration
  assert.equal(mock.selection, 'mock_mock_none_none_mock_none')
})

test('an integration left out only because it requires one left out keeps the requires reason', () => {
  const { build, current, leftOut } = withoutCommercetools
  const [, search] = buildRows(build, current, leftOut)
  const algolia = search.options.find((o) => o.id === 'algolia')

  assert.equal(algolia.selection, undefined)
  assert.deepEqual(algolia.unavailable, {
    category: 'search',
    name: 'Algolia',
    requires: { category: 'commerce', name: 'commercetools' },
  })
})
