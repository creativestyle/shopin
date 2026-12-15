// What setup writes for a demo with mock and commercetools (commerce, auth) and Algolia (search); the requires are
// the real descriptors'
export const build = {
  integrations: {
    commerce: [
      { id: 'mock', name: 'Mock', description: 'Sample catalog' },
      {
        id: 'commercetools',
        name: 'commercetools',
        description: 'A commercetools project',
      },
    ],
    search: [
      {
        id: 'algolia',
        name: 'Algolia',
        description: 'An Algolia index',
        requires: { commerce: 'commercetools' },
      },
    ],
    cms: [],
    psp: [],
    auth: [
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
  selections: ['commercetools_algolia_none_none_commercetools'],
}
