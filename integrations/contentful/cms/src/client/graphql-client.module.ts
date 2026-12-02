import type { Provider } from '@nestjs/common'
import { PortOptions } from '@core/integration-kit'
import type { ContentfulOptions } from '../env'
import { stripIgnoredCharacters } from 'graphql'
import { GraphQLClient } from 'graphql-request'
import { ContentfulGraphQLClientService } from './contentful-graphql-client.service'
import { GRAPHQL_CLIENT } from './graphql-client.tokens'

/** The Contentful client providers: the cms port's `shared` ones (they keep no shopper state; the token goes per call). */
export const graphqlClientProviders: Provider[] = [
  ContentfulGraphQLClientService,
  {
    provide: GRAPHQL_CLIENT,
    inject: [PortOptions],
    useFactory: (o: ContentfulOptions) =>
      new GraphQLClient(
        `https://graphql.contentful.com/content/v1/spaces/${o.space}/environments/${o.environment}`,
        {
          requestMiddleware: (request) => {
            if (!request.body) {
              return request
            }
            const parsed = JSON.parse(request.body.toString())
            if (typeof parsed.query === 'string') {
              parsed.query = stripIgnoredCharacters(parsed.query)
            }
            return { ...request, body: JSON.stringify(parsed) }
          },
        }
      ),
  },
]
