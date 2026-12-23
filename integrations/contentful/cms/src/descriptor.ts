import { defineIntegration } from '@core/integration-kit'

export const descriptor = defineIntegration({
  category: 'cms',
  name: 'Contentful',
  description: 'Pages, header and footer from a Contentful space.',
  env: [
    'CONTENTFUL_SPACE',
    'CONTENTFUL_ENVIRONMENT',
    'CONTENTFUL_ACCESS_TOKEN',
  ],
  optionalEnv: ['CONTENTFUL_PREVIEW_ACCESS_TOKEN', 'CONTENTFUL_API_HOST'],
  secrets: ['CONTENTFUL_ACCESS_TOKEN', 'CONTENTFUL_PREVIEW_ACCESS_TOKEN'],
  options: {
    apiHost: {
      description:
        "The host of Contentful's GraphQL API, e.g. 'graphql.eu.contentful.com' for a space with EU data residency.",
      default: 'graphql.contentful.com',
      env: 'CONTENTFUL_API_HOST',
    },
  },
})
