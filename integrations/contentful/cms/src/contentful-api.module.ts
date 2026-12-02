import { checkEndpoint, port } from '@core/integration-kit'
import { graphqlClientProviders } from './client/graphql-client.module'
import { LayoutService, PageService } from './services'
import { contentfulErrorMeaning } from './errors'

/** Contentful cms port. Options (space, environment, tokens) arrive as PortOptions. */
export default port('cms', {
  // the GraphQL client sends the token per call (delivery or preview) and keeps no state: one per process
  shared: graphqlClientProviders,
  providers: [PageService, LayoutService],
  inject: [PageService, LayoutService],
  useFactory: (pageService: PageService, layoutService: LayoutService) => ({
    pageService,
    layoutService,
  }),
  // Contentful's errors as the shopper gets them (its 4xx are the shop's setup: 502)
  errors: contentfulErrorMeaning,
  // once at boot: the space's environment answers a GraphQL query with the delivery token
  probe: (_cms, options) =>
    checkEndpoint(
      `https://graphql.contentful.com/content/v1/spaces/${options.space}/environments/${options.environment}`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${options.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: '{ __typename }' }),
      },
      {
        // graphql.contentful.com is fixed: no variable sets the host
        credentials: 'CONTENTFUL_ACCESS_TOKEN',
        notFound: 'CONTENTFUL_SPACE, CONTENTFUL_ENVIRONMENT',
      }
    ),
})
