// What setup writes for a demo with mock and commercetools (commerce, auth) and Algolia (search); the requires are
// the real descriptors'
export const build = {
  integrations: {
    'commerce': [
      { id: 'mock', name: 'Mock', description: 'Sample catalog' },
      {
        id: 'commercetools',
        name: 'commercetools',
        description: 'A commercetools project',
      },
    ],
    'search': [
      {
        id: 'algolia',
        name: 'Algolia',
        description: 'An Algolia index',
        requires: { commerce: 'commercetools' },
      },
    ],
    'cms': [],
    'psp': [],
    'bot-protection': [],
    'auth': [
      {
        id: 'mock',
        name: 'Mock sign-in',
        description: 'Accounts in memory',
        requires: { commerce: 'mock' },
      },
      {
        id: 'commercetools',
        name: 'commercetools',
        description: 'Own accounts',
        requires: { commerce: 'commercetools' },
      },
    ],
  },
  selections: ['commercetools_algolia_none_none_commercetools_none'],
}

// The same demo with a second, mock search, started without commercetools' variables: the BFF leaves out the
// commercetools commerce and sign-in (their own variables unset), and Algolia only because it requires commercetools.
// The visitor is on the selection without search, so the mock search leads to another choosable selection
export const withoutCommercetools = {
  build: {
    integrations: {
      ...build.integrations,
      search: [
        ...build.integrations.search,
        {
          id: 'mock',
          name: 'Mock search',
          description: 'Searches the catalog',
        },
      ],
    },
    selections: [
      ...build.selections,
      'commercetools_mock_none_none_commercetools_none',
      'mock_mock_none_none_mock_none',
      'mock_none_none_none_mock_none',
    ],
  },
  current: 'mock_none_none_none_mock_none',
  leftOut: { commerce: ['commercetools'], auth: ['commercetools'] },
}
