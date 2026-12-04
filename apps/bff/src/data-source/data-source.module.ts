import { Module, Global, Scope } from '@nestjs/common'
import { REQUEST } from '@nestjs/core'
import type { Request } from 'express'
import { DataSourceFactory } from './data-source.factory'
import {
  isPlatformSignIn,
  optionProviders,
  PLATFORM_SIGN_IN,
  SELECTION,
  selectionFor,
  SHOP_INTEGRATIONS,
  type RequestSelection,
} from '../shop/shop'
// Present only with the demo on: without it no request can choose its integrations
import { readSelection } from '@config/shop'

const { all } = SHOP_INTEGRATIONS
// Each integration's options from the shop config, under its port's options token
const options = optionProviders(SHOP_INTEGRATIONS)

@Global()
@Module({
  // Only the integrations setup installed for the shop config
  imports: all.map(({ integration }) => integration.module as never),
  providers: [
    ...options,
    {
      provide: SELECTION,
      scope: Scope.REQUEST,
      inject: [REQUEST],
      useFactory: (request: Request): RequestSelection =>
        selectionFor(SHOP_INTEGRATIONS, readSelection?.(request)),
    },
    {
      provide: PLATFORM_SIGN_IN,
      inject: [SELECTION],
      useFactory: (selection: RequestSelection) =>
        isPlatformSignIn(SHOP_INTEGRATIONS, selection),
    },
    {
      provide: DataSourceFactory,
      inject: [SELECTION, ...all.map(({ integration }) => integration.port)],
      useFactory: (selection: RequestSelection, ...ports: unknown[]) =>
        new DataSourceFactory(
          SHOP_INTEGRATIONS,
          new Map(all.map((installed, i) => [installed, ports[i]])),
          selection
        ),
    },
  ],
  exports: [
    SELECTION,
    DataSourceFactory,
    PLATFORM_SIGN_IN,
    ...options.map(({ provide }) => provide),
  ],
})
export class DataSourceModule {}
