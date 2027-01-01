import { Injectable } from '@nestjs/common'
import type {
  HeaderResponse,
  FooterResponse,
} from '@core/contracts/content/layout'
import { parseAnswer } from '@core/integration-kit'
import { ContentfulGraphQLClientService } from '../client/contentful-graphql-client.service'
import { HeaderLayoutApiResponseSchema } from '../schemas/header'
import { FooterLayoutApiResponseSchema } from '../schemas/footer'
import {
  mapTopBarItemToHeaderResponse,
  mapFooterItemToFooterResponse,
} from '../mappers/layout'
import { LayoutHeaderQuery } from '../graphql/layout-header.query'
import { LayoutFooterQuery } from '../graphql/layout-footer.query'
import { ContentfulBaseService } from './contentful-base.service'

@Injectable()
export class LayoutService extends ContentfulBaseService {
  constructor(contentful: ContentfulGraphQLClientService) {
    super(contentful)
  }

  async getHeader(
    locale: string,
    preview = false
  ): Promise<HeaderResponse | null> {
    const data = await this.request(LayoutHeaderQuery, { locale }, preview)
    const { topBarCollection } = parseAnswer(
      'contentful layout.header',
      HeaderLayoutApiResponseSchema,
      data
    )
    return mapTopBarItemToHeaderResponse(topBarCollection.items[0])
  }

  async getFooter(
    locale: string,
    preview = false
  ): Promise<FooterResponse | null> {
    const data = await this.request(LayoutFooterQuery, { locale }, preview)
    const { footerCollection } = parseAnswer(
      'contentful layout.footer',
      FooterLayoutApiResponseSchema,
      data
    )
    const footer = footerCollection.items[0]
    if (!footer) {
      return null
    }
    return mapFooterItemToFooterResponse(footer)
  }
}
