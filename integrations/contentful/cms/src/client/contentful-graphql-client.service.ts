import {
  Injectable,
  Inject,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common'
import { ClientError } from 'graphql-request'
import type { RequestDocument } from 'graphql-request'
import type { GraphQLClient } from 'graphql-request'
import {
  GRAPHQL_CLIENT,
  CONTENTFUL_TOKENS,
  type ContentfulTokens,
} from './graphql-client.tokens'

export interface ContentfulRequestOptions {
  preview?: boolean
}

/**
 * The links of an answer that holds data and only `UNRESOLVABLE_LINK` errors: an entry links to one that is
 * unpublished or gone, and Contentful answers null in its place. Undefined for any other error.
 */
export function unresolvableLinks(error: unknown): unknown[] | undefined {
  if (
    !(error instanceof ClientError) ||
    error.response.status >= 300 ||
    error.response.data == null
  ) {
    return undefined
  }
  const links = (error.response.errors ?? []).map(
    (graphQLError) =>
      (
        graphQLError.extensions as
          | { contentful?: { code?: unknown; details?: unknown } }
          | undefined
      )?.contentful
  )
  return links.length > 0 &&
    links.every((link) => link?.code === 'UNRESOLVABLE_LINK')
    ? links.map((link) => link?.details)
    : undefined
}

/**
 * Centralized GraphQL client for Contentful. Picks delivery vs preview token
 * based on options.preview so services only pass the flag and never touch tokens.
 */
@Injectable()
export class ContentfulGraphQLClientService {
  private readonly logger = new Logger(ContentfulGraphQLClientService.name)

  constructor(
    @Inject(GRAPHQL_CLIENT) private readonly client: GraphQLClient,
    @Inject(CONTENTFUL_TOKENS) private readonly tokens: ContentfulTokens
  ) {}

  async request<T>(
    document: RequestDocument,
    variables?: Record<string, unknown>,
    options?: ContentfulRequestOptions
  ): Promise<T> {
    const preview = options?.preview === true
    if (preview && !this.tokens.previewAccessToken) {
      throw new ServiceUnavailableException(
        'Content preview is not configured. Set CONTENTFUL_PREVIEW_ACCESS_TOKEN so the BFF can use the Contentful Preview API for draft content.'
      )
    }
    const token = preview
      ? this.tokens.previewAccessToken!
      : this.tokens.accessToken
    try {
      return await this.client.request<T>(document, variables, {
        authorization: `Bearer ${token}`,
      })
    } catch (error) {
      const links = unresolvableLinks(error)
      if (!links) {
        throw error
      }
      // The rest of the answer stands: what linked there goes without the link
      this.logger.warn(
        { links },
        'Contentful left out links to entries or assets it cannot resolve'
      )
      return (error as ClientError).response.data as T
    }
  }
}
