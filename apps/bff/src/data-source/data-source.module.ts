import { Module, Global, Logger, Scope } from '@nestjs/common'
import type { CredentialsCheck } from '@core/integration-kit'
import { REQUEST } from '@nestjs/core'
import type { Request } from 'express'
import { DataSourceFactory } from './data-source.factory'
import { createBreakers } from './circuit-breaker'
import {
  isPlatformSignIn,
  optionProviders,
  PLATFORM_SIGN_IN,
  SELECTION,
  selectionFor,
  SHOP_INTEGRATIONS,
  type InstalledIntegration,
  type RequestSelection,
} from '../shop/shop'
// Present only with the demo on: without it no request can choose its integrations
import { readSelection } from '@config/shop'

const { all } = SHOP_INTEGRATIONS
// Each integration's options from the shop config, under its port's options token
const options = optionProviders(SHOP_INTEGRATIONS)

/** The integrations whose platform rejected the credentials at start: each one's check, once, in parallel. SHOPin's
 * categories only: a shop's own category gets its raw port (`own()`), so nothing would answer 503 for it. */
const UNAVAILABLE = 'UNAVAILABLE'
const checked = Object.values(SHOP_INTEGRATIONS.byCategory)
  .flat()
  .filter(({ integration }) => integration.credentialsCheck)
async function checkCredentials(
  checks: CredentialsCheck[]
): Promise<Set<InstalledIntegration>> {
  const logger = new Logger('Shop')
  const accepted = await Promise.all(
    checked.map(async ({ id, integration }, i) => {
      try {
        return await checks[i]!.check()
      } catch (error) {
        // A check that throws is no answer: the kit's rule, kept here for every integration
        logger.warn(
          `Could not check the credentials of ${integration.descriptor.category} "${id}" at start: ${error instanceof Error ? error.message : String(error)}`
        )
        return true
      }
    })
  )
  const unavailable = checked.filter((_, i) => !accepted[i])
  for (const { id, integration } of unavailable) {
    logger.error(
      `${integration.descriptor.category} "${id}" is unavailable: its platform rejected the credentials. It answers 503 until the BFF starts with the right ones.`
    )
  }
  return new Set(unavailable)
}

// A breaker per classified integration, kept for the process
const breakers = createBreakers(all)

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
      provide: UNAVAILABLE,
      // singletons only: built once, while the BFF starts
      inject: checked.map(({ integration }) => integration.credentialsCheck!),
      useFactory: (...checks: CredentialsCheck[]) => checkCredentials(checks),
    },
    {
      provide: DataSourceFactory,
      inject: [
        SELECTION,
        UNAVAILABLE,
        ...all.map(({ integration }) => integration.port),
      ],
      useFactory: (
        selection: RequestSelection,
        unavailable: Set<InstalledIntegration>,
        ...ports: unknown[]
      ) =>
        new DataSourceFactory(
          SHOP_INTEGRATIONS,
          new Map(all.map((installed, i) => [installed, ports[i]])),
          selection,
          unavailable,
          breakers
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
