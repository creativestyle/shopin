// The built BFF's AppModule started in the test process, on the mock's categories it asks for, with fresh keys.
import { after, before } from 'node:test'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { NestFactory } from '@nestjs/core'
import cookieParser from 'cookie-parser'
import { onlyTheMock } from './mock-shop.mjs'

/**
 * Registers the file's `before`/`after` that start and close the app on the mock's `categories`. Returns `cases`, the
 * node:test options for the file's cases (a skip when setup installed no mock for one of them), and `server()` for
 * supertest. `errorFilter`: errors answered with the bodies main.ts gives clients (HttpErrorFilter).
 */
export async function nestApp(
  categories = ['commerce', 'psp', 'auth'],
  { errorFilter = false } = {}
) {
  const key = () => randomBytes(32).toString('base64')
  Object.assign(process.env, {
    JWT_ENCRYPTION_KEY: key(),
    JWT_SIGNING_KEY: key(),
    CSRF_TOKEN_ENCRYPTION_KEY: key(),
    CSRF_TOKEN_SIGNING_KEY: key(),
    FRONTEND_URL: 'http://localhost:3000',
    BFF_RATE_LIMIT_ENABLED: 'false',
    // No tracing or metrics: a collector named in the root .env would get the tests' data
    OTEL_EXPORTER_OTLP_ENDPOINT: '',
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: '',
    OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: '',
    LOG_LEVEL: 'silent',
  })
  const wiring = createRequire(import.meta.url)('@config/shop')
  const cases = onlyTheMock(wiring, categories)
  const { AppModule } = cases.skip
    ? {}
    : await import('../../dist/app.module.js')
  const { HttpErrorFilter } =
    cases.skip || !errorFilter
      ? {}
      : await import('../../dist/common/filters/http-exception.filter.js')

  let app
  before(async () => {
    if (cases.skip) {
      return
    }
    app = await NestFactory.create(AppModule, { logger: false })
    if (HttpErrorFilter) {
      app.useGlobalFilters(new HttpErrorFilter())
    }
    app.use(cookieParser())
    app.setGlobalPrefix('bff')
    await app.init()
  })
  after(() => app?.close())
  return { cases, server: () => app.getHttpServer() }
}
