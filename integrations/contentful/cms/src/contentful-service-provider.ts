import type { CredentialsCheck, Port } from '@core/integration-kit'
import { Injectable, Logger } from '@nestjs/common'
import { ClientError } from 'graphql-request'
import { ContentfulGraphQLClientService } from './client/contentful-graphql-client.service'
import type { ContentfulServiceProvider } from './interfaces'
import { PageService, LayoutService } from './services'

@Injectable()
export class ContentfulServiceProviderImpl
  implements ContentfulServiceProvider, Port<'cms'>
{
  constructor(
    private readonly pageService: PageService,
    private readonly layoutService: LayoutService
  ) {}

  getServices() {
    return {
      pageService: this.pageService,
      layoutService: this.layoutService,
    }
  }
}

/** Contentful's check at start, a singleton: false when Contentful rejected the delivery token (401). */
@Injectable()
export class ContentfulCredentialsCheck implements CredentialsCheck {
  constructor(private readonly client: ContentfulGraphQLClientService) {}

  async check(): Promise<boolean> {
    try {
      await this.client.request('{ __typename }')
      return true
    } catch (error) {
      if (error instanceof ClientError && error.response.status === 401) {
        return false
      }
      new Logger('ContentfulCredentials').warn(
        // only the status: graphql-request's message carries the whole request
        `Could not check the Contentful credentials at start: ${error instanceof ClientError ? `it answered ${error.response.status}` : error instanceof Error ? error.message : String(error)}`
      )
      return true
    }
  }
}
