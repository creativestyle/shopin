// First: a throw while the modules below load gets the fatal log line too
import { processLogger } from './common/logger/register-process-error-handlers'
import { logFatal } from './common/logger/process-error-handlers'
// Before Nest: the HTTP instrumentation must patch `http` before Express loads it
import './tracing'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'
import { Logger, PinoLogger } from 'nestjs-pino'
import { setupApiDocs } from './common/api-docs/api-docs'
import { trustProxies } from './common/trusted-proxies'
import { HttpErrorFilter } from './common/filters/http-exception.filter'
import {
  createLoggerConfig,
  createRequestLogger,
} from './common/logger/logger.config'
import {
  CORRELATION_ID_HEADER,
  DEFAULT_CORS_METHODS,
  DEFAULT_CORS_HEADERS,
} from '@config/constants'
import cookieParser from 'cookie-parser'
import type { IncomingMessage, ServerResponse } from 'node:http'

const GLOBAL_PREFIX = 'bff'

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
  // Once the server is closing, a connection ends with its answer: kept alive, it would hold up the exit.
  // This one only: `closeIdleConnections()` would also cut an answer that is still being sent.
  // Known limits: `server.close()` cuts an ended answer still on its way; a second pipelined request is dropped
  app.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
    res.on('finish', () => {
      if (!app.getHttpServer().listening) {
        req.socket.destroySoon()
      }
    })
    next()
  })
  app.useGlobalFilters(new HttpErrorFilter())

  // Enable cookie parser middleware - required to parse cookies from requests
  app.use(cookieParser())
  trustProxies(
    app.getHttpAdapter().getInstance(),
    process.env.BFF_TRUSTED_PROXIES
  )

  const corsOrigin = process.env.FRONTEND_URL

  app.enableCors({
    origin: corsOrigin,
    credentials: true,
    methods: DEFAULT_CORS_METHODS,
    allowedHeaders: DEFAULT_CORS_HEADERS,
    exposedHeaders: [CORRELATION_ID_HEADER],
  })
  // After CORS, so preflights stay unlogged; before the body parsers Nest adds on listen
  app.use(createRequestLogger(GLOBAL_PREFIX))
  app.setGlobalPrefix(GLOBAL_PREFIX)
  setupApiDocs(app)
  await app.listen(process.env.PORT ?? 4000)
}
bootstrap().catch((error: unknown) =>
  logFatal(processLogger, 'BFF failed to start', error)
)
