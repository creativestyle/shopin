import { Module } from '@nestjs/common'
import { ConfigModule, ConfigService } from '@nestjs/config'
import { stripIgnoredCharacters } from 'graphql'
import { GraphQLClient } from 'graphql-request'
import { retryingFetch } from '@core/integration-kit'
import { ContentfulGraphQLClientService } from './contentful-graphql-client.service'
import {
  GRAPHQL_CLIENT,
  CONTENTFUL_TOKENS,
  type ContentfulTokens,
} from './graphql-client.tokens'

/** How long a Contentful call may take before it is aborted and answers 504 */
export const CONTENTFUL_TIMEOUT_MS = 10_000

/**
 * Every Contentful call is a read: retried on a network error, 502, 503 or a short 429 (`retryingFetch`). Contentful
 * gives a 429's wait in whole seconds in X-Contentful-RateLimit-Reset, not in Retry-After.
 */
const retryingRead = retryingFetch(() => true, 'x-contentful-ratelimit-reset')

/**
 * The client on the platform's own fetch (graphql-request would fall back to cross-fetch, whose failures the
 * error classifier doesn't know), each call with one timeout over all its attempts.
 */
export const createGraphQLClient = (tokens: ContentfulTokens) =>
  new GraphQLClient(
    `https://graphql.contentful.com/content/v1/spaces/${tokens.space}/environments/${tokens.environment}`,
    {
      fetch: (...[input, init]: Parameters<typeof fetch>) =>
        retryingRead(input, {
          ...init,
          signal: AbortSignal.timeout(CONTENTFUL_TIMEOUT_MS),
        }),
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
  )

@Module({
  imports: [ConfigModule],
  providers: [
    ContentfulGraphQLClientService,
    {
      provide: CONTENTFUL_TOKENS,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): ContentfulTokens => ({
        space: configService.getOrThrow<string>('CONTENTFUL_SPACE'),
        environment: configService.getOrThrow<string>('CONTENTFUL_ENVIRONMENT'),
        accessToken: configService.getOrThrow<string>(
          'CONTENTFUL_ACCESS_TOKEN'
        ),
        previewAccessToken: configService.get<string>(
          'CONTENTFUL_PREVIEW_ACCESS_TOKEN'
        ),
      }),
    },
    {
      provide: GRAPHQL_CLIENT,
      inject: [CONTENTFUL_TOKENS],
      useFactory: createGraphQLClient,
    },
  ],
  exports: [ContentfulGraphQLClientService],
})
export class GraphQLClientModule {}
