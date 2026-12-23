// First: a throw while the modules below load gets the fatal log line too
import { processLogger } from './common/logger/register-process-error-handlers'
import { logFatal } from './common/logger/process-error-handlers'
// Before Nest: the HTTP instrumentation must patch `http` before Express loads it
import './tracing'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'
import { Logger, PinoLogger } from 'nestjs-pino'
import { setupApiDocs } from './common/api-docs/api-docs'
import { HttpErrorFilter } from './common/filters/http-exception.filter'
import { createLoggerConfig } from './common/logger/logger.config'
import {
  CORRELATION_ID_HEADER,
  DEFAULT_CORS_METHODS,
  DEFAULT_CORS_HEADERS,
} from '@config/constants'
import cookieParser from 'cookie-parser'
import type { ServerResponse } from 'node:http'

async function bootstrap() {
  // The scrubbing JSON logger from the first line: the start-up checks' lines go through it, also when the start fails
  // abortOnError: false rejects into the catch below instead of exiting before the fatal line
  const app = await NestFactory.create(AppModule, {
    logger: new Logger(new PinoLogger(createLoggerConfig()), {}),
    abortOnError: false,
  })

  app.useLogger(app.get(Logger))
  // SIGTERM closes the server, then AppModule's shutdown hook flushes the spans
  app.enableShutdownHooks(['SIGTERM', 'SIGINT'])
  // A closing server still serves its busy keep-alive connections: without this, one client can hold up the exit
  app.use((_req: unknown, res: ServerResponse, next: () => void) => {
    if (!app.getHttpServer().listening) {
      res.setHeader('Connection', 'close')
    }
    next()
  })
  app.useGlobalFilters(new HttpErrorFilter())

  // Enable cookie parser middleware - required to parse cookies from requests
  app.use(cookieParser())

  const corsOrigin = process.env.FRONTEND_URL

  app.enableCors({
    origin: corsOrigin,
    credentials: true,
    methods: DEFAULT_CORS_METHODS,
    allowedHeaders: DEFAULT_CORS_HEADERS,
    exposedHeaders: [CORRELATION_ID_HEADER],
  })
  app.setGlobalPrefix('bff')
  setupApiDocs(app)
  await app.listen(process.env.PORT ?? 4000)
}
bootstrap().catch((error: unknown) =>
  logFatal(processLogger, 'BFF failed to start', error)
)
