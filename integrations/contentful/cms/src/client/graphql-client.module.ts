import { Module } from '@nestjs/common'
import { ConfigModule, ConfigService } from '@nestjs/config'
import { stripIgnoredCharacters } from 'graphql'
import { GraphQLClient } from 'graphql-request'
import {
  optionsToken,
  retryingFetch,
  type IntegrationOptions,
} from '@core/integration-kit'
import { descriptor } from '../descriptor'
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
export const createGraphQLClient = (
  tokens: ContentfulTokens,
  host: unknown = descriptor.options.apiHost?.default
) =>
  new GraphQLClient(
    `https://${host}/content/v1/spaces/${tokens.space}/environments/${tokens.environment}`,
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

/** The client on the shop config's `apiHost`, else CONTENTFUL_API_HOST, else the default; a malformed host stops the BFF at start. */
export function configuredClient(
  tokens: ContentfulTokens,
  options: IntegrationOptions,
  config: ConfigService
) {
  const host =
    options.apiHost ?? (config.get<string>('CONTENTFUL_API_HOST') || undefined)
  if (
    host !== undefined &&
    !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(String(host))
  ) {
    throw new Error(
      `CONTENTFUL_API_HOST (or apiHost in the shop config's cms options) must be a host name without scheme, port or path, not ${JSON.stringify(host)}.`
    )
  }
  return createGraphQLClient(tokens, host)
}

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
      inject: [
        CONTENTFUL_TOKENS,
        optionsToken('CONTENTFUL_SERVICE_PROVIDER'),
        ConfigService,
      ],
      useFactory: configuredClient,
    },
  ],
  exports: [ContentfulGraphQLClientService],
})
export class GraphQLClientModule {}
