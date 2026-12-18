import type { CredentialsCheck, Port } from '@core/integration-kit'
import { Injectable, Logger } from '@nestjs/common'
import { ClientError } from 'graphql-request'
import { ContentfulGraphQLClientService } from './client/contentful-graphql-client.service'
import { DEMO_DATA_COMMAND } from './constants/demo-data'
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

/**
 * Contentful's check at start, a singleton: false when Contentful rejected the delivery token (401). A space without
 * SHOPin's content types is logged with the command that loads them.
 */
@Injectable()
export class ContentfulCredentialsCheck implements CredentialsCheck {
  constructor(private readonly client: ContentfulGraphQLClientService) {}

  async check(): Promise<boolean> {
    try {
      const { __type } = await this.client.request<{
        __type: { name: string } | null
      }>('{ __type(name: "Page") { name } }')
      if (!__type) {
        new Logger('ContentfulCredentials').error(
          `The Contentful space has no SHOPin content types: every page fails until they are loaded. Load them into an empty space with ${DEMO_DATA_COMMAND}.`
        )
      }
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
