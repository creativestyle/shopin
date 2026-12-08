import { Module } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import {
  createAlgoliaClient,
  type AlgoliaClient,
} from '../create-algolia-client'

export const ALGOLIA_CLIENT = 'ALGOLIA_CLIENT'
export const ALGOLIA_INDEX_NAME = 'ALGOLIA_INDEX_NAME'

// The BFF starts only with every variable the descriptor names set
@Module({
  providers: [
    {
      provide: ALGOLIA_CLIENT,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): AlgoliaClient =>
        createAlgoliaClient({
          appId: configService.getOrThrow<string>('ALGOLIA_APP_ID'),
          searchApiKey: configService.getOrThrow<string>(
            'ALGOLIA_SEARCH_API_KEY'
          ),
          indexName: configService.getOrThrow<string>('ALGOLIA_INDEX_NAME'),
        }).client,
    },
    {
      provide: ALGOLIA_INDEX_NAME,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): string =>
        configService.getOrThrow<string>('ALGOLIA_INDEX_NAME'),
    },
  ],
  exports: [ALGOLIA_CLIENT, ALGOLIA_INDEX_NAME],
})
export class AlgoliaClientModule {}
